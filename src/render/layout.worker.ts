import { displayLayout } from './separation'

type Request = Parameters<typeof displayLayout>
self.onmessage = ({data}: MessageEvent<Request>) => {
  const { positions, framingRadius } = displayLayout(...data)
  const centers = new Float32Array(positions.length*3)
  positions.forEach((p,i) => p.toArray(centers,3*i))
  self.postMessage({centers, framingRadius}, {transfer:[centers.buffer]})
}
