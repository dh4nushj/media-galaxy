import type { AtlasNode } from './schema'

type Entry = [number, string]
// Binary min-heap. Stale entries are discarded when popped.
class Frontier {
  private entries: Entry[] = []
  push(entry: Entry) {
    let i = this.entries.length
    this.entries.push(entry)
    while (i) {
      const parent = (i - 1) >> 1
      if (this.entries[parent][0] <= entry[0]) break
      this.entries[i] = this.entries[parent]
      i = parent
    }
    this.entries[i] = entry
  }
  pop() {
    const root = this.entries[0],
      last = this.entries.pop()
    if (!this.entries.length || !last) return root
    let i = 0
    while (i * 2 + 1 < this.entries.length) {
      let child = i * 2 + 1
      if (
        child + 1 < this.entries.length &&
        this.entries[child + 1][0] < this.entries[child][0]
      )
        child++
      if (this.entries[child][0] >= last[0]) break
      this.entries[i] = this.entries[child]
      i = child
    }
    this.entries[i] = last
    return root
  }
}
export function shortestPath(
  nodes: ReadonlyMap<string, AtlasNode>,
  from: string,
  to: string,
): string[] | null {
  if (!nodes.has(from) || !nodes.has(to)) return null
  const frontier = new Frontier(),
    cost = new Map([[from, 0]]),
    parent = new Map<string, string>()
  frontier.push([0, from])
  for (let current = frontier.pop(); current; current = frontier.pop()) {
    const [distance, id] = current
    if (distance !== cost.get(id)) continue
    if (id === to) {
      const route = [to]
      let step = to
      while (parent.has(step)) {
        step = parent.get(step)!
        route.push(step)
      }
      return route.reverse()
    }
    for (const e of nodes.get(id)!.edges) {
      const d = distance - Math.log(e.weight)
      if (d < (cost.get(e.to) ?? Infinity)) {
        cost.set(e.to, d)
        parent.set(e.to, id)
        frontier.push([d, e.to])
      }
    }
  }
  return null
}
