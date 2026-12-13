import { expect, test } from '@playwright/test'
import { showcase } from '../../src/render/landmarkConfig'

test('opted-in sky shares a texture across switches and keeps Studio private', async ({ page }) => {
  const errors: string[] = []
  let textures = 0
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('request', (r) => {
    if (r.url().includes('stellar-fields')) textures++
  })
  await page.route('**/visual-defaults.json', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), landmarks: showcase } })
  })
  await page.goto('/?catalog=synthetic')
  await expect(page.locator('.star-label:visible').first()).toBeVisible()
  await expect.poll(() => textures).toBe(1)
  await expect(page.getByText('Astronomical Landmarks')).toHaveCount(0)
  await page.locator('.modes button').last().click()
  await expect(page.locator('[data-handoff] .node-labels')).toHaveCSS('opacity', '1')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.modes button').first().click()
  await expect(page.getByRole('button', { name: 'About the music atlas' })).toBeEnabled()
  await expect(page.locator('.star-label:visible').first()).toBeVisible()
  expect(textures).toBe(1)
  expect(errors.filter((e) => /shader|WebGL/i.test(e))).toEqual([])
})
