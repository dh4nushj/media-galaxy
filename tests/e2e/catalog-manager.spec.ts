import { expect, test } from '@playwright/test'
import { inventedCuratedAtlas } from '../curated-fixture'

const local = 'http://127.0.0.1:4175/?catalog=private'
const atlas = inventedCuratedAtlas()
const input = { title: 'Silver Loom', creator: 'Invented Quartet', album: 'Fixture', id: 'lib-' + 'd'.repeat(32) }
const digest = 'f'.repeat(64)

for (const width of [1440, 390]) {
  test(`imports a playlist export, resumes curation and updates the galaxy at ${width}px`, async ({ page }) => {
    test.setTimeout(60000)
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    let added = false, pending = false, completed = false, builds = 0
    const prompt = 'Curate these invented recordings and return both ranked categories.'
    const request = { model: 'Fixture assistant', cards: [input], seeds: ['dddddddd'] }
    await page.route('**/__catalog/*', async route => {
      const action = route.request().url().split('/').at(-1)
      const body = route.request().postDataJSON()
      expect(route.request().headers()['x-media-galaxy']).toBe('local')
      let json: unknown
      if (action === 'graph') json = atlas
      else if (action === 'status') json = {
        total: added ? 4 : 3, completed: completed ? 3 : 2, remaining: 1, ambiguous: 0,
        appleConfigured: false, graphAvailable: true, needsCuration: added && !completed ? [input] : [],
        pending: pending ? [{ batch: digest, seeds: 1, model: request.model }] : [],
      }
      else if (action === 'preview') {
        expect(body.text).toBe('Name\tArtist\tAlbum\rSilver Loom\tInvented Quartet\tFixture')
        json = { previewId: digest, rows: [{ ...input, status: 'new', reason: 'Ready to add.' }],
          counts: { new: 1, duplicate: 0, skipped: 0, conflict: 0, existing: 0 } }
      } else if (action === 'confirm') {
        expect(body.previewId).toBe(digest); added = true; json = { added: 1, total: 4 }
      } else if (action === 'prepare' || action === 'resume') {
        if (action === 'prepare') expect(body.model).toBe(request.model)
        else expect(body.batch).toBe(digest)
        pending = true; json = { batch: digest, request, prompt }
      } else if (action === 'validate' || action === 'accept') {
        if (body.raw !== '{"fixture":true}') return route.fulfill({ status: 400, json: { error: 'Response must cover the requested seeds.' } })
        if (action === 'accept') { completed = true; pending = false }
        json = { recommendations: 1, abstentions: 1 }
      } else if (action === 'build') { builds++; json = { nodes: 4 } }
      else throw new Error('Unexpected action ' + action)
      await route.fulfill({ json })
    })
    await page.goto(local)
    await page.getByRole('button', { name: 'Catalog Manager' }).click()
    const sheet = page.getByRole('dialog', { name: 'Catalog Manager' })
    await sheet.getByLabel('Import from').selectOption('csv')
    await sheet.getByLabel('Library export', { exact: true }).setInputFiles({ name: 'playlist.txt', mimeType: 'text/plain',
      buffer: Buffer.from('\uFEFFName\tArtist\tAlbum\rSilver Loom\tInvented Quartet\tFixture', 'utf16le') })
    await sheet.getByRole('button', { name: 'Preview recordings' }).click()
    await expect(sheet.getByLabel('Import preview')).toContainText('Silver Loom')
    await sheet.getByRole('button', { name: 'Add 1 new recording' }).click()
    await sheet.getByRole('button', { name: 'Prepare AI curation' }).click()
    await sheet.getByLabel('Assistant and model name').fill(request.model)
    await sheet.getByRole('button', { name: 'Generate request' }).click()
    await sheet.getByRole('button', { name: 'Read prompt' }).click()
    await expect(sheet.getByLabel('Complete curation prompt')).toHaveValue(prompt)
    const download = page.waitForEvent('download')
    await sheet.getByRole('button', { name: 'Download request JSON' }).click()
    expect((await download).suggestedFilename()).toMatch(/^curation-.+\.json$/)
    await page.reload()
    await page.getByRole('button', { name: 'Catalog Manager' }).click()
    await sheet.getByRole('button', { name: 'Curate library' }).click()
    await sheet.getByRole('button', { name: /Resume · 1 recording/ }).click()
    await sheet.getByLabel('Paste JSON response').fill('{}')
    await sheet.getByRole('button', { name: 'Validate response' }).click()
    await expect(sheet.getByRole('alert')).toContainText('Response must cover')
    await sheet.getByLabel('Or upload response JSON').setInputFiles({ name: 'answer.json', mimeType: 'application/json', buffer: Buffer.from('{"fixture":true}') })
    await sheet.getByRole('button', { name: 'Validate response' }).click()
    await expect(sheet.getByText('Validated 1 recommendation and 1 category abstention.')).toBeVisible()
    await sheet.getByRole('button', { name: 'Accept recommendations' }).click()
    await expect(sheet.getByText(/Batch accepted/)).toBeVisible()
    await sheet.getByRole('button', { name: 'Update galaxy' }).click()
    await expect(sheet.getByText(/updated galaxy is open/)).toBeVisible()
    expect(builds).toBe(1)
    expect(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  })
}

test('removes, restores, undoes and authors a directed connection while exploring', async ({ page }) => {
  let revision = 0, removed = false, authored = false
  const [seed, dest, extra] = atlas.nodes
  await page.route('**/__catalog/*', async route => {
    const action = route.request().url().split('/').at(-1)
    const data = route.request().postDataJSON()
    if (action === 'graph') {
      const next = structuredClone(atlas)
      if (removed) {
        next.nodes[0].edges = []
        next.nodes[0].abstentions = { atmosphere: 'You removed this recommendation.', discovery: 'You removed this recommendation.' }
      }
      if (authored) {
        const edge = { to: extra.id, weight: 1/3, kind: 'curated', judgments: [{ category: 'atmosphere', rank: 2,
          author: 'user', model: 'You', batch: 'a'.repeat(64), explanation: 'Two closely voiced acoustic guitar arrangements.' }] }
        next.nodes[0].edges.push(edge)
      }
      return route.fulfill({ json: next })
    }
    expect(data.seed).toBe(seed.id)
    if (action !== 'edits') {
      expect(data.revision).toBe(String(revision))
      revision++
      if (action === 'undo') removed = false
      else if (data.action === 'remove') { expect(data.target).toBe(dest.id); removed = true }
      else if (data.action === 'restore') { expect(data.target).toBe(dest.id); removed = false }
      else {
        expect(data).toMatchObject({ action: 'add', target: extra.id, category: 'atmosphere' })
        authored = true
      }
    }
    await route.fulfill({ json: { revision: String(revision), removed: removed ? [dest.id] : [], canUndo: revision > 0 } })
  })
  await page.goto(local)
  await expect(page.locator('.viewport')).toBeVisible()
  await page.keyboard.type('amber morning')
  await page.getByRole('button', { name: 'Edit recommendations' }).click()
  const sheet = page.getByRole('dialog', { name: 'Edit recommendations' })
  const remove = sheet.getByRole('button', { name: 'Remove connection to Ivory Lane' })
  await remove.click()
  await expect(sheet.getByText('Connection removed.')).toBeVisible()
  await sheet.getByText(/Removed connections · 1/).click()
  await sheet.getByRole('button', { name: 'Restore' }).click()
  await expect(remove).toBeVisible()
  await remove.click()
  await sheet.getByRole('button', { name: 'Undo last edit' }).click()
  await expect(remove).toBeVisible()
  await sheet.getByLabel('Destination recording').fill('quiet')
  await sheet.getByRole('button', { name: /Quiet Ridge/ }).click()
  await sheet.getByLabel('Explanation').fill('Two closely voiced acoustic guitar arrangements.')
  await sheet.getByRole('button', { name: 'Add connection' }).click()
  await expect(sheet.getByText('Your connection was added.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Close' }).click()
  await page.locator('.curation li button').filter({ hasText: 'Quiet Ridge' }).click()
  await expect(page.getByText('Added by you')).toBeVisible()
})

test('management requests require the catalog server and its local origin', async ({ request }) => {
  for (const port of [4173, 4174]) {
    const origin = 'http://127.0.0.1:' + port
    const response = await request.post(origin + '/__catalog/status', {
      headers: { Origin: origin, 'X-Media-Galaxy': 'local' }, data: {},
    })
    expect(response.headers()['content-type'] ?? '').not.toContain('application/json')
  }
  const origin = 'http://127.0.0.1:4175'
  for (const headers of [
    { Origin: origin, 'X-Media-Galaxy': '' },
    { Origin: 'http://127.0.0.1:4174', 'X-Media-Galaxy': 'local' },
  ]) {
    const response = await request.post(origin + '/__catalog/status', { headers, data: {} })
    expect(response.status()).toBe(403)
    expect(Object.keys(await response.json())).toEqual(['error'])
  }
})

test('previews partial URL matches and offers an export for an unsupported playlist', async ({ page }) => {
  await page.route('**/__catalog/*', async route => {
    const action = route.request().url().split('/').at(-1)
    if (action === 'graph') return route.fulfill({ json: atlas })
    if (action === 'status') return route.fulfill({ json: {
      total: 3, completed: 2, remaining: 1, ambiguous: 0, pending: [], appleConfigured: false,
      graphAvailable: true, needsCuration: [],
    } })
    expect(action).toBe('preview')
    if (route.request().postDataJSON().url.includes('/playlist/')) {
      return route.fulfill({ status: 400, json: { error: 'Playlist tracks require a MusicKit developer token.' } })
    }
    return route.fulfill({ json: {
      previewId: digest, notice: 'Incomplete album preview. Retrieved 2 songs for 3 listed tracks.',
      counts: { new: 1, existing: 0, duplicate: 0, skipped: 1, conflict: 0 },
      rows: [{ ...input, status: 'new' }, { title: 'Fixture reprise', creator: 'Invented Quartet', status: 'skipped' }],
    } })
  })
  await page.goto(local)
  await page.getByRole('button', { name: 'Catalog Manager' }).click()
  const sheet = page.getByRole('dialog', { name: 'Catalog Manager' })
  await expect(sheet.getByLabel('Library export for unmatched recordings')).toBeHidden()
  await sheet.getByLabel('Apple Music URL').fill('https://music.apple.com/in/album/fixture/123')
  await sheet.getByRole('button', { name: 'Extract recordings' }).click()
  await expect(sheet.getByText(/Incomplete album preview/)).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Add 1 new recording' })).toBeEnabled()
  await sheet.getByRole('button', { name: 'Change import' }).click()
  await sheet.getByLabel('Apple Music URL').fill('https://music.apple.com/in/playlist/fixture/pl.fixture')
  await sheet.getByRole('button', { name: 'Extract recordings' }).click()
  await sheet.getByRole('button', { name: 'Use a playlist export' }).click()
  await expect(sheet.getByLabel('Library export', { exact: true })).toBeVisible()
  await expect(sheet.getByRole('alert')).toHaveCount(0)
})

test('reviews movie proposals and adds only selected new films to the local galaxy', async ({ page }) => {
  const { readFileSync } = await import('node:fs')
  const fixture = JSON.parse(readFileSync('public/data/movies-curated.json', 'utf8'))
  fixture.source = 'local-cinema'
  fixture.provenance.dataset = 'Local movie catalog'
  fixture.provenance.license = 'Wikidata CC0; MovieTweetings MIT; original curation'
  const existing = { id: 'film-Q100000001', title: 'Paper Stars', year: 2001, rating: 'US PG', creator: 'Director A', existing: true }
  const proposal = { ...existing, id: 'film-Q100000002', title: 'Paper Moons', existing: false }
  let added = false
  await page.route('**/__catalog/*', async route => {
    const action = route.request().url().split('/').at(-1)
    const body = route.request().postDataJSON()
    let json: unknown
    if (action === 'graph') json = atlas
    else if (action === 'movie-graph') json = fixture
    else if (action === 'movie-status') json = { total: fixture.nodes.length, available: 2, date: '2020-01-10', languages: ['English'], genres: ['Drama'] }
    else if (action === 'movie-preview') {
      expect(body.query).toBe('Paper')
      json = { date: '2020-01-10', total: 2, items: [existing, { ...proposal, existing: added }] }
    } else if (action === 'movie-add') {
      expect(body).toEqual({ ids: [proposal.id], date: '2020-01-10' })
      added = true
      fixture.nodes.push({ ...fixture.nodes[0], id: proposal.id, title: proposal.title, curated: false, abstentions: {}, edges: [] })
      json = { added: 1 }
    } else throw new Error('Unexpected request ' + action)
    await route.fulfill({ json })
  })
  await page.goto(local)
  await page.getByRole('button', { name: 'Movies', exact: true }).click()
  await page.getByRole('button', { name: 'Movie catalog' }).click()
  const sheet = page.getByRole('dialog', { name: 'Movie catalog' })
  await sheet.getByLabel('Film title').fill('Paper')
  await sheet.getByRole('button', { name: 'Preview titles' }).click()
  await expect(sheet.getByLabel(/Paper Stars/)).toBeDisabled()
  await sheet.getByRole('button', { name: 'Select new on page' }).click()
  await sheet.getByRole('button', { name: 'Add selected (1)' }).click()
  await expect(sheet.getByRole('status')).toContainText('1 title added')
  await expect(sheet.getByLabel(/Paper Moons/)).toBeDisabled()
  await sheet.getByRole('button', { name: 'Close' }).click()
  await page.keyboard.type('paper moons')
  await expect(page.locator('.inspector h2')).toHaveText('Paper Moons')
})

for (const touch of [false, true]) {
  test.describe('Recording player ' + (touch ? 'touch' : 'desktop'), () => {
    test.use({ hasTouch: touch, viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 960 } })
    test('requests only on demand and unloads when inspecting a connection', async ({ page }) => {
      let lookups = 0
      await page.route('**/__catalog/graph', route => route.fulfill({ json: atlas }))
      await page.route('**/__catalog/recording-player', route => {
        ++lookups
        return route.fulfill({ json: { song: route.request().postDataJSON().seed === atlas.nodes[0].id ? '123' : null } })
      })
      await page.route('https://embed.music.apple.com/**', route => route.fulfill({ body: 'Fixture player' }))
      await page.goto(local)
      await expect(page.locator('.viewport')).toBeVisible()
      await page.keyboard.type('amber morning')
      const open = page.getByRole('button', { name: 'Preview on Apple Music' })
      await expect(open).toBeVisible()
      expect(lookups).toBe(0)
      if (touch) await open.tap()
      else await open.click()
      const player = page.locator('iframe[title="Apple Music player"]')
      await expect(player).toHaveAttribute('src', 'https://embed.music.apple.com/in/song/123')
      await page.getByRole('button', { name: /Ivory Lane/ }).click()
      await expect(player).toHaveCount(0)
      await expect(page.getByText('Recommendation from')).toBeVisible()
      await open.click()
      await expect(page.getByText(/No verified preview/)).toBeVisible()
      expect(lookups).toBe(2)
    })
  })
}
