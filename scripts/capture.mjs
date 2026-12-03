// Run after npm run build. All captures use the production bundle and its real GPU scene.
import { mkdir } from 'node:fs/promises'
import process from 'node:process'
import { log } from 'node:console'
import { chromium } from '@playwright/test'
import { preview } from 'vite'

const output = process.env.MEDIA_GALAXY_CAPTURE_DIR || 'docs/screenshots'
await mkdir(output, { recursive: true })
const server = await preview({
  preview: { host: '127.0.0.1', port: 4184, strictPort: true },
})
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ['--enable-unsafe-swiftshader'],
  })
  async function open(viewport, mobile = false, cinema = false) {
    const page = await browser.newPage({
      viewport,
      isMobile: mobile,
      hasTouch: mobile,
      reducedMotion: 'reduce',
    })
    await page.goto('http://127.0.0.1:4184/' + (cinema ? '' : '?catalog=synthetic'))
    if (cinema) {
      await page.getByRole('button', { name: 'Movies', exact: true }).click()
      await page.locator('button[aria-label="About the movie atlas"]:enabled').waitFor()
    }
    await page.locator('[data-mode="3D"]').waitFor()
    await page.waitForFunction('document.fonts.status === "loaded"')
    await page.locator('.star-label:visible').first().waitFor()
    return page
  }
  const desktop = await open({ width: 1440, height: 900 })
  const renderer = await desktop.locator('canvas').evaluate((canvas) => {
    const gl = canvas.getContext('webgl2')
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return info
      ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER)
  })
  log(browser.version(), renderer)
  await desktop.screenshot({ path: output + '/desktop.png' })
  // A quarter orbit puts the previous shallow fixture almost edge-on.
  await desktop.mouse.move(760, 440)
  await desktop.mouse.down()
  await desktop.mouse.move(978, 469, { steps: 16 })
  await desktop.mouse.up()
  await desktop.screenshot({ path: output + '/rotated.png' })
  await desktop.getByRole('button', { name: 'Reset view' }).click()
  const zoom = desktop.getByRole('button', { name: 'Zoom in' })
  await zoom.click()
  await zoom.click()
  await desktop.screenshot({ path: output + '/zoomed.png' })
  await desktop.getByRole('button', { name: 'Reset view' }).click()
  await desktop.keyboard.type('solar drift')
  await desktop
    .locator('.query[aria-hidden="true"]')
    .waitFor({ state: 'attached' })
  await desktop.screenshot({ path: output + '/selection.png' })
  await desktop.getByRole('button', { name: 'Find a Path' }).click()
  await desktop.keyboard.type('glass fields')
  await desktop.getByRole('button', { name: 'Journey', exact: true }).waitFor()
  await desktop.screenshot({ path: output + '/path.png' })
  await desktop.close()
  const mobile = await open({ width: 390, height: 844 }, true)
  await mobile.screenshot({ path: output + '/mobile.png' })
  await mobile.getByRole('button', { name: 'More map tools' }).tap()
  await mobile.screenshot({ path: output + '/mobile-map-tools.png' })
  await mobile.getByRole('button', { name: 'More map tools' }).tap()
  await mobile.getByRole('button', { name: 'Browse objects' }).tap()
  await mobile.getByRole('button', { name: /Afterglow/ }).tap()
  await mobile.locator('.inspector').waitFor()
  await mobile.screenshot({ path: output + '/mobile-selection.png' })
  await mobile.close()
  const cinema = await open({ width: 1440, height: 900 }, false, true)
  await cinema.screenshot({ path: output + '/cinema.png' })
  await cinema.getByRole('button', { name: 'About the movie atlas' }).click()
  await cinema.getByText('Color legend', { exact: true }).click()
  await cinema.screenshot({ path: output + '/cinema-legend.png' })
  await cinema.getByRole('button', { name: 'Close atlas information' }).click()
  await cinema.keyboard.type('mulholland drive')
  await cinema.getByRole('button', { name: 'Cinematic discovery' }).click()
  await cinema.locator('.curation li button').filter({ hasText: 'Sunset Boulevard' }).click()
  await cinema.getByRole('button', { name: 'Explore this film' }).waitFor()
  await cinema.locator('.query[aria-hidden="true"]').waitFor({ state: 'attached' })
  await cinema.screenshot({ path: output + '/cinema-preview.png' })
  const fullscreen = cinema.getByRole('button', { name: 'Enter fullscreen' })
  if (await fullscreen.isVisible()) {
    await fullscreen.click()
    await cinema.getByRole('button', { name: 'Discover a random star' }).click()
    await cinema.getByRole('button', { name: 'Copy link' }).waitFor()
    await cinema.screenshot({ path: output + '/fullscreen-discovery.png' })
  }
  await cinema.close()
  const touchCinema = await open({ width: 390, height: 844 }, true, true)
  await touchCinema.keyboard.type('chungking express')
  await touchCinema.locator('.film-info').waitFor()
  await touchCinema.locator('.query[aria-hidden="true"]').waitFor({ state: 'attached' })
  await touchCinema.screenshot({ path: output + '/cinema-mobile.png' })
  await touchCinema.close()
} finally {
  await browser?.close()
  await server.close()
}
