import { expect, test } from '@playwright/test'
import { factoryVisuals } from '../../src/render/visualConfig'
import music from '../../public/data/music.json' with { type: 'json' }

test('load failure, retry and empty catalog', async ({ page }) => {
  await page.route('**/data/music.json', (route) =>
    route.fulfill({ status: 503, body: 'offline' }),
  )
  await page.goto('/?catalog=synthetic')
  await expect(
    page.getByRole('heading', { name: 'Couldn’t load this atlas' }),
  ).toBeVisible()
  await page.unroute('**/data/music.json')
  await page.route('**/data/music.json', (route) =>
    route.fulfill({ json: { ...music, nodes: [] } }),
  )
  await page.getByRole('button', { name: 'Retry loading' }).click()
  await expect(
    page.getByRole('heading', { name: 'No nodes in this atlas' }),
  ).toBeVisible()
})

test('WebGL fallback remains navigable', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      ...args: unknown[]
    ) {
      return type.includes('webgl')
        ? null
        : Reflect.apply(original, this, [type, ...args])
    } as typeof original
  })
  await page.goto('/?catalog=synthetic')
  await expect(page.getByText('2D fallback')).toBeVisible()
  await page.keyboard.type('solar drift')
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift')
  const next = music.nodes.find(
    (n) => n.id === music.nodes[0].edges[0].to,
  )!.title
  await page.locator('.related li button').first().click()
  await expect(page.locator('.inspector h2')).toHaveText(next)
  const map = page.locator('.flat-map')
  const lines = await map.locator('line').evaluateAll(els => els.map(e =>
    ['x1','y1','x2','y2'].map(k => e.getAttribute(k))))
  const pose = await map.locator('g').first().getAttribute('transform')
  await page.locator('.related li button').nth(1).click()
  await expect(page.locator('.inspector h2')).not.toHaveText(next)
  expect(await map.locator('g').first().getAttribute('transform')).toBe(pose)
  expect(await map.locator('line').evaluateAll(els => els.map(e =>
    ['x1','y1','x2','y2'].map(k => e.getAttribute(k))))).toEqual(lines)
  await page.getByRole('button', {name:'Discovery trail'}).click()
  await expect(page.locator('.entries button')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('.recommendation-preview')).toBeVisible()
  await page.locator('.related li button').first().dblclick()
  await expect(page.locator('.inspector h2')).toHaveText(next)
  await expect(page.locator('.recommendation-preview')).toHaveCount(0)
  await page.locator('.related li button').first().click()
  await page.keyboard.press('Escape')
  await expect(page.locator('.inspector')).toHaveCount(0)
  await page.keyboard.type('solar drift')
  await page.locator('.related li button').first().click()
  await map.dispatchEvent('click')
  await expect(page.locator('.inspector')).toHaveCount(0)
  await page.keyboard.type('solar drift')
  await page.locator('.related li button').first().click()
  await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
  await page.keyboard.type('glass fields')
  await expect(page.locator('.inspector h2')).toHaveText('Glass Fields')
  await expect(page.locator('.recommendation-preview')).toHaveCount(0)


})

test('switching catalogs during a load keeps the newest selection', async ({
  page,
}) => {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/data/music.json', async (route) => {
    await pending
    await route.fulfill({ json: music })
  })
  await page.goto('/?catalog=synthetic')
  await expect(
    page.getByRole('heading', { name: 'Loading atlas…' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Movies', exact: true }).click()
  await page.getByRole('button', { name: 'About the movie atlas' }).click()
  await expect(page.getByRole('dialog')).toContainText('126')
  await page.keyboard.press('Escape')
  await expect(
    page.getByRole('button', { name: 'Movies', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')
  release()
  await page.unrouteAll({ behavior: 'wait' })
  await page.keyboard.type('distant horizon')
  await expect(page.locator('.inspector h2')).toHaveText('Distant Horizon')
})

test('picks luminous centers, including a small neighbor inside a giant glow', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // The screen-space offsets below describe this specific synthetic camera and optics.
  await page.route('**/visual-defaults.json', r => r.fulfill({json: factoryVisuals}))
  const radians = Math.PI / 180
  const direction = [
    Math.sin(67 * radians) * Math.sin(-112 * radians),
    Math.cos(67 * radians),
    Math.sin(67 * radians) * Math.cos(-112 * radians),
  ]
  // Put the front star 30 units from the home camera. Its projected radius is 42px.
  const nodes = music.nodes.slice(0, 2).map((node, i) => ({
    ...node, edges: [], popularity: 1,
    position: direction.map(v => v * (i === 0 ? 0 : 126)),
  }))
  // A small distant recording appears 23px left of the giant's center.
  const { width, height } = page.viewportSize()!
  const shift = -23 * 156 * 2 * Math.tan(22 * radians) / height
  nodes.push({ ...music.nodes[2], edges: [], popularity: 0,
    position: [shift * Math.cos(-112 * radians), 0, -shift * Math.sin(-112 * radians)] })
  await page.route('**/data/music.json', r => r.fulfill({ json: { ...music, nodes } }))
  await page.goto('/?catalog=synthetic')
  const positioned = page.locator('.star-label[style*="translate3d"]:visible').first()
  await expect(positioned).toBeVisible()
  const visibleId = await positioned.getAttribute('data-node')
  const homeLabel = page.locator(`.star-label[data-node="${visibleId}"]`)
  const homePose = await homeLabel.getAttribute('style')
  await page.mouse.click(width / 2 - 23, height / 2)
  await expect(page.locator('.inspector h2')).toHaveText(nodes[2].title)
  await page.getByRole('button', { name: 'Reset view' }).click()
  await expect(homeLabel).toHaveAttribute('style', homePose!)
  await page.mouse.click(width / 2 + 32, height / 2)
  await expect(page.locator('.inspector h2')).toHaveText(nodes[1].title)
  await page.getByRole('button', { name: 'Reset view' }).click()
  await page.keyboard.press('Escape')
  await page.mouse.click(width / 2, height / 2)
  await expect(page.locator('.inspector h2')).toHaveText(nodes[1].title)
})

test('canvas previews preserve the anchor and double-click commits navigation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const angle = -112 * Math.PI / 180
  const nodes = music.nodes.slice(0, 3).map((n, i) => ({
    ...n, position: [Math.cos(angle), 0, -Math.sin(angle)].map(v => v * [0, 12, -12][i]),
    edges: i ? [] : music.nodes.slice(1, 3).map(target => ({ to: target.id, weight: .8 })),
  }))
  await page.route('**/data/music.json', r => r.fulfill({json: {...music, nodes}}))
  await page.goto('/?catalog=synthetic')
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await page.keyboard.type(nodes[0].title.toLowerCase())
  await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
  const {width, height} = page.viewportSize()!
  const dx = 12 * height / (2 * Math.tan(22 * Math.PI / 180) * 156 * .57)
  const anchor = page.locator(`.star-label[data-node="${nodes[0].id}"]`)
  const pose = await anchor.getAttribute('style')
  for (const [i, offset] of [[1, dx], [2, -dx]]) {
    await page.mouse.click(width / 2 + offset, height / 2)
    await expect(page.locator('.inspector h2')).toHaveText(nodes[i].title)
    await expect(page.locator('.related li')).toHaveCount(2)
    await expect(page.locator('.preview-ring')).toBeVisible()
    expect(await anchor.getAttribute('style')).toBe(pose)
  }
  await page.mouse.click(width / 2, height / 2)
  await expect(page.locator('.inspector h2')).toHaveText(nodes[0].title)
  await page.mouse.dblclick(width / 2 + dx, height / 2)
  await expect(page.locator('.inspector h2')).toHaveText(nodes[1].title)
  await expect(page.locator('.related li')).toHaveCount(0)
  await expect(page.locator('.recommendation-preview')).toHaveCount(0)
})

test('full-viewport canvas picking, real neighbors, camera controls and history', async ({
  page,
}) => {
  const errors: string[] = [],
    external: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (new URL(r.url()).origin !== 'http://127.0.0.1:4273')
      external.push(r.url())
  })
  await page.goto('/?catalog=synthetic')
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await expect(page.locator('.inspector')).toHaveCount(0)
  const box = await page.locator('canvas').boundingBox()
  const viewport = page.viewportSize()!
  expect(box).toEqual({
    x: 0,
    y: 0,
    width: viewport.width,
    height: viewport.height,
  })
  await page.mouse.click(viewport.width / 2, viewport.height / 2)
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift')
  expect(await page.locator('.related li').count()).toBe(5)
  await page.locator('.inspector').getByRole('button', { name: /Afterglow/ }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Afterglow')
  await page.getByRole('button', { name: 'Explore this song' }).click()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await page.getByRole('button', { name: 'Focus', exact: true }).click()
  await page.getByRole('button', { name: 'Discovery trail' }).click()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift')
  await page.getByRole('button', { name: 'Discovery trail' }).click()
  await page.getByRole('button', { name: 'Clear trail' }).click()
  await expect(
    page.getByText('Select an object to begin your trail.'),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Reset view' }).click()
  await expect(page.locator('.inspector')).toHaveCount(0)
  expect(errors).toEqual([])
  expect(external).toEqual([])
})

test('type anywhere, confidence, typo tolerance, timeout, no match and per-medium state', async ({
  page,
}) => {
  await page.goto('/?catalog=synthetic')
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await page.keyboard.type('af')
  await expect(page.locator('.inspector')).toHaveCount(0)
  await expect(page.locator('.query')).toHaveText('af')
  await page.keyboard.type('terglwo')
  await expect(page.locator('.inspector h2')).toHaveText('Afterglow')
  // The selected label moves into the central region as focus brings the node forward.
  const label = page.locator('.star-label[data-node="music-002"]')
  await expect
    .poll(async () => {
      const b = await label.boundingBox()
      return b
        ? Math.abs(b.y + b.height / 2 - page.viewportSize()!.height / 2)
        : Infinity
    })
    .toBeLessThan(2)
  await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
  await page.keyboard.type('zzqqxx')
  await expect(page.locator('.query')).toHaveText('No match')
  await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
  await page.keyboard.type('solar')
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift')
  await page.keyboard.press('Escape')
  await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
  await page.getByRole('button', { name: 'Movies', exact: true }).click()
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await page.keyboard.type('paper moons')
  await expect(page.locator('.inspector h2')).toHaveText('Paper Moons')
  await page.getByRole('button', { name: 'Music', exact: true }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift')
})

test('instant weighted path and progressive journey playback', async ({
  page,
}) => {
  await page.goto('/?catalog=synthetic')
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await page.keyboard.type('solar drift')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Find a Path' }).click()
  await page.keyboard.type('glass fields')
  await expect(page.getByLabel('Graph route')).toContainText('3 links')
  await page.getByRole('button', { name: 'Journey', exact: true }).click()
  await page.getByRole('button', { name: 'Pause journey' }).click()
  await page.getByRole('button', { name: 'Skip to next stop' }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Soft Machines')
  await page.getByRole('button', { name: 'Resume journey' }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Hidden Mirror')
  await page.getByLabel('Inspect journey stop').selectOption('3')
  await expect(page.locator('.inspector h2')).toHaveText('Glass Fields')
  await page.getByRole('button', { name: 'Exit path' }).click()
  await expect(page.getByLabel('Graph route')).toHaveCount(0)
})

test.describe('Touch input', () => {
  test.use({ hasTouch: true, isMobile: true })
  test('mobile reduced-motion layout and touch-friendly catalog discovery', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/?catalog=synthetic')
    await expect(page.locator('[data-mode="3D"]')).toBeVisible()
    await page.getByRole('button', { name: 'Browse objects' }).tap()
    await page.getByRole('button', { name: /Afterglow/ }).tap()
    await expect(page.locator('.inspector h2')).toHaveText('Afterglow')
    const sheet = await page.locator('.inspector').boundingBox(),
      tools = await page.locator('.dock').boundingBox()
    expect(sheet!.y + sheet!.height).toBeLessThan(tools!.y)
    await page.getByRole('button', { name: 'Expand details' }).tap()
    await page.locator('.related li button').first().tap()
    const previewTitle = await page.locator('.inspector h2').textContent()
    await page.getByRole('button', { name: 'Explore this song' }).tap()
    await expect(page.locator('.inspector h2')).toHaveText(previewTitle!)
    await expect(page.locator('.recommendation-preview')).toHaveCount(0)
    await page.getByRole('button', { name: 'Close selection' }).tap()
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
  })
})

test('typing ignores editable controls, modified shortcuts and partial IME input', async ({
  page,
}) => {
  await page.goto('/?catalog=synthetic')
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await page.evaluate(() => {
    const input = document.createElement('textarea')
    document.body.append(input)
    input.focus()
  })
  await page.keyboard.type('solar drift')
  await expect(page.locator('.inspector')).toHaveCount(0)
  await page.locator('textarea').evaluate((el) => el.remove())
  await page.keyboard.press('Control+b')
  await page.evaluate(() => {
    window.dispatchEvent(new CompositionEvent('compositionstart'))
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', isComposing: true }),
    )
  })
  await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
  await page.evaluate(() =>
    window.dispatchEvent(
      new CompositionEvent('compositionend', { data: 'Violet Hours' }),
    ),
  )
  await expect(page.locator('.inspector h2')).toHaveText('Violet Hours')
})

test('unreachable destination retains its source and lets the user cancel', async ({
  page,
}) => {
  await page.route('**/data/music.json', (r) =>
    r.fulfill({
      json: { ...music, nodes: music.nodes.map((n) => ({ ...n, edges: [] })) },
    }),
  )
  await page.goto('/?catalog=synthetic')
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await page.keyboard.type('solar drift')
  await page.getByRole('button', { name: 'Find a Path' }).click()
  await page.keyboard.type('afterglow')
  await expect(
    page.getByText('No directed route. Choose another destination.'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift')
})

test('orbital labels stay disjoint and reveal more titles on zoom', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?catalog=synthetic')
  const labels = page.locator('.star-label:visible')
  await expect(labels.first()).toBeVisible()
  const distant = await labels.count()
  expect(distant).toBeLessThanOrEqual(7)
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect.poll(() => labels.count()).toBeGreaterThan(distant)
  const boxes = await labels.evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()))
  const { width, height } = page.viewportSize()!
  for (const box of boxes) {
    expect(box.left).toBeGreaterThanOrEqual(0)
    expect(box.top).toBeGreaterThanOrEqual(0)
    expect(box.right).toBeLessThanOrEqual(width)
    expect(box.bottom).toBeLessThanOrEqual(height)
  }
  for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1))
    expect(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top).toBe(true)
})

test('exports the ordered journey and the visited trail separately', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/?catalog=synthetic')
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await page.keyboard.type('solar drift')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Find a Path' }).click()
  await page.keyboard.type('glass fields')
  await page.getByLabel('Graph route').getByRole('button', { name: 'Export' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Copy track list' }).click()
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text.split('\n').map(line => line.split(' — ').at(-1))).toEqual(['Solar Drift', 'Soft Machines', 'Hidden Mirror', 'Glass Fields'])
  const csv = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download CSV' }).click()
  expect((await csv).suggestedFilename()).toBe('journey.csv')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Discovery trail' }).click()
  await dialog.getByRole('button', { name: 'Export' }).click()
  await expect(dialog).toContainText('1 recording in traversal order')
  const txt = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Download text' }).click()
  expect((await txt).suggestedFilename()).toBe('discovery-trail.txt')
})

test('a word pause after focusing a shared title still refines the original query', async ({ page }) => {
  await page.route('**/data/music.json', route => route.fulfill({ json: {
    ...music, nodes: music.nodes.map((n, i) => i === 1 ? { ...n, title: 'Solar Drift Again', edges: [] } : n),
  } }))
  await page.goto('/?catalog=synthetic')
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Search galaxy' })).toBeHidden()
  await page.keyboard.type('solar drift')
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift')
  await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
  await page.keyboard.type(' again', { delay: 95 })
  await expect(page.locator('.query')).toHaveText('solar drift again')
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift Again')
})

test.describe('Touch search', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  test('edits, replaces and commits native text in either medium', async ({ page }) => {
    await page.goto('/?catalog=synthetic')
    for (const [mode, title] of [['Music', 'Solar Drift'], ['Movies', 'Paper Moons']]) {
      await page.getByRole('button', { name: mode, exact: true }).tap()
      await page.getByRole('button', { name: 'Search galaxy' }).tap()
      const input = page.getByRole('textbox', { name: 'Galaxy search query' })
      await expect(input).toBeFocused()
      // Chromium's IME sends intermediate input events before the commit.
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Input.imeSetComposition', { text: title, selectionStart: title.length, selectionEnd: title.length })
      await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
      await cdp.send('Input.insertText', { text: title })
      await expect(page.locator('.query')).toHaveText(title)
      await cdp.detach()
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
      await page.evaluate(() => navigator.clipboard.writeText('x'))
      await input.press('Control+v')
      await expect(input).toHaveValue(title + 'x')
      await input.press('Backspace')
      await expect(page.locator('.query')).toHaveText(title)
      await expect(page.locator('.inspector h2')).toHaveText(title)
      await input.press('Enter')
      await expect(input).not.toBeFocused()
      await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
      await page.getByRole('button', { name: 'Zoom in' }).tap()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  })
})

for (const touch of [false, true]) {
  test.describe(touch ? 'Touch candidates' : 'Keyboard candidates', () => {
    test.use({ hasTouch: touch, isMobile: touch, viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 } })
    test('cycles a shared prefix and confirms the displayed title', async ({ page }) => {
      await page.route('**/data/music.json', route => route.fulfill({ json: {
        ...music, nodes: music.nodes.map((n, i) => i < 3 ? { ...n, title: 'Aurora ' + i } : n),
      } }))
      await page.goto('/?catalog=synthetic')
      await expect(page.locator('[data-mode="3D"]')).toBeVisible()
      const input = page.getByRole('textbox', { name: 'Galaxy search query' })
      if (touch) {
        await page.getByRole('button', { name: 'Search galaxy' }).tap()
        await input.fill('aurora')
      } else await page.keyboard.type('aurora')
      const choice = page.getByRole('button', { name: 'Confirm search match' })
      await expect(choice).toContainText('1/3')
      if (touch) await page.getByRole('button', { name: 'Next search match' }).tap()
      else await page.keyboard.press('ArrowRight')
      await expect(choice).toContainText('2/3')
      const selected = await page.locator('.inspector h2').innerText()
      if (touch) {
        await expect(input).toBeFocused()
        await choice.tap()
      } else await page.keyboard.press('Enter')
      await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
      await expect(page.locator('.inspector h2')).toHaveText(selected)
    })
  })
}

test('floating titles and creators select stars while a label drag stays an orbit', async ({ page }) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/?catalog=synthetic')
  const label=page.locator('.star-label.major:visible').first()
  await expect(label).toBeVisible()
  const box=(await label.boundingBox())!
  await page.mouse.move(box.x+5,box.y+5)
  await page.mouse.down()
  await page.mouse.move(box.x+50,box.y+35,{steps:6})
  await page.mouse.up()
  await expect(page.locator('.inspector')).toHaveCount(0)
  await page.getByRole('button',{name:'Reset view'}).click()
  const creator=label.locator('small')
  await expect(creator).toBeVisible()
  const id=await label.getAttribute('data-node')
  await creator.click()
  await expect(page.locator('.inspector h2')).toHaveText(music.nodes.find(n=>n.id===id)!.title)
})
