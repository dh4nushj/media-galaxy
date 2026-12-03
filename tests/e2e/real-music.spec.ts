import { expect, test } from '@playwright/test'
import synthetic from '../../public/data/music.json' with { type: 'json' }

test('licensed music loads locally and supports comparison traversal and a weighted journey', async ({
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
    page.getByRole('link', { name: /MagnaTagATune/ }),
  ).toHaveAttribute('href', './licenses/magnatagatune.txt')
  await page.keyboard.press('Escape')
  await page.keyboard.type('southbound')
  await expect(page.locator('.inspector h2')).toHaveText('Southbound')
  await expect(page.locator('.inspector .meta')).toHaveText('Rapoon')
  await expect(page.locator('.related summary')).toContainText(
    'Listener comparisons',
  )
  await page.getByRole('button', { name: /Umi no kami ni kansha/ }).click()
  await expect(page.locator('.inspector h2')).toHaveText(
    'Umi no kami ni kansha',
  )
  await page.getByRole('button', { name: 'Explore this song' }).click()
  await page.getByRole('button', { name: 'Discovery trail' }).click()
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.locator('.inspector h2')).toHaveText('Southbound')
  await page.getByRole('button', { name: 'Find a Path' }).click()
  await page.keyboard.type('maaz zami')
  await expect(page.getByLabel('Graph route')).toContainText('2 links')
  await page.getByRole('button', { name: 'Journey', exact: true }).click()
  await page.getByRole('button', { name: 'Pause journey' }).click()
  await page.getByRole('button', { name: 'Skip to next stop' }).click()
  await expect(page.locator('.inspector h2')).toHaveText(
    'Umi no kami ni kansha',
  )
  await page.getByLabel('Inspect journey stop').selectOption('2')
  await expect(page.locator('.inspector h2')).toHaveText('Maaz zami')
  await page.getByRole('button', { name: 'Movies', exact: true }).click()
  await page.getByRole('button', { name: 'About the movie atlas' }).click()
  await expect(page.getByRole('link', { name: /Curated cinema/ })).toBeVisible()
  expect(external).toEqual([])
})

test.describe('Mobile music archive', () => {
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
    const credits = page.getByRole('link', { name: /MagnaTagATune/ })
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
    expect(await response.text()).toContain('NonCommercial-ShareAlike')
    await page.getByRole('button', { name: 'Close atlas information' }).tap()
    await expect(about).toBeFocused()
    await page.getByRole('button', { name: 'Browse objects' }).tap()
    const first = page.locator('.entries button').first()
    const text = await first.innerText()
    await first.tap()
    const title = await page.locator('.inspector h2').innerText()
    expect(text).toContain(title)
    await expect(page.locator('.related summary')).toContainText(
      'Listener comparisons',
    )
  })
})

test('real catalog load rejects a mislabeled fixture and can retry', async ({
  page,
}) => {
  await page.route('**/data/music-real.json', (route) =>
    route.fulfill({ json: synthetic }),
  )
  await page.goto('/')
  await expect(
    page.getByRole('heading', { name: 'Couldn’t load this atlas' }),
  ).toBeVisible()
  await page.unroute('**/data/music-real.json')
  await page.getByRole('button', { name: 'Retry loading' }).click()
  await page.getByRole('button', { name: 'About the music atlas' }).click()
  await expect(page.getByRole('link', { name: /MagnaTagATune/ })).toBeVisible()
})
