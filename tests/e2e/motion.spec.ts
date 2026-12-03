import { test, expect } from '@playwright/test'

test('entrance yields to input and does not replay on a medium switch', async ({ page }) => {
  await page.goto('/?catalog=synthetic')
  const entering = page.locator('.canvas-host[data-entering]')
  await expect(entering).toHaveCount(1)
  await page.keyboard.press('Shift')
  await expect(entering).toHaveCount(0)
  await page.getByRole('button', {name:'Movies',exact:true}).click()
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await expect(entering).toHaveCount(0)
})

test('reduced motion skips entrance and selection pulse', async ({ page }) => {
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/?catalog=synthetic')
  await expect(page.locator('[data-mode="3D"]')).toBeVisible()
  await expect(page.locator('[data-entering]')).toHaveCount(0)
  await page.keyboard.type('solar drift')
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift')
  await expect(page.locator('.selection-pulse')).toBeHidden()
})

test('decorative landmark can stay disabled across reloads during exploration', async ({ page }) => {
  await page.goto('/?catalog=synthetic')
  const button = page.getByRole('button', { name: 'Black hole' })
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await button.click()
  await page.reload()
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.type('solar drift')
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift')
})

test('wheel input stops a focus flight at the current target', async ({ page }) => {
  await page.goto('http://127.0.0.1:4174/?catalog=synthetic')
  const result = await page.evaluate(async () => {
    const modulePath = '/src/render/AtlasScene.ts'
    const { AtlasScene } = await import(modulePath)
    const graph = await (await fetch('/data/music.json')).json()
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;inset:0'
    document.body.append(host)
    const scene = new AtlasScene(host, graph, () => {}, () => {})
    try {
      scene.focus([graph.nodes[0].id])
      await new Promise(resolve => setTimeout(resolve, 120))
      host.querySelector('canvas')!.dispatchEvent(new WheelEvent('wheel', {deltaY: -40, cancelable: true}))
      const stopped = scene.controls.target.clone()
      await new Promise(resolve => setTimeout(resolve, 450))
      return stopped.distanceTo(scene.controls.target)
    } finally { scene.dispose(); host.remove() }
  })
  expect(result).toBeLessThan(.0001)
})
