import { expect, test } from '@playwright/test'

test('fullscreen follows browser entry and external exit', async ({ page }) => {
  await page.goto('/')
  const enter = page.getByRole('button', { name: 'Enter fullscreen' })
  const exit = page.getByRole('button', { name: 'Exit fullscreen' })
  await enter.click()
  await expect(exit).toBeVisible()
  await page.evaluate(() => document.exitFullscreen())
  await expect(enter).toBeVisible()
  await enter.click()
  await exit.click()
  await expect(enter).toBeVisible()
  await enter.click()
  await expect(exit).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(enter).toBeVisible()
})

test('unsupported fullscreen leaves discovery usable', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Discover a random star' }).click()
  await expect(page.locator('.inspector h2')).toBeVisible()
  await expect(page.getByRole('button', { name: /fullscreen/ })).toHaveCount(0)
})

test.describe('Touch discovery', () => {
  test.use({ viewport: { width: 320, height: 667 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })
  test('discovers distinct connected films with the landmark disabled', async ({ page }) => {
    await page.goto('/?mode=movies')
    await page.getByRole('button', { name: 'More map tools' }).tap()
    await page.getByRole('button', { name: 'Black hole' }).tap()
    await page.getByRole('button', { name: 'More map tools' }).tap()
    const visited = new Set()
    for (let i = 0; i < 5; i++) {
      await page.getByRole('button', { name: 'Discover a random star' }).tap()
      await expect(page.locator('.inspector')).toHaveAttribute('data-sheet', 'collapsed')
      await expect(page.locator('.inspector h2')).toBeVisible()
      expect(new URL(page.url()).searchParams.get('mode')).toBe('movies')
      visited.add(new URL(page.url()).searchParams.get('id'))
      await expect(page.locator('.selection-pulse')).toBeHidden()
    }
    expect(visited.size).toBe(5)
  })
})

test('the projected landmark accepts a tap only while enabled', async ({ page }) => {
  await page.goto('http://127.0.0.1:4274/?catalog=synthetic')
  const point = await page.evaluate(async () => {
    const modulePath = '/src/render/AtlasScene.ts'
    const { AtlasScene } = await import(modulePath)
    const graph = await (await fetch('/data/music.json')).json()
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;inset:0'
    document.body.append(host)
    host.dataset.discoveries = '0'
    const scene = new AtlasScene(host, graph, () => {}, () => {}, true, () => {
      host.dataset.discoveries = String(Number(host.dataset.discoveries) + 1)
    })
    const disable = document.createElement('button')
    disable.textContent = 'Disable test portal'
    disable.style.cssText = 'position:fixed;right:0;top:0'
    disable.onclick = () => scene.setLandmark(false)
    host.append(disable)
    await new Promise(requestAnimationFrame)
    const center = scene.landmark.getWorldPosition(scene.projected).project(scene.camera)
    return { x: (1 + center.x) * host.clientWidth / 2, y: (1 - center.y) * host.clientHeight / 2 }
  })
  await page.mouse.click(point.x, point.y)
  await expect(page.locator('[data-discoveries]')).toHaveAttribute('data-discoveries', '1')
  await page.getByRole('button', { name: 'Disable test portal' }).click()
  await page.mouse.click(point.x, point.y)
  await expect(page.locator('[data-discoveries]')).toHaveAttribute('data-discoveries', '1')
})
