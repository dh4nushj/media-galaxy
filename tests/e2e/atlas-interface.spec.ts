import { expect, test } from '@playwright/test'

test('atlas credits contain keyboard focus and return it to the opener', async ({ page }) => {
  await page.goto('/?catalog=synthetic')
  const about = page.getByRole('button', { name: 'About the music atlas' })
  await about.focus()
  await page.keyboard.press('Enter')
  const info = page.getByRole('dialog', { name: 'About the music atlas' })
  await expect(info.getByRole('button', { name: 'Close atlas information' })).toBeFocused()
  await page.keyboard.type('solar')
  await expect(info).toBeVisible()
  await expect(page.locator('.inspector')).toHaveCount(0)
  // Space activates the focused close button using its native keyboard behavior.
  await page.keyboard.press('Space')
  await expect(about).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(info).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(info).toHaveCount(0)
  await expect(about).toBeFocused()
})

test('the compact sheet keeps the core, close control and dock accessible while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 667 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/?catalog=synthetic')
  await page.getByRole('button', { name: 'Browse objects' }).click()
  await page.getByRole('button', { name: /Afterglow/ }).click()
  const sheet = page.getByRole('complementary', { name: 'Selected object' })
  const close = sheet.getByRole('button', { name: 'Close selection' })
  await expect(close).toBeVisible()
  const bounds = await sheet.boundingBox()
  expect(bounds!.y).toBeGreaterThan(667 / 2)
  const before = await close.boundingBox()
  await sheet.locator('.inspector-body').evaluate(el => { el.scrollTop = el.scrollHeight })
  expect(await close.boundingBox()).toEqual(before)
  const dock = await page.getByRole('group', { name: 'Map tools' }).boundingBox()
  expect(dock!.y).toBeGreaterThan(bounds!.y + bounds!.height)
  expect(dock!.x).toBeGreaterThanOrEqual(0)
  expect(dock!.x + dock!.width).toBeLessThanOrEqual(320)
  await close.click()
  await expect(sheet).toHaveCount(0)
})

test('dismisses the first visit guide and reopens instructions and catalog colors on touch', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  try {
    await page.goto('http://127.0.0.1:4173/')
    const guide = page.getByRole('region', { name: 'Exploration instructions' })
    await expect(guide).toBeVisible()
    await guide.getByRole('button', { name: 'Dismiss instructions' }).tap()
    await page.reload()
    for (const medium of ['music', 'movie']) {
      if (medium === 'movie') await page.getByRole('button', { name: 'Movies', exact: true }).tap()
      await page.getByRole('button', { name: 'About the ' + medium + ' atlas' }).tap()
      await expect(guide).toHaveCount(0)
      await page.getByText('Exploration instructions', { exact: true }).tap()
      await expect(page.getByText(/Scroll or pinch to zoom/)).toBeVisible()
      await page.getByText('Color legend', { exact: true }).tap()
      const file = medium === 'music' ? 'music-real' : 'movies-curated'
      const graph = await (await page.request.get(new URL('/data/' + file + '.json', page.url()).href)).json()
      await expect(page.locator('.color-legend li')).toHaveText(graph.groups.map((g: { name: string }) => g.name))
      await page.getByRole('button', { name: 'Close atlas information' }).tap()
    }
  } finally { await page.close() }
})
