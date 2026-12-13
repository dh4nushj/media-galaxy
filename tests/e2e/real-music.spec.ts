import { expect, test } from '@playwright/test'
import synthetic from '../../public/data/music.json' with { type: 'json' }

test('licensed music loads locally and supports curated traversal and a weighted journey', async ({
  page,
}) => {
  const external: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).hostname !== '127.0.0.1')
      external.push(request.url())
  })
  await page.goto('/')
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await page.getByRole('button', { name: 'About the music atlas' }).click()
  await expect(
    page.getByRole('link', { name: /Curated recordings/ }),
  ).toHaveAttribute('href', './licenses/recordings.txt')
  await page.keyboard.press('Escape')
  await page.keyboard.type('one more time')
  await expect(page.locator('.inspector h2')).toHaveText('One More Time')
  await expect(page.locator('.inspector')).toContainText('Daft Punk')
  await expect(page.locator('.curation-credit').first()).toContainText(
    'AI-curated recommendations',
  )
  await page.locator('.inspector').getByRole('button', { name: /Around the World/ }).click()
  await expect(page.locator('.inspector h2')).toHaveText(
    'Around the World',
  )
  await page.getByRole('button', { name: 'Explore this song' }).click()
  await page.getByRole('button', { name: 'Discovery trail' }).click()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.locator('.inspector h2')).toHaveText('One More Time')
  await page.getByRole('button', { name: 'Find a Path' }).click()
  await page.keyboard.type('around the world')
  await expect(page.getByLabel('Graph route')).toContainText('Around the World')
  await page.getByRole('button', { name: 'Journey', exact: true }).click()
  await page.getByRole('button', { name: 'Pause journey' }).click()
  await page.getByRole('button', { name: 'Skip to next stop' }).click()
  await expect(page.locator('.inspector h2')).toHaveText(
    'Around the World',
  )
  await page.getByRole('button', { name: 'Movies', exact: true }).click()
  await page.getByRole('button', { name: 'About the movie atlas' }).click()
  await expect(page.getByRole('link', { name: /Curated cinema/ })).toBeVisible()
  expect(external).toEqual([])
})

test.describe('Mobile curated music', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 360, height: 800 },
    reducedMotion: 'reduce',
  })
  test('credits and touch discovery remain accessible on a narrow viewport', async ({
    page,
  }) => {
    await page.goto('/')
    await expect(page.locator('[data-mode="3D"]')).toBeVisible()
    const about = page.getByRole('button', { name: 'About the music atlas' })
    await about.tap()
    const credits = page.getByRole('link', { name: /Curated recordings/ })
    await expect(credits).toBeVisible()
    const link = await about.boundingBox()
    const toggle = await page
      .getByRole('navigation', { name: 'Media universe' })
      .boundingBox()
    expect(link!.x + link!.width).toBeLessThan(toggle!.x)
    const response = await page.request.get(
      (await credits.getAttribute('href'))!,
    )
    expect(response.ok()).toBe(true)
    expect(await response.text()).toContain('CC BY-NC-SA 3.0')
    await page.getByRole('button', { name: 'Close atlas information' }).tap()
    await expect(about).toBeFocused()
    await page.getByRole('button', { name: 'Browse objects' }).tap()
    const first = page.locator('.entries button').first()
    const text = await first.innerText()
    await first.tap()
    const title = await page.locator('.inspector h2').innerText()
    expect(text).toContain(title)
    await page.getByRole('button', {name: 'Expand details'}).tap()
    await expect(page.locator('.curation-credit').first()).toContainText(
      'AI-curated recommendations',
    )
  })
})

test('real catalog load rejects a mislabeled fixture and can retry', async ({
  page,
}) => {
  await page.route('**/data/recordings.json', (route) =>
    route.fulfill({ json: synthetic }),
  )
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Couldn’t load this atlas' }),
  ).toBeVisible()
  await page.unroute('**/data/recordings.json')
  await page.getByRole('button', { name: 'Retry loading' }).click()
  await page.getByRole('button', { name: 'About the music atlas' }).click()
  await expect(page.getByRole('link', { name: /Curated recordings/ })).toBeVisible()
})
