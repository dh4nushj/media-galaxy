import { expect, test } from '@playwright/test'

test('opens an invented catalog from a file, searches, and reports an unreachable destination', async ({
  page,
}) => {
  const payloads: string[] = []
  page.on('request', (r) => {
    if (r.postData()) payloads.push(r.method())
  })
  await page.goto('http://127.0.0.1:4174/?catalog=private')
  const nodes = ['Invented North', 'Unconnected South'].map((title, i) => ({
    title,
    creator: 'Fictional artist',
    album: 'A test album',
    year: null,
    id: String(i),
    position: [i * 20, 0, 0],
    group: 0,
    tags: [],
    popularity: null,
    search: title,
    edges: [],
  }))
  const catalog = {
    version: 1,
    medium: 'music',
    source: 'apple-private',
    provenance: {
      dataset: 'Local Apple library',
      version: '1',
      license: 'Private preview',
      layout: 'alphabetical shelves',
      mode: 'observed',
    },
    groups: [{ name: 'Genre unknown', color: '#aabbcc' }],
    nodes,
  }
  await page.getByLabel('Choose curated.json or a legacy atlas').setInputFiles({
    name: 'fictional.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(catalog)),
  })
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await page.getByRole('button', { name: 'Browse objects' }).click()
  await page.getByLabel('Browse by').selectOption('album')
  await page.getByLabel('Jump to letter').selectOption('A')
  await page
    .getByRole('button', { name: /A test album Fictional artist/ })
    .click()
  await page.getByRole('button', { name: 'Show constellation' }).click()
  await expect(
    page.getByText('Album constellation · 2 recordings'),
  ).toBeVisible()
  await expect(page.locator('.star-label[data-node]')).toHaveCount(2)
  await page
    .getByRole('button', { name: 'Artist constellation: Fictional artist' })
    .click()
  await expect(
    page.getByText('Artist constellation · 2 recordings'),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.inspector')).toHaveCount(0)
  await page.keyboard.type('a.test-album')
  await expect(
    page.getByText('Album constellation · 2 recordings'),
  ).toBeVisible()
  await page.locator('canvas').click({ position: { x: 20, y: 180 } })
  await expect(page.locator('.inspector')).toHaveCount(0)
  await page.keyboard.type('invented north')
  await expect(page.locator('.inspector h2')).toHaveText('Invented North')
  await expect(
    page.getByText('No supported connections in this mode.'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Find a Path' }).click()
  await page.keyboard.type('unconnected south')
  await expect(
    page.getByText('No directed route. Choose another destination.'),
  ).toBeVisible()
  expect(payloads).toEqual([])
})

test('production keeps local file loading unavailable', async ({ page }) => {
  await page.goto('/?catalog=private')
  await expect(
    page.getByText('Private preview requires localhost development mode'),
  ).toBeVisible()
  await expect(page.locator('input[type=file]')).toHaveCount(0)
})

test('the dev server refuses private inputs and intermediate files', async ({
  request,
}) => {
  const { mkdtemp, mkdir, writeFile, rm } = await import('node:fs/promises')
  for (const dir of ['data/imports', 'data/private']) {
    await mkdir(dir, { recursive: true })
    const tmp = await mkdtemp(dir + '/privacy-test-')
    try {
      const file = tmp + '/invented.csv'
      await writeFile(file, 'imaginary-private-marker')
      for (const suffix of ['', '?raw']) {
        const r = await request.get('http://127.0.0.1:4174/' + file + suffix)
        expect(await r.text()).not.toContain('imaginary-private-marker')
        expect(r.status()).toBeGreaterThanOrEqual(400)
      }
    } finally {
      await rm(tmp, { recursive: true })
    }
  }
})

test('loads a partial AI atlas, opens both explanations and journeys over a directed edge', async ({ page }) => {
  const { inventedCuratedAtlas } = await import('../curated-fixture')
  const atlas = inventedCuratedAtlas()
  await page.goto('http://127.0.0.1:4174/?catalog=private')
  await page.getByLabel('Choose curated.json or a legacy atlas').setInputFiles({
    name: 'curated.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(atlas)),
  })
  await page.getByRole('button', { name: 'About the music atlas' }).click()
  await expect(page.getByRole('dialog')).toContainText('2 of 3 titles AI-curated')
  await page.keyboard.press('Escape')
  await page.keyboard.type('amber morning')
  await expect(page.locator('.inspector h2')).toHaveText('Amber Morning')
  await page.locator('.curation li button').click()
  await expect(page.getByText(atlas.nodes[0].edges[0].judgments[0].explanation)).toBeVisible()
  await page.getByRole('button', { name: 'Musical discovery' }).click()
  await page.locator('.curation li button').click()
  await expect(page.getByText(atlas.nodes[0].edges[0].judgments[1].explanation)).toBeVisible()
  await page.getByRole('button', { name: 'Explore this song' }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Ivory Lane')
  await expect(page.getByText('Unfamiliar version.')).toBeVisible()
  await page.getByRole('button', { name: 'Discovery trail' }).click()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await page.getByRole('button', { name: 'Find a Path' }).click()
  await page.keyboard.type('ivory lane')
  await page.getByRole('button', { name: 'Journey', exact: true }).click()
  await page.getByLabel('Inspect journey stop').selectOption('1')
  await expect(page.locator('.inspector h2')).toHaveText('Ivory Lane')
  await page.getByLabel('Exit path').click()
  await page.getByRole('button', { name: 'Find a Path' }).click()
  await page.keyboard.type('amber morning')
  await expect(page.getByText('No directed route. Choose another destination.')).toBeVisible()
})
