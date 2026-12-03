import type { AtlasNode, Graph } from './schema'

import { searchKey } from './search'

export function indexNodes(graph: Graph) {
  return new Map(graph.nodes.map((node) => [node.id, node]))
}

export function neighbors(
  node: AtlasNode,
  index: ReadonlyMap<string, AtlasNode>,
) {
  return node.edges.map((edge) => ({
    node: index.get(edge.to)!,
    weight: edge.weight,
  }))
}

export function lookup(graph: Graph, query: string) {
  const words = query.trim().split(/\s+/).map(searchKey)
  return graph.nodes.filter((n) =>
    words.every((word) => searchKey(n.search).includes(word)),
  )
}
