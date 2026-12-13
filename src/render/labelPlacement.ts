export type Box = { x: number; y: number; r: number; b: number }

// Use a stable side while orbiting. Only priority labels may search farther
// from the core and yield clearance around unrelated stars.
export function placeLabel(
  sx: number, sy: number, radius: number, width: number, height: number,
  w: number, h: number, previous: number, boxes: Box[], far: boolean,
  blocked: (box: Box) => boolean,
) {
  const offset = 7 + Math.max(6, radius)
  const diagonal = 7 + radius * Math.SQRT1_2
  const places = [
    [sx + offset, sy - height / 2], [sx - offset - width, sy - height / 2],
    [sx - width / 2, sy - offset - height], [sx - width / 2, sy + offset],
    [sx + diagonal, sy - diagonal - height], [sx - diagonal - width, sy - diagonal - height],
    [sx + diagonal, sy + diagonal], [sx - diagonal - width, sy + diagonal],
  ]
  function tryBox(x: number, y: number, side: number) {
    const r = x + width, b = y + height
    if (x < 6 || y < 6 || r > w - 6 || b > h - 6 ||
      boxes.some(a => x < a.r + 6 && r > a.x - 6 && y < a.b + 4 && b > a.y - 4)) return
    const box = {x,y,r,b}
    if (!blocked(box)) return {box,side}
  }
  for (let i = -1; i < places.length; i++) {
    const side = i < 0 ? previous : i
    const spot = tryBox(places[side][0], places[side][1], side)
    if (spot) return spot
  }
  if (!far) return
  // Bounded nearest-free search. Clamp the origin so a star behind a sheet
  // can still have a title in the exposed part of the viewport.
  const clamp = (v: number, max: number) => Math.max(6,Math.min(max - 6,v))
  const cx = clamp(sx-width/2,w-width), cy = clamp(sy-height/2,h-height)
  const dx = Math.max(20,(w-width)/48), dy = Math.max(12,(h-height)/64)
  const columns = Math.ceil((w-width)/dx), rows = Math.ceil((h-height)/dy)
  for (let ring = 0; ring <= Math.max(columns,rows); ring++) {
    for (let t = -ring; t <= ring; t++) {
      const x = cx+t*dx, y = cy+t*dy
      const spot = tryBox(x,cy-ring*dy,previous) ?? tryBox(x,cy+ring*dy,previous)
        ?? tryBox(cx-ring*dx,y,previous) ?? tryBox(cx+ring*dx,y,previous)
      if (spot) return spot
    }
  }
}
