import type { Graph, Medium } from '../graph/schema'

export function publicSession() {
  return new URLSearchParams(location.search).get('catalog') !== 'private'
}

export function shareable(graph: Graph) {
  return publicSession() && ['magnatagatune', 'curated-cinema', 'expanded-cinema', 'curated-music', 'synthetic'].includes(graph.source)
}

export function readMediaLink() {
  const params = new URLSearchParams(location.search)
  const mode = params.get('mode')
  const medium: Medium = publicSession() && mode === 'movies' ? 'movies' : 'music'
  return {
    medium,
    id: publicSession() ? params.get('id') : null,
    invalidMode: publicSession() && (mode !== null || params.has('id')) && mode !== 'music' && mode !== 'movies',
  }
}

export function mediaUrl(medium: Medium, id: string | null) {
  const url = new URL(location.pathname, location.origin)
  if (new URLSearchParams(location.search).get('catalog') === 'synthetic') url.searchParams.set('catalog', 'synthetic')
  url.searchParams.set('mode', medium)
  if (id !== null) url.searchParams.set('id', id)
  return url
}

export function navigateMedia(medium: Medium, id: string | null) {
  if (!publicSession()) return
  const url = new URL(location.href)
  url.searchParams.set('mode', medium)
  if (id === null) url.searchParams.delete('id')
  else url.searchParams.set('id', id)
  if (url.href !== location.href) history.pushState(null, '', url)
}
