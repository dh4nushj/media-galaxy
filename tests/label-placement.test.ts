import { expect, it } from 'vitest'
import { placeLabel, type Box } from '../src/render/labelPlacement'

it('keeps a stable preferred side until a control or another name blocks it', () => {
  const left = (boxes: Box[]) => placeLabel(270,130,5,76,20,400,300,1,boxes,false,()=>false)
  const first = left([])!
  expect(first.side).toBe(1)
  expect(left([first.box])!.side).toBe(0)
})

it('finds room for a dense group above a mobile sheet and never overlaps another title', () => {
  const boxes: Box[] = [{x:0,y:0,r:390,b:65},{x:0,y:510,r:390,b:844}]
  for (let i=0; i<13; i++) {
    const spot = placeLabel(195,300,8,126,25,390,844,0,boxes,true,
      a => a.x < 206 && a.r > 184 && a.y < 311 && a.b > 289)!
    expect(spot).toBeDefined()
    const {x,y,r,b} = spot.box
    expect(boxes.some(a => x < a.r && r > a.x && y < a.b && b > a.y)).toBe(false)
    boxes.push(spot.box)
  }
  expect(placeLabel(100,140,8,126,25,390,844,0,[{x:0,y:0,r:390,b:844}],true,()=>false)).toBeUndefined()
})
