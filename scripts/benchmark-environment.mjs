// From the project root. Pass a checkout of the pre-environment revision to measure the baseline.
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import process from 'node:process'
import { log } from 'node:console'

const baseline = process.argv[2]
const server = await createServer({
  root: resolve(baseline ?? '.'), configFile: false, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, fs: {
    deny: ['.env', '.env.*', '**/.git/**', '**/data/private/**', '**/data/imports/**'],
  } },
  plugins: [{
    name: 'environment-benchmark',
    configureServer(vite) {
      vite.middlewares.use('/review', (_request, response) => {
        response.setHeader('Content-Type', 'text/html')
        response.end('<meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/src/ui/styles.css"><div id="host" class="canvas-host"></div>')
      })
    },
  }],
})

async function sample(page, graph, quality) {
  return page.evaluate(async ({ graph, quality }) => {
    const { AtlasScene } = await import('/src/render/AtlasScene.ts')
    const scene = new AtlasScene(globalThis.document.querySelector('#host'), graph, () => {}, () => {})
    const frame = () => new Promise(globalThis.requestAnimationFrame)
    const wait = ms => new Promise(resolve => globalThis.setTimeout(resolve, ms))
    try {
      scene.setQuality?.(quality)
      if (scene.environment) scene.environment.nextMeteor = 2
      await globalThis.document.fonts.ready
      await wait(1100)
      const intervals = []
      let meteorSamples = 0, previous = await frame()
      for (let i = 0; i < 54; i++) {
        scene.camera.position.applyAxisAngle(scene.camera.up, Math.floor(i / 14) % 2 ? -.009 : .009)
        scene.request()
        const now = await frame()
        if (i >= 6) {
          intervals.push(now - previous)
          if (scene.environment?.streaking) meteorSamples++
        }
        previous = now
      }
      const renderer = scene.renderer, ratio = renderer.getPixelRatio()
      await wait(1100)
      const first = renderer.info.render.frame, start = globalThis.performance.now()
      await wait(3000)
      const idleHz = (renderer.info.render.frame - first) * 1000 / (globalThis.performance.now() - start)
      const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info')
      intervals.sort((a,b) => a-b)
      return { median: intervals[23], p95: intervals[45], idleHz, ratio, meteorSamples,
        ...renderer.info.memory, calls: renderer.info.render.calls, programs: renderer.info.programs.length,
        gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) }
    } finally { scene.dispose() }
  }, { graph, quality })
}

await server.listen()
let browser
try {
  browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'],
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH })
  for (const [medium, path] of [['music','apple/curated.json'], ['movies','movies/galaxy.json']]) {
    const data = JSON.parse(await readFile('data/private/' + path, 'utf8'))
    const graph = data.graph ?? data
    for (const viewport of [{width:1440,height:900}, {width:390,height:844}]) {
      for (const quality of baseline ? ['original'] : ['minimal','balanced','cinematic']) {
        const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
        await page.goto(server.resolvedUrls.local[0] + 'review')
        const stats = await sample(page, graph, quality)
        log(JSON.stringify({ medium, nodes: graph.nodes.length, viewport, quality, browser: browser.version(), ...stats }))
        await page.close()
      }
    }
  }
} finally { await browser?.close(); await server.close() }
