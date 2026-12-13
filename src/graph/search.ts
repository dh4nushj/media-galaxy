import type { AtlasNode, Graph } from './schema'

const sequelNumbers: Record<string, string> = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6' }
const normalize = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
// Compare sequences of letters and digits. Preserve word boundaries separately
// when indexing aliases so both "AC/DC" and "acdc" resolve identically.
export const searchKey = (s: string) => normalize(s).replace(/ /g, '')

interface Hit {
  id: string
  priority: number
  popularity: number
}
interface Branch {
  children: Map<string, Branch>
  best: Hit[]
  exact: Hit[]
}
const branch = (): Branch => ({ children: new Map(), best: [], exact: [] })
function keep(list: Hit[], hit: Hit) {
  const prev = list.findIndex((h) => h.id === hit.id)
  if (prev >= 0) {
    if (list[prev].priority >= hit.priority) return
    list.splice(prev, 1)
  }
  list.push(hit)
  list.sort(
    (a, b) =>
      b.priority - a.priority ||
      b.popularity - a.popularity ||
      a.id.localeCompare(b.id),
  )
  list.length = Math.min(2, list.length)
}
// Each prefix caches its two best distinct items. Bounded edit-distance
// traversal prunes whole subtrees and never scores every catalog record.
export class SearchIndex {
  private root = branch()
  private titles: { key: string; id: string; popularity: number }[] = []
  private literal = new Map<string, (Hit & { credit: string })[]>()
  private wordPrefixes = new Map<string, { id: string; words: string[] }[]>()
  private pending: Generator<void>
  constructor(nodes: readonly AtlasNode[], deferred = false) {
    this.pending = this.build(nodes)
    if (!deferred) this.finish()
  }
  private finish() {
    while (!this.pending.next().done) { /* Complete before querying. */ }
  }
  warm() {
    let timer = 0
    const slice = () => {
      const until = performance.now() + 4
      do {
        if (this.pending.next().done) return
      } while (performance.now() < until)
      timer = window.setTimeout(slice, 0)
    }
    slice()
    return () => clearTimeout(timer)
  }
  private *build(nodes: readonly AtlasNode[]) {
    for (const n of nodes) {
      const insert = (text: string, priority: number) => {
        let at = this.root
        const hit = { id: n.id, priority, popularity: n.popularity ?? 0 }
        for (const c of searchKey(text).slice(0, 80)) {
          let child = at.children.get(c)
          if (!child) {
            child = branch()
            at.children.set(c, child)
          }
          at = child
          keep(at.best, hit)
        }
        keep(at.exact, hit)
      }
      const titles = new Set([n.title, n.film?.originalTitle].filter((t): t is string => !!t))
      for (const title of titles) {
        const raw = title.trim().normalize('NFC').toLowerCase()
        const literal = this.literal.get(raw) ?? []
        literal.push({ id: n.id, priority: 12, popularity: n.popularity ?? 0, credit: searchKey(n.creator) })
        this.literal.set(raw, literal)
        const words = normalize(title.replace(/[’']/g, '')).split(' ')
        const searchable = [...words, ...(!n.film ? normalize(n.creator).split(' ') : [])]
        if (n.year) searchable.push(String(n.year))
        const entry = { id: n.id, words: searchable }
        for (const key of new Set(searchable.filter(w => w.length >= 3).map(w => w.slice(0, 3)))) {
          const bucket = this.wordPrefixes.get(key)
          if (bucket) bucket.push(entry)
          else this.wordPrefixes.set(key, [entry])
        }
        const main = words.join(' ')
        const forms = new Set([main, main.replace(/^(?:the|an|a) /, '')])
        if (n.film) {
          for (const form of [...forms]) {
            const numbered = form.replace(/\b(ii|iii|iv|v|vi)\b/g, m => sequelNumbers[m])
            if (numbered !== form) {
              forms.add(numbered)
              forms.add(numbered.replace(/(?<!part )\b([2-6])\b/, 'part $1'))
            }
          }
        }
        for (const form of forms) {
          this.titles.push({ key: searchKey(form), id: n.id, popularity: n.popularity ?? 0 })
          insert(form, 12)
          if (n.year) insert(form + ' ' + n.year, 12)
          if (!n.film) insert(form + ' ' + n.creator, 11)
        }
        // Index contiguous phrases that begin inside a title (including subtitles).
        for (let i = 1; i < words.length; i++) {
          insert(words.slice(i).join(' '), 5)
          insert(words[i], 3)
        }
      }
      insert(n.creator, 8)
      for (const word of normalize(n.creator).split(' ')) insert(word, 3)
      yield
    }
    this.titles.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  }
  // A query such as "front civ" can abbreviate separate title words.
  // Start from its rarest indexed word prefix, then verify every word in order.
  private matchWords(input: string, scores: Map<string, number>) {
    const terms = normalize(input.replace(/[’']/g, '')).split(' ')
    if (terms.length < 2) return
    const buckets = terms.filter(t => t.length >= 3)
      .map(t => this.wordPrefixes.get(t.slice(0, 3)) ?? [])
    if (!buckets.length) return
    for (const { id, words } of buckets.reduce((a, b) => a.length <= b.length ? a : b)) {
      let next = 0, score = 75
      for (const term of terms) {
        const at = words.findIndex((word, i) => i >= next && word.startsWith(term))
        if (at === -1 || (next && at - next > 2)) { score = 0; break }
        score += (words[at] === term ? 2 : 0) - Math.min(3, at - next)
        next = at + 1
      }
      if (score) scores.set(id, Math.max(score, scores.get(id) ?? 0))
    }
  }

  candidates(input: string): string[] {
    this.finish()
    const q = Array.from(searchKey(input).slice(0, 80))
    const scores = new Map<string, number>()
    const raw = input.trim().normalize('NFC').toLowerCase()
    for (const h of this.literal.get(raw) ?? []) scores.set(h.id, 120 + h.popularity)
    for (let split = raw.indexOf(' '); split !== -1; split = raw.indexOf(' ', split + 1)) {
      const credit = searchKey(raw.slice(split + 1))
      for (const h of this.literal.get(raw.slice(0, split)) ?? []) {
        if (credit && h.credit.startsWith(credit)) scores.set(h.id, 116 + h.popularity)
      }
    }
    const ranked = () => [...scores].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    if (!q.length) return ranked().map(([id]) => id)
    // Sorted title aliases enumerate the whole franchise even when the trie
    // caches only two representatives for fast typo and credit lookup.
    const key = q.join('')
    let low = 0, high = this.titles.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (this.titles[mid].key < key) low = mid + 1
      else high = mid
    }
    const titleIds = new Set<string>()
    for (let i = low; i < this.titles.length && this.titles[i].key.startsWith(key); i++) {
      const h = this.titles[i]
      if (q.length < 3 && h.key !== key) break
      titleIds.add(h.id)
      scores.set(h.id, Math.max(scores.get(h.id) ?? 0, 92 + h.popularity))
    }
    if (q.length < 3) return ranked().map(([id]) => id)
    const collect = (hits: Hit[], base: number, exact: boolean) => {
      for (const [rank, h] of hits.entries()) {
        // A complete creator name resolves to its most popular item.
        const score =
          base + (exact && h.priority >= 11 ? 8 : 0) +
          h.priority +
          Math.min(1, Math.max(0, h.popularity)) +
          (exact && rank === 0 && h.priority === 8 ? 4 : 0)
        scores.set(h.id, Math.max(scores.get(h.id) ?? 0, score))
      }
    }
    let prefix: Branch | undefined = this.root
    for (const c of q) prefix = prefix?.children.get(c)
    if (prefix) {
      collect(prefix.best, 80, false)
      collect(prefix.exact, 90, true)
    } else {
      this.matchWords(input, scores)
    }
    if (!scores.size && q.length >= 4 && !/\b(?:19|20)\d{2}$/.test(input)) {
      const limit = q.length >= 9 ? 2 : 1
      const walk = (
        at: Branch,
        row: number[],
        older: number[] | null,
        last: string,
        depth: number,
      ) => {
        for (const [c, next] of at.children) {
          const current = [depth + 1]
          for (let j = 1; j <= q.length; j++) {
            let d = Math.min(
              current[j - 1] + 1,
              row[j] + 1,
              row[j - 1] + Number(c !== q[j - 1]),
            )
            if (older && j > 1 && c === q[j - 2] && last === q[j - 1])
              d = Math.min(d, older[j - 2] + 1)
            current.push(d)
          }
          const edits = current[q.length]
          if (edits <= limit) {
            collect(next.best, 75 - edits * 6, false)
            collect(next.exact, 80 - edits * 6, true)
          }
          if (depth + 1 < q.length + limit && Math.min(...current) <= limit)
            walk(next, current, row, c, depth + 1)
        }
      }
      walk(this.root, q.map((_, i) => i).concat(q.length), null, '', 0)
    }
    const sorted = ranked()
    return sorted.filter(([id, score]) => titleIds.has(id) || sorted[0][1] - score < 2.2)
      .map(([id]) => id)
  }
  match(input: string): string | null {
    return this.candidates(input)[0] ?? null
  }
}

const indexes = new WeakMap<Graph, SearchIndex>()
export function searchFor(graph: Graph) {
  let index = indexes.get(graph)
  if (!index) {
    index = new SearchIndex(graph.nodes,true)
    indexes.set(graph,index)
  }
  return index
}
