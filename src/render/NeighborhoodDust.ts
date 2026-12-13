import * as THREE from 'three'
import type { Graph } from '../graph/schema'
import shell from './neighborhood-shell.png'

function populatedGroups(graph: Graph, positions: readonly THREE.Vector3[]) {
    const groups = graph.groups.map(group => ({ color: group.color, points: [] as THREE.Vector3[] }))
    graph.nodes.forEach((node, i) => groups[node.group].points.push(positions[i]))
    return groups.filter(g => g.points.length >= 4)
      .sort((a, b) => b.points.length - a.points.length).slice(0, 5)
}

// Original procedural Direction B shell. R is scattered light, G the dust lane.
// Two curved layers share each neighborhood's tint, with different depth and tilt.
export class NeighborhoodDust extends THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  constructor(graph: Graph, positions: readonly THREE.Vector3[], refresh: () => void, manager?: THREE.LoadingManager) {
    const neighborhoods = populatedGroups(graph, positions)
    const geometry = new THREE.PlaneGeometry(1, 1, 10, 8)
    const vertices = geometry.attributes.position
    for (let i = 0; i < vertices.count; i++) {
      const x = vertices.getX(i), y = vertices.getY(i)
      vertices.setZ(i, .52 * Math.sin(4*x + 2*y) + .35 * Math.cos(5*y - x))
    }
    geometry.computeVertexNormals()
    const map = neighborhoods.length ? new THREE.TextureLoader(manager).load(shell, refresh) : null
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      uniforms: { shell: { value: map }, density: { value: .30 } },
      vertexShader: `
        varying vec2 coord;
        varying vec3 tint;
        varying float visibility;
        void main() {
          coord = uv;
          tint = instanceColor;
          mat4 transform = modelViewMatrix * instanceMatrix;
          vec4 view = transform * vec4(position, 1.);
          vec3 facing = normalize(transpose(inverse(mat3(transform))) * normal);
          float incidence = abs(dot(facing, normalize(-view.xyz)));
          float weight = gl_InstanceID % 2 == 0 ? .78 : .33;
          visibility = weight * smoothstep(.02,.34,incidence) * smoothstep(12.,64.,-view.z);
          gl_Position = projectionMatrix * view;
        }`,
      fragmentShader: `
        uniform sampler2D shell;
        uniform float density;
        varying vec2 coord;
        varying vec3 tint;
        varying float visibility;
        void main() {
          vec2 field = texture2D(shell, coord).rg;
          vec3 scatter = mix(tint, vec3(.83), .23 + .24*field.r);
          vec3 color = mix(scatter, vec3(.025,.023,.028), field.g);
          float depth = min(.65, .56*field.r + .15*field.g);
          gl_FragColor = vec4(color, density * visibility * depth);
        }`,
    })
    super(geometry, material, neighborhoods.length * 2)
    this.renderOrder = -7
    this.place(neighborhoods)
  }

  reposition(graph: Graph, positions: readonly THREE.Vector3[]) {
    this.place(populatedGroups(graph, positions))
  }

  private place(neighborhoods: ReturnType<typeof populatedGroups>) {
    const back = new THREE.Vector3().setFromSphericalCoords(1, 67*Math.PI/180, -112*Math.PI/180)
    const anchors: THREE.Vector3[] = []
    neighborhoods.forEach(({color, points}, i) => {
      const centroid = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(points.length)
      points.sort((a, b) => a.distanceToSquared(centroid) - b.distanceToSquared(centroid))
      const radius = Math.max(8, points[Math.floor(.55*points.length)].distanceTo(centroid))
      // Choose an inhabited part of the group, leaving room around earlier banks.
      const anchor = points.find(p => anchors.every(a => a.distanceToSquared(p) > radius*radius)) ?? points[0]
      anchors.push(anchor)
      const tint = new THREE.Color(color).lerp(new THREE.Color(i%2 ? 0x899fb5 : 0xb8a083), .62).convertLinearToSRGB()
      const bank = new THREE.Object3D()
      bank.position.copy(anchor).addScaledVector(back, -.64*radius)
      bank.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1), back)
      bank.rotateZ(.22 + 2.4*i)
      bank.rotateY(.25*Math.sin(i*1.7))
      bank.scale.set(3.25*radius, 2.1*radius, .47*radius)
      bank.updateMatrix()
      this.setMatrixAt(2*i, bank.matrix)
      this.setColorAt(2*i, tint)
      bank.translateX(.20*radius)
      bank.translateZ(.32*radius)
      bank.rotateX(1.14)
      bank.rotateZ(.39)
      bank.scale.multiplyScalar(.78)
      bank.updateMatrix()
      this.setMatrixAt(2*i+1, bank.matrix)
      this.setColorAt(2*i+1, tint)
    })
    this.instanceMatrix.needsUpdate = true
    if (this.instanceColor) this.instanceColor.needsUpdate = true
    this.computeBoundingSphere()
    this.visible = this.count > 0
  }

  release() {
    this.removeFromParent()
    this.dispose()
    this.material.uniforms.shell.value?.dispose()
    this.material.dispose()
    this.geometry.dispose()
  }
}
