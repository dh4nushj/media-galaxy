import { expect, it } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { FlightNavigation } from '../src/render/FlightNavigation'
import { populationSizes, rebalance } from '../src/render/population'
import { factoryVisuals, tunedDiameter } from '../src/render/visualConfig'

it('apportions ranked stars with smooth sizes, including empty bands and old configurations',()=>{
  const cores=Array.from({length:401},(_,i)=>15-i*.02)
  const order=cores.map((_,i)=>i).reverse()
  const v=factoryVisuals.movies
  expect(populationSizes(cores,order,'movies',v)).toEqual(cores.map(d=>tunedDiameter(d,'movies',v)))
  for(const [smallPercent,mediumPercent] of [[15,65],[0,100],[100,0],[0,0]]) {
    const mix={smallPercent,mediumPercent,largePercent:100-smallPercent-mediumPercent}
    const sizes=populationSizes(cores,order,'movies',{...v,...mix})
    expect(order.map(i=>sizes[i])).toEqual([...sizes].sort((a,b)=>a-b))
    expect(new Set(sizes).size).toBe(401)
    expect(sizes.filter(d=>d<v.small).length).toBe(Math.round(401*smallPercent/100))
    expect(sizes.filter(d=>d<v.medium).length).toBe(Math.round(401*(smallPercent+mediumPercent)/100))
    expect(Object.values(rebalance(mix,'mediumPercent',85,'smallPercent')).reduce((a,b)=>a+b)).toBe(100)
  }
})

it('crosses the orbit pivot, fits an off-center portrait galaxy and supports long-distance travel',()=>{
  const camera=new PerspectiveCamera(44,.46,.08,1800), controls=new OrbitControls(camera,null)
  const nav=new FlightNavigation(camera,controls)
  const points=[new Vector3(100,-120,0),new Vector3(450,70,30)]
  nav.measure(points,[22,7])
  camera.position.set(0,0,30)
  for(let i=0;i<25;i++){nav.zoom(.6);nav.advance(.016,true)}
  expect(camera.position.z).toBeLessThan(0)
  expect(controls.target.z).toBeLessThan(camera.position.z)
  expect(controls.maxDistance).toBeGreaterThan(5*nav.fitDistance)
  const initial=camera.position.clone()
  nav.press('ArrowUp',true)
  for(let i=0;i<120;i++) nav.advance(1/60,true)
  nav.release('ArrowUp')
  expect(initial.distanceTo(camera.position)).toBeGreaterThan(2*nav.bounds.radius)
  expect(nav.moving).toBe(false)
  controls.target.copy(nav.bounds.center)
  camera.position.copy(controls.target).z+=nav.fitDistance
  controls.update();camera.updateMatrixWorld();nav.updateClipping()
  for (const p of points) expect(p.clone().project(camera).toArray().every(n=>Math.abs(n)<1)).toBe(true)
})
