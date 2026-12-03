// Local Chromium benchmark on deterministic synthetic positions. No provider data or network services.
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import process from 'node:process'
import { log } from 'node:console'

const server = await createServer({
  server: { host: '127.0.0.1', port: 4197, strictPort: true },
  logLevel: 'error',
  plugins: [{
    name: 'movie-benchmark',
    configureServer(vite) {
      vite.middlewares.use('/benchmark', (_req, res) => {
        res.setHeader('Content-Type', 'text/html')
        res.end('<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/src/ui/styles.css"><div id="scene" style="position:fixed;inset:0"></div>')
      })
    },
  }],
})
await server.listen()
let browser
try {
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'], executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH })
  log('Chromium ' + browser.version())
  for (const mobile of [false, true]) {
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' })
    await page.goto('http://127.0.0.1:4197/benchmark')
    for (const count of [1000, 3000, 5000]) {
      const stats = await page.evaluate(async (count) => {
        const { AtlasScene } = await import('/src/render/AtlasScene.ts')
        const host = globalThis.document.querySelector('#scene')
        let seed = 42
        const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
        const nodes = Array.from({ length: count }, (_, i) => {
          const phi = 2 * Math.PI * rand(), z = rand() * 2 - 1, radius = 90 * Math.cbrt(rand())
          const ring = radius * Math.sqrt(1-z*z)
          return { id: 'film-Q' + (i+1), title: 'Film ' + (i+1), creator: 'Director', group: i%2, popularity: null,
            edges: [], position: [ring*Math.cos(phi), ring*Math.sin(phi), radius*z] }
        })
        const graph = { medium:'movies', source:'local-cinema', provenance:{mode:'curated'}, nodes,
          groups:[{ name:'Drama',color:'#9badff' },{ name:'Animation',color:'#eda769' }] }
        const started = globalThis.performance.now()
        const scene = new AtlasScene(host, graph, () => {}, () => {})
        const construct = globalThis.performance.now() - started
        const frame = () => new Promise(r => globalThis.requestAnimationFrame(r))
        await frame()
        const renderer = scene.renderer
        const gl = renderer.getContext()
        const ext = gl.getExtension('WEBGL_debug_renderer_info')
        const gpu = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
        const draw = [], times = []
        let lastDraw = 0
        const drawScene = scene.draw
        scene.draw = time => {
          const t = globalThis.performance.now()
          drawScene(time)
          lastDraw = globalThis.performance.now() - t
        }
        let prev = await frame()
        for (let i = 0; i < 54; i++) {
          scene.camera.position.applyAxisAngle(scene.camera.up, .009)
          scene.request()
          const now = await frame()
          if (i >= 6) { draw.push(lastDraw); times.push(now-prev) }
          prev = now
        }
        const quantile = (a, p) => +a.sort((x,y)=>x-y)[Math.floor((a.length-1)*p)].toFixed(1)
        const result = { count, gpu, constructMs: +construct.toFixed(1), frameMedianMs: quantile(times,.5),
          frameP95Ms: quantile(times,.95), drawMedianMs: quantile(draw,.5),
          bufferRatio: renderer.getPixelRatio(), visibleLabels: host.querySelectorAll('.star-label:not([hidden])').length }
        scene.dispose()
        host.replaceChildren()
        return result
      }, count)
      log(JSON.stringify({ ...viewport, mobile, ...stats }))
    }
    await page.close()
  }
} finally {
  await browser?.close()
  await server.close()
}
