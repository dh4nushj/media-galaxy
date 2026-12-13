import { afterEach, expect, it, vi } from 'vitest'
import { factoryVisuals } from '../src/render/visualConfig'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('allocates independent page seeds without mutating review settings or rerolling during switches', async () => {
  let next = 10
  vi.stubGlobal('crypto', { getRandomValues: (a: Uint32Array) => a.fill(++next) })
  const music = { ...factoryVisuals.music, mode: 'randomized', seed: 99, palette: ['#778899'] }
  const movies = { ...factoryVisuals.movies, mode: 'randomized', seed: 99 }
  const document = { version: 1, music, movies }
  const original = structuredClone(document)
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => document })))
  const { openingVisuals, pageLayout } = await import('../src/ui/visualDefaults')
  const first = await openingVisuals('music')
  const second = await openingVisuals('movies')
  expect(first.config.seed).not.toEqual(second.config.seed)
  expect(first.config).toEqual({ ...music, seed: first.config.seed })
  expect(second.config).toEqual({ ...movies, seed: second.config.seed })
  expect(await openingVisuals('music')).toEqual(first)
  expect(await openingVisuals('movies')).toEqual(second)
  expect(pageLayout('music', first.config)).toEqual(first.config)
  expect(pageLayout('music', { ...first.config, strength: 0 }).strength).toBeGreaterThan(0)
  expect(fetch).toHaveBeenCalledTimes(1)
  vi.resetModules()
  movies.mode = 'fixed'
  const refreshed = await import('../src/ui/visualDefaults')
  expect((await refreshed.openingVisuals('music')).config.seed).not.toEqual(first.config.seed)
  expect((await refreshed.openingVisuals('movies')).config).toEqual(movies)
  expect(document).toEqual({ ...original, movies: { ...original.movies, mode: 'fixed' } })
})
