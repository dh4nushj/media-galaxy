import { MathUtils } from 'three'
import type { AtlasNode, Medium } from '../graph/schema'
import { coreDiameter, mediaDiameter, stellarDiameter } from './projection'
import { bands, tunedDiameter, type Band, type Population, type VisualConfig } from './visualConfig'

export function intrinsicOptics(node: AtlasNode, cinema: boolean, luminous: boolean) {
  let size = node.diameter ?? stellarDiameter(node.id, node.popularity, luminous)
  if (cinema) {
    size *= 1.30 + .62*MathUtils.smoothstep(size,1.48,6) + 2.8*MathUtils.smoothstep(size,7.3,9.18)
  }
  return mediaDiameter(size, cinema, luminous)
}

export function existingPopulation(nodes: readonly AtlasNode[], medium: Medium, config: VisualConfig): Population {
  let small = 0, mediumOrSmaller = 0
  for (const node of nodes) {
    const cinema = medium === 'movies'
    const base = coreDiameter(intrinsicOptics(node,cinema,true),cinema,true)
    const size = tunedDiameter(base,medium,config)
    if (size <= config.small*config.core) small++
    if (size <= config.medium*config.core) mediumOrSmaller++
  }
  const total = nodes.length || 1
  const smallPercent = Math.round(100*small/total)
  const largePercent = 100-Math.round(100*mediumOrSmaller/total)
  return { smallPercent, mediumPercent: 100-smallPercent-largePercent, largePercent }
}

export function rebalance(mix: Population, key: Band, value: number, last?: Band): Population {
  const others = bands.filter(k => k !== key)
  const fixed = last && last !== key ? last : others[1]
  const remaining = others.find(k => k !== fixed)!
  const keep = Math.min(mix[fixed],100-value)
  return { ...mix, [key]:value, [fixed]:keep, [remaining]:100-value-keep }
}

export function populationSizes(cores: readonly number[], ascending: readonly number[], medium: Medium, config: VisualConfig) {
  if (config.smallPercent === undefined || config.mediumPercent === undefined)
    return cores.map(d => tunedDiameter(d,medium,config))
  const n = ascending.length
  const smallEnd = Math.round(n*config.smallPercent/100)
  const middleEnd = Math.round(n*(config.smallPercent+config.mediumPercent)/100)
  const result = new Array<number>(n)
  for (const [start,end,lo,hi] of [
    [0,smallEnd,config.minimum,config.small], [smallEnd,middleEnd,config.small,config.medium],
    [middleEnd,n,config.medium,config.large],
  ]) {
    for (let rank=start; rank<end; rank++) {
      const t = (rank-start+.5)/(end-start)
      result[ascending[rank]] = (lo+(hi-lo)*t**config.curve)*config.core
    }
  }
  return result
}
