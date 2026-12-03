import type { AtlasNode } from './schema'

export function discover(nodes: readonly AtlasNode[], visited: readonly string[], random = Math.random) {
  const recent = new Set<string>()
  const limit = Math.min(12, nodes.length - 1)
  for (let i = visited.length - 1; i >= 0 && recent.size < limit; i--) recent.add(visited[i])
  const available = nodes.filter(node => !recent.has(node.id))
  const connected = available.filter(node => node.edges.some(edge => edge.weight > 0))
  const pool = connected.length ? connected : available
  return pool[Math.floor(random() * pool.length)]?.id
}
