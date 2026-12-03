import { expect, test } from '@playwright/test'

test('idle accretion flows inside its retained sky region', async ({ page }) => {
  await page.goto('http://127.0.0.1:4174/?catalog=synthetic')
  const result = await page.evaluate(async () => {
    const modulePath = '/src/render/AtlasScene.ts'
    const { AtlasScene } = await import(modulePath)
    const graph = await (await fetch('/data/music.json')).json()
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;inset:0'
    document.body.append(host)
    const scene = new AtlasScene(host, graph, () => {}, () => {}, true, undefined, 'minimal')
    try {
      await new Promise(requestAnimationFrame)
      const gl = scene.renderer.getContext() as WebGL2RenderingContext
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
      const read = () => {
        const pixels = new Uint8Array(w*h*4)
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
        return pixels
      }
      scene.renderSky(1000)
      const before = read()
      scene.renderSky(4000, true)
      const after = read()
      const [left,bottom,width,height] = gl.getParameter(gl.SCISSOR_BOX) as Int32Array
      let inside = 0, outside = 0
      for (let pixel = 0; pixel < w*h; pixel++) {
        const i = pixel*4
        if (before[i] === after[i] && before[i+1] === after[i+1] && before[i+2] === after[i+2]) continue
        const x = pixel%w, y = Math.floor(pixel/w)
        if (x >= left && x < left+width && y >= bottom && y < bottom+height) inside++
        else outside++
      }
      return { inside, outside, area: width*height/(w*h) }
    } finally { scene.dispose(); host.remove() }
  })
  expect(result.inside).toBeGreaterThan(100)
  expect(result.outside).toBe(0)
  expect(result.area).toBeLessThan(.5)
})
