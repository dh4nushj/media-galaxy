import type { AtlasNode } from './schema'
import { searchKey } from './search'

export type GroupKind = 'artist' | 'album' | 'director' | 'genre' | 'decade'
export interface Constellation {
  kind: GroupKind
  name: string
  credit: string
  ids: string[]
}
const identity = (value: string) =>
  value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
const albumKey = (n: AtlasNode) =>
  JSON.stringify([identity(n.creator), identity(n.album ?? '')])

export class Constellations {
  readonly artist = new Map<string, Constellation>()
  readonly album = new Map<string, Constellation>()
  readonly director = new Map<string, Constellation>()
  readonly genre = new Map<string, Constellation>()
  readonly decade = new Map<string, Constellation>()
  private names = new Map<string, Constellation | null>()
  constructor(nodes: readonly AtlasNode[]) {
    for (const n of nodes) {
      if (n.film) {
        const add = (kind: GroupKind, name: string) => {
          const key = identity(name)
          const group = this[kind].get(key) ?? { kind, name, credit: '', ids: [] }
          group.ids.push(n.id)
          this[kind].set(key, group)
        }
        for (const name of n.film.credits) add('director', name)
        for (const name of n.tags ?? []) add('genre', name)
        if (n.year !== null) add('decade', Math.floor(n.year / 10) * 10 + 's')
        continue
      }
      for (const kind of ['artist', 'album'] as const) {
        const name = kind === 'artist' ? n.creator : n.album
        if (!name?.trim()) continue
        const key = kind === 'artist' ? identity(name) : albumKey(n)
        const group = this[kind].get(key) ?? {
          kind,
          name,
          credit: n.creator,
          ids: [],
        }
        group.ids.push(n.id)
        this[kind].set(key, group)
      }
    }
    // Exact title selection wins. Ambiguous release names remain browsable.
    for (const n of nodes) this.names.set(searchKey(n.title), null)
    for (const group of [...this.artist.values(), ...this.album.values(),
      ...this.director.values(), ...this.genre.values(), ...this.decade.values()]) {
      const key = searchKey(group.name)
      this.names.set(key, this.names.has(key) ? null : group)
    }
  }
  forNode(n: AtlasNode, kind: GroupKind, name?: string) {
    if (kind === 'director' || kind === 'genre' || kind === 'decade')
      return name ? this[kind].get(identity(name)) : undefined
    return this[kind].get(kind === 'artist' ? identity(n.creator) : albumKey(n))
  }
  exact(query: string) {
    const key = searchKey(query)
    return key.length >= 3 ? this.names.get(key) : null
  }
}
