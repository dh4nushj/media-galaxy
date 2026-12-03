import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

const actions = new Set(['status', 'graph', 'preview', 'confirm', 'prepare', 'resume', 'validate',
  'accept', 'build', 'edits', 'edit', 'undo', 'recording-player'])
const movies = new Set(['movie-status','movie-graph','movie-preview','movie-add','movie-refresh','movie-build'])
const movieWorker = fileURLToPath(new URL('../data/scripts/movie_sync.py', import.meta.url))
const local = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const python = fileURLToPath(new URL('../.venv/bin/python', import.meta.url))
const worker = fileURLToPath(new URL('../data/scripts/catalog_manager.py', import.meta.url))

export function catalogServer(token?: string): Plugin {
  let active = 0
  return {
    name: 'local-catalog-manager',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const prefix = '/__catalog/'
        if (!req.url?.startsWith(prefix)) return next()
        const action = req.url.slice(prefix.length)
        const host = req.headers.host ?? ''
        function reply(code: number, value: unknown) {
          res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff' })
          res.end(JSON.stringify(value))
        }
        if (!local.has(req.socket.remoteAddress ?? '') || !local.has(req.socket.localAddress ?? '') ||
            !/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host) ||
            req.headers.origin !== 'http://' + host || req.headers['x-media-galaxy'] !== 'local') {
          return reply(403, { error: 'Open the manager from its local address.' })
        }
        if (req.method !== 'POST' || (!actions.has(action) && !movies.has(action)) ||
            req.headers['content-type']?.split(';')[0] !== 'application/json') {
          return reply(400, { error: 'Unknown catalog request.' })
        }
        if (active >= 4) return reply(429, { error: 'A catalog operation is in progress. Try again shortly.' })
        active++
        try {
          const chunks: Buffer[] = []
          let bytes = 0
          for await (const chunk of req) {
            bytes += chunk.length
            if (bytes > 8 * 1024 * 1024) return reply(413, { error: 'The upload exceeds 8 MiB.' })
            chunks.push(chunk)
          }
          const result = await new Promise<string>((resolve, reject) => {
            const child = execFile(python, [movies.has(action) ? movieWorker : worker, action], {
              timeout: 600_000, maxBuffer: 32 * 1024 * 1024,
              env: { ...process.env, APPLE_MUSIC_DEVELOPER_TOKEN: token ?? '' },
            }, (error, out) => error ? reject(error) : resolve(out))
            if (action === 'recording-player') {
              const stopLookup = () => child.kill()
              res.once('close', stopLookup)
              child.once('exit', () => res.off('close', stopLookup))
              if (res.destroyed) stopLookup()
            }
            child.stdin!.on('error', reject)
            child.stdin!.end(Buffer.concat(chunks))
          })
          const response = JSON.parse(result)
          return response.ok ? reply(200, response.result) : reply(400, { error: response.error })
        } catch {
          return reply(503, { error: 'The local worker could not finish. Check the Python environment and retry.' })
        } finally {
          active--
        }
      })
    },
  }
}
