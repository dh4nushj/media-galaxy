import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' })

test('mobile search releases the optical surface even when the hidden query retains text', async ({ page }) => {
  await page.goto('/?catalog=synthetic')
  await page.waitForSelector('[data-lenses] .star-label:visible')
  const open = page.getByRole('button', { name: 'Search galaxy' })
  const input = page.getByRole('textbox', { name: 'Galaxy search query' })
  const query = page.locator('.query')
  // Sample the WebGL sky itself, excluding the HTML text. An unmatched query
  // leaves the reduced-motion camera and selection unchanged.
  const sky = async () => {
    const pixels = await page.locator('.canvas-host canvas').evaluate((canvas: HTMLCanvasElement) => {
      const crop = document.createElement('canvas')
      crop.width = 180
      crop.height = 120
      crop.getContext('2d')!.drawImage(canvas, -105, -100, 390, 844)
      return crop.toDataURL()
    })
    return createHash('sha256').update(pixels).digest('hex')
  }
  const before = await sky()
  for (const action of ['Escape', 'Enter', 'outside']) {
    await open.tap()
    await input.fill('zzzzzz')
    await expect(query).toHaveAttribute('aria-hidden', 'false')
    await expect.poll(sky).not.toBe(before)
    if (action === 'outside') await page.touchscreen.tap(12, 270)
    else await input.press(action)
    await expect(input).not.toBeFocused()
    await expect(query).toHaveAttribute('aria-hidden', 'true')
    await expect.poll(sky).toBe(before)
  }
})

test('outside touch blurs empty search and switching catalogs clears a pending query', async ({ page }) => {
  await page.goto('/?catalog=synthetic')
  const open = page.getByRole('button', { name: 'Search galaxy' })
  const input = page.getByRole('textbox', { name: 'Galaxy search query' })
  await open.tap()
  await expect(input).toBeFocused()
  await page.locator('canvas').dispatchEvent('pointerdown', { pointerType: 'touch' })
  await expect(input).not.toBeFocused()
  await open.tap()
  await input.fill('solar')
  await page.getByRole('button', { name: 'Movies', exact: true }).tap()
  await expect(page.getByRole('button', { name: 'About the movie atlas' })).toBeEnabled()
  await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
  await expect(input).toHaveValue('')
  await open.tap()
  await input.fill('Paper Moons')
  await input.press('Enter')
  await expect(page.locator('.inspector h2')).toHaveText('Paper Moons')
  await expect(input).not.toBeFocused()
  await expect(page.locator('.query')).toHaveAttribute('aria-hidden', 'true')
})
