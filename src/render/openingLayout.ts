import type { Graph } from '../graph/schema'
import { intrinsicOptics, populationSizes } from './population'
import { coreDiameter } from './projection'
import { displayLayout } from './separation'
import type { VisualConfig } from './visualConfig'

export type OpeningLayout = { centers: Float64Array; framingRadius: number }
export const preparedLayouts = new WeakMap<Graph, OpeningLayout>()

export function openingLayout(graph: Graph, config: VisualConfig): OpeningLayout {
  const cinema = graph.medium === 'movies'
  const optics = graph.nodes.map(n => intrinsicOptics(n, cinema, true))
  const cores = optics.map(size => coreDiameter(size, cinema, true))
  const order = cores.map((_, i) => i).sort((a,b) => cores[a]-cores[b] || a-b)
  const sizes = populationSizes(cores, order, graph.medium, config)
  const { positions, framingRadius } = displayLayout(graph.nodes, sizes, optics, cinema, config)
  const centers = new Float64Array(positions.length * 3)
  positions.forEach((p,i) => p.toArray(centers, i*3))
  return { centers, framingRadius }
}
