import { Landmarks } from './Landmarks'
import { originalSky, type Destination, type Universe } from './landmarkConfig'
import { GalaxyDissolve } from './GalaxyDissolve'
import { preparedLayouts } from './openingLayout'
import { OpticalGlass, type Lens, type Optics } from './OpticalGlass'
import { placeLabel, type Box } from './labelPlacement'
import { bands, factoryVisuals, type VisualConfig } from './visualConfig'
import { intrinsicOptics, populationSizes } from './population'
import { FlightNavigation } from './FlightNavigation'
import { NeighborhoodDust } from './NeighborhoodDust'
import { Environment, skyPatterns, type Quality } from './Environment'
import { BlackHole } from './BlackHole'
import { Connections } from './Connections'
import { displayLayout, musicCoreScale } from './separation'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { displayImportance, type Graph } from '../graph/schema'
import { musicOptics, orbitLimits, coreResponse, coreDiameter, resolvedDiameter, viewportCoreLift, stellarSize, wheelFactor } from './projection'
import { bodyVertex, bodyFragment, haloVertex, musicVertex, musicFragment, haloFragment } from './shaders'

const homeAzimuth = THREE.MathUtils.degToRad(-112)
const homePolar = THREE.MathUtils.degToRad(67)

type ProjectedCore = { i: number; x: number; y: number; r: number }
type Label = { el: HTMLElement; index: number; width: number; height: number; placement: number; leader: HTMLElement; compactHeight: number; compactWidth: number }
// React replaces the scene on a medium change. Give its immediate successor
// one chance to adopt the context and the small GPU lens textures.
let spare: {renderer: THREE.WebGLRenderer; glass?: OpticalGlass; parked:boolean; landmarks?:Landmarks; release: () => void} | undefined

export class AtlasScene {
  private readonly response: typeof coreResponse.music
  private readonly luminous: boolean
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(
    44,
    1,
    orbitLimits.near,
    orbitLimits.far,
  )
  private renderer: THREE.WebGLRenderer
  private controls: OrbitControls
  private observer: ResizeObserver
  private positions: THREE.Vector3[]
  private indices: Map<string, number>
  private stars: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>
  private lines = new Connections()
  private pulse = document.createElement('i')
  private pulseStarted = 0
  private landmark?: BlackHole
  private landmarks?: Landmarks
  private universe=originalSky
  private holeEnabled=true
  private holeOrientation?:THREE.Quaternion
  private neighborhoodDust?: NeighborhoodDust
  private assets = new THREE.LoadingManager()
  private ready = true
  private dissolve?: GalaxyDissolve
  private mix = 1
  private environment = new Environment(this.assets)
  private field!: THREE.Points
  private lastWideSky = 0
  private ambient: { position: THREE.Vector3; target: THREE.Vector3; orbit: THREE.Spherical; levels: THREE.BufferAttribute; elapsed: number; flightAge: number } | null = null
  private skyTimer = 0
  private deflection = { value: 1 }
  private skyLens = { value: new THREE.Vector4() }
  private sky = new THREE.Group()
  private flightOrigin = new THREE.Vector3()
  private inspectionAngle?: THREE.Spherical
  private flightOrbit = new THREE.Spherical()
  private flightStart = 0
  private duration = 0
  private previewRing = document.createElement('i')
  private previewIndex: number | undefined
  private surface = document.createElement('div')
  private labels = document.createElement('div')
  private labelItems: Label[] = []
  private overlays: Box[] = []
  private direct = new Set<number>()
  private glass?: OpticalGlass
  setOverlays(boxes: Box[], lenses: Lens[], settings?: Optics) {
    if (settings) {
      if (this.glass) this.glass.update(lenses,settings)
      else this.glass = new OpticalGlass(lenses,settings)
    } else {
      this.glass?.dispose()
      this.glass = undefined
    }
    this.overlays = boxes
    this.request()
  }
  moveLens(lens: Lens) {
    if (!this.ambient && !this.frame && this.glass?.redrawSegment(this.renderer,lens)) return
    this.request()
  }
  private labelPriority: number[] = []
  private hover: { x: number; y: number } | null = null
  private labelContextChanged = true
  private ranked: number[]
  private cores: ProjectedCore[]
  private visual: VisualConfig
  private openingAngle = homeAzimuth
  private layoutTimer = 0
  private layoutWorker?: Worker
  private shown: Parameters<AtlasScene['show']> = [null, []]
  private sizeOrder: number[]
  private originalCores: number[]
  private opticalSizes: number[]
  private sizes: number[]
  private motion = matchMedia('(prefers-reduced-motion: reduce)')
  private abort = new AbortController()
  private frame = 0
  private slowFrames = 0
  private lastViewChange = 0
  private fullResolution = 1
  private restoreResolution = 0
  private lastTime = 0
  private cloudRadius = 0
  private inspectionDistance = 108
  private home = 190
  private screenLift = 0
  private focalPixels = 1
  private selected = -1
  private projected = new THREE.Vector3()
  private target = new THREE.Vector3()
  private cameraOffset = new THREE.Vector3()
  private orbit = new THREE.Spherical()
  private distance = 190
  private fitting = false
  private returningHome = false
  private flying = false
  private blend = 1
  private navigation: FlightNavigation
  private down: { x: number; y: number; label?: string } | null = null
  constructor(
    private host: HTMLElement,
    private graph: Graph,
    onPick: (id: string | null, promote?: boolean) => void,
    onLoss: () => void,
    landmarkEnabled = true,
    onPortal?: () => void,
    quality: Quality = 'balanced',
    visual = factoryVisuals[graph.medium],
    private viewSeed = visual.seed,
    private fittedOpening = false,
    universe = originalSky,
  ) {
    this.visual = visual
    this.openingAngle = visual.randomView ? this.viewAngle(viewSeed) : homeAzimuth
    this.indices = new Map(graph.nodes.map((n, i) => [n.id, i]))
    this.ranked = graph.nodes
      .map((_, i) => i)
      .sort(
        (a, b) =>
          displayImportance(graph.nodes[b]) - displayImportance(graph.nodes[a]),
      )
    const cinema = graph.medium === 'movies' && graph.provenance?.mode === 'curated'
    const luminous = graph.medium === 'music' || cinema
    this.luminous = luminous
    this.response = graph.provenance?.mode === 'curated' ? coreResponse[cinema ? 'cinema' : 'music'] : coreResponse.standard
    // Published recordings carry the original intrinsic diameter across ID anonymization.
    this.opticalSizes = graph.nodes.map(n => intrinsicOptics(n,cinema,luminous))
    this.originalCores = this.opticalSizes.map(size => coreDiameter(size, cinema, luminous))
    this.sizeOrder = graph.nodes.map((_,i)=>i).sort((a,b)=>this.originalCores[a]-this.originalCores[b] || a-b)
    this.sizes = graph.provenance?.mode === 'curated'
      ? populationSizes(this.originalCores,this.sizeOrder,graph.medium,visual) : this.originalCores
    if (graph.provenance?.mode === 'curated') {
      const prepared = preparedLayouts.get(graph)
      if (prepared) {
        this.positions = graph.nodes.map((_,i) => new THREE.Vector3().fromArray(prepared.centers,3*i))
        this.cloudRadius = prepared.framingRadius
      } else {
        const layout = displayLayout(graph.nodes, this.sizes, this.opticalSizes, cinema, visual)
        this.positions = layout.positions
        this.cloudRadius = layout.framingRadius
      }
    } else {
      this.positions = graph.nodes.map(n => new THREE.Vector3(...n.position))
    }
    this.cores = this.ranked.map(i => ({ i, x: 0, y: 0, r: 0 }))
    this.renderer = spare?.renderer ?? new THREE.WebGLRenderer({
      alpha: false,
      preserveDrawingBuffer: true, // Keep the settled scene outside idle disk redraws.
      antialias: false,
      powerPreference: 'high-performance',
    })
    this.assets.onStart = () => { this.ready = false }
    this.assets.onLoad = () => { this.ready = true; this.request() }
    if (spare?.parked) {
      this.host.setAttribute('data-handoff','')
      spare.glass?.restoreSky(this.renderer)
      this.dissolve = new GalaxyDissolve(this.renderer)
      this.mix = 0
    }
    this.landmarks=spare?.landmarks
    this.glass = spare?.glass
    this.glass?.update([],this.glass.settings, true)
    spare = undefined
    this.renderer.setClearColor(0x030408)
    const canvas = this.renderer.domElement
    canvas.tabIndex = 0
    canvas.setAttribute('aria-keyshortcuts','ArrowUp ArrowDown ArrowLeft ArrowRight PageUp PageDown')
    canvas.setAttribute('aria-label', 'Interactive three-dimensional galaxy')
    this.surface.style.cssText = 'position:absolute;inset:0'
    this.surface.append(canvas,this.labels)
    this.host.append(this.surface)
    this.pulse.className = 'selection-pulse'
    this.pulse.hidden = true
    this.labels.append(this.pulse)
    this.previewRing.className = 'preview-ring'
    this.labels.className = 'node-labels'
    this.labels.addEventListener('click', e => {
      const id = e.target instanceof Element && e.target.closest<HTMLElement>('.star-label')?.dataset.node
      if (id && e.detail === 0) onPick(id)
    })
    this.controls = new OrbitControls(this.camera, this.surface)
    this.controls.enableDamping = !this.motion.matches
    this.controls.dampingFactor = 0.12
    this.controls.minDistance = orbitLimits.min
    this.controls.enableZoom = false
    this.navigation = new FlightNavigation(this.camera,this.controls)
    this.navigation.measure(this.positions,this.sizes)
    this.controls.addEventListener('change', this.viewChanged)
    this.controls.addEventListener('start', this.interrupt)
    const options = { signal: this.abort.signal }
    // OrbitControls handles rotation and panning. All dolly inputs share the same through-flight.
    const fingers = new Map<number, THREE.Vector2>()
    const pinchDistance = () => {
      const [a,b] = fingers.values()
      return fingers.size === 2 ? a.distanceTo(b) : 0
    }
    this.surface.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') fingers.set(e.pointerId,new THREE.Vector2(e.clientX,e.clientY))
      else if (e.button===1) { this.interrupt(); this.surface.setPointerCapture(e.pointerId); e.preventDefault() }
    },options)
    this.surface.addEventListener('pointermove', e => {
      if (this.ambient) return
      const finger = fingers.get(e.pointerId)
      if (finger) {
        const before = pinchDistance()
        finger.set(e.clientX,e.clientY)
        const after = pinchDistance()
        if (before>2 && after>2) this.zoom(THREE.MathUtils.clamp(before/after,.65,1.55))
      } else if (e.buttons===4 && e.movementY) this.zoom(wheelFactor(e.movementY*3,0,canvas.clientHeight,false))
    },options)
    for (const type of ['pointerup','pointercancel','lostpointercapture'] as const)
      this.surface.addEventListener(type,e=>fingers.delete(e.pointerId),options)
    const stopInput = () => { this.navigation.stop(); fingers.clear() }
    window.addEventListener('blur',stopInput,options)
    canvas.addEventListener('blur',()=>this.navigation.stop(),options)

    this.surface.addEventListener(
      'wheel',
      (e) => {
        if (e.buttons || !e.deltaY) return
        e.preventDefault()
        e.stopImmediatePropagation()
        this.zoom(
          wheelFactor(e.deltaY, e.deltaMode, canvas.clientHeight, e.ctrlKey),
        )
      },
      { ...options, passive: false, capture: true },
    )
    this.surface.addEventListener(
      'pointercancel',
      () => {
        this.down = null
      },
      options,
    )
    this.motion.addEventListener(
      'change',
      () => {
        this.controls.enableDamping = !this.motion.matches
        this.request()
      },
      options,
    )
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0],
        3,
      ),
    )
    g.setIndex([0, 1, 2, 0, 2, 3])
    const attr = (values: number[], size: number) =>
      new THREE.InstancedBufferAttribute(new Float32Array(values), size)
    g.setAttribute(
      'center',
      attr(
        this.positions.flatMap(p => p.toArray()),
        3,
      ),
    )
    g.setAttribute('diameter', attr(this.sizes, 1))
    if (luminous) g.setAttribute('opticalDiameter', attr(this.opticalSizes, 1))
    g.setAttribute('tint',attr(this.starColors(visual),3))
    for (const key of ['previous', 'emphasis'])
      g.setAttribute(
        key,
        attr(
          graph.nodes.map(() => 1),
          1,
        ),
      )
    g.instanceCount = graph.nodes.length
    const uniforms = { viewport: { value: new THREE.Vector2() }, blend: { value: 1 },
      haloWidth: {value:visual.haloRadius}, haloPower: {value:visual.haloIntensity}, falloff: {value:visual.falloff},
      nearGain: { value: this.response.nearGain }, coreLift: { value: this.response.lift }, optics: { value: 0 }, spikeRange: { value: new THREE.Vector2(...(cinema ? [19,39] : [6.9,9.1])) } }
    const halos = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: luminous ? musicVertex : haloVertex,
      fragmentShader: luminous ? musicFragment : haloFragment,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcColorFactor,
    }))
    halos.frustumCulled = false
    this.stars = halos
    if (!luminous) {
      const surfaces = new THREE.Mesh(g, new THREE.ShaderMaterial({
        vertexShader: bodyVertex,
        fragmentShader: bodyFragment,
        uniforms,
        // Draw opaque surfaces first, with a blended subpixel silhouette.
        blending: THREE.CustomBlending,
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      }))
      surfaces.frustumCulled = false
      this.scene.add(surfaces)
    }
    this.scene.add(halos, this.lines)
    this.scene.add(this.sky)
    this.addDistantStars()
    this.sky.add(this.environment)
    this.setQuality(quality)
    this.holeEnabled=landmarkEnabled
    this.setUniverse(universe)
    const stopEntrance = () => {
      if (this.host.hasAttribute('data-entering')) this.interrupt()
    }
    for (const event of ['pointerdown', 'keydown', 'wheel'])
      window.addEventListener(event, stopEntrance, { ...options, capture: true, passive: true })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopInput()
        this.environment.pauseClock()
        clearTimeout(this.skyTimer)
        cancelAnimationFrame(this.frame)
        this.frame = 0
      } else this.request()
    }, options)
    this.surface.addEventListener(
      'pointerdown',
      (e) => {
        const label = e.target instanceof Element ? e.target.closest<HTMLElement>('.star-label')?.dataset.node : undefined
        this.down = e.isPrimary ? { x: e.clientX, y: e.clientY, label } : null
      },
      options,
    )
    this.surface.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'mouse') {
          this.hover = e.buttons || e.target !== canvas ? null : { x: e.offsetX, y: e.offsetY }
          this.request()
        }
        if (
          this.down &&
          Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 5
        )
          this.down = null
      },
      options,
    )
    this.surface.addEventListener('pointerleave', () => {
      if (this.hover) { this.hover = null; this.request() }
    }, options)
    let lastPick = -1, previousPick = -1
    this.surface.addEventListener('dblclick', () => {
      if (lastPick >= 0 && previousPick === lastPick) onPick(graph.nodes[lastPick].id, true)
    }, options)
    this.surface.addEventListener(
      'pointerup',
      (e) => {
        const down = this.down
        this.down = null
        if (
          !down ||
          e.button !== 0 ||
          Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5
        )
          return
        if (down.label) {
          previousPick = lastPick
          lastPick = this.indices.get(down.label)!
          onPick(down.label)
          return
        }
        const box = canvas.getBoundingClientRect()
        const ndc = new THREE.Vector2(
          2 * (e.clientX - box.left) / box.width - 1,
          1 - 2 * (e.clientY - box.top) / box.height,
        )
        const picker = new THREE.Raycaster()
        picker.setFromCamera(ndc, this.camera)
        const sphere = new THREE.Sphere(), hit = new THREE.Vector3()
        let nearestHit = Infinity, nearestMiss = Infinity, index = -1
        let bestOffset = Infinity
        const tolerance = e.pointerType === 'touch' ? 16 : 11
        this.positions.forEach((v, i) => {
          const depth = this.viewDepth(i)
          if (depth <= this.camera.near || depth >= this.camera.far) return
          const radius = this.worldRadius(i, depth)
          const p = this.projected.copy(v).project(this.camera)
          const miss = Math.hypot((p.x - ndc.x) * box.width / 2, (p.y - ndc.y) * box.height / 2)
          const offset = luminous ? miss / (radius * this.focalPixels / depth) : 0
          sphere.set(v, radius)
          if (luminous ? offset <= 1 : picker.ray.intersectSphere(sphere, hit)) {
            const distance = luminous ? depth : hit.distanceToSquared(this.camera.position)
            if (offset < bestOffset - .005 || (Math.abs(offset - bestOffset) <= .005 && distance < nearestHit)) {
              bestOffset = offset
              nearestHit = distance
              index = i
            }
          } else if (nearestHit === Infinity && miss < tolerance && miss < nearestMiss) {
            nearestMiss = miss
            index = i
          }
        })
        previousPick = lastPick
        lastPick = index
        if (onPortal && nearestHit === Infinity && this.landmark?.visible && this.skyLens.value.w > 0) {
          const center = this.landmark.getWorldPosition(this.projected)
          // The apparent shadow and inner disk are the portal. Foreground stars win.
          const radius = 1.6 * this.landmark.scale.x
          if (picker.ray.distanceSqToPoint(center) <= radius * radius) {
            lastPick = -1
            onPortal()
            return
          }
        }
        this.hover = null
        onPick(index >= 0 ? graph.nodes[index].id : null)
      },
      options,
    )
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault()
        onLoss()
      },
      options,
    )
    this.observer = new ResizeObserver(this.resize)
    this.observer.observe(host)
    void document.fonts.ready.then(() => {
      if (!this.abort.signal.aborted) this.resize()
    })
    this.resize()
    if (this.fittedOpening) this.controls.target.copy(this.navigation.bounds.center)
    this.camera.position.setFromSphericalCoords(
      this.home,
      homePolar,
      this.openingAngle,
    ).add(this.controls.target)
    this.controls.update()
    this.show(null, [])
    // Prepare the connection shader before a user selects the first star.
    this.renderer.compile(this.lines, this.camera, this.scene)
  }
  private viewAngle(seed: number) {
    return homeAzimuth + (Math.imul(seed ^ 0x67b5d, 2654435761) >>> 0) / 4294967296 * Math.PI * 2
  }

  private starColors(visual: VisualConfig) {
    return this.graph.nodes.flatMap((node,i) => {
      const color = new THREE.Color(visual.palette?.[node.group] ?? this.graph.groups[node.group].color)
      color.offsetHSL((((i * 17) % 13) - 6) * 0.002, 0, 0)
      return color.toArray()
    })
  }

  setVisuals(next: VisualConfig) {
    const old = this.visual
    this.visual = next
    if (old.palette !== next.palette) {
      const tint = this.stars.geometry.getAttribute('tint')
      tint.array.set(this.starColors(next))
      tint.needsUpdate = true
    }
    const u = this.stars.material.uniforms
    u.haloWidth.value = next.haloRadius
    u.haloPower.value = next.haloIntensity
    u.falloff.value = next.falloff
    this.setQuality(this.environment.quality)
    if (old.framing !== next.framing || old.distantLift !== next.distantLift || old.blackHole !== next.blackHole) this.resize()
    if (old.randomView !== next.randomView) {
      const angle = next.randomView ? this.viewAngle(this.viewSeed) : homeAzimuth
      const offset = this.camera.position.clone().sub(this.controls.target)
      offset.applyAxisAngle(new THREE.Vector3(0,1,0), angle-this.openingAngle)
      this.camera.position.copy(this.controls.target).add(offset)
      this.openingAngle = angle
      this.controls.update()
    }
    if (this.graph.provenance?.mode !== 'curated') return
    const sizeKeys = ['minimum','small','medium','large','curve','core',...bands] as const
    const resized = sizeKeys.some(k => old[k] !== next[k])
    if (resized) {
      this.sizes = populationSizes(this.originalCores,this.sizeOrder,this.graph.medium,next)
      const attribute = this.stars.geometry.getAttribute('diameter')
      attribute.array.set(this.sizes)
      attribute.needsUpdate = true
    }
    const layoutKeys = ['spacing','separation','density','depth','seed','strength','distantLift'] as const
    if (resized || layoutKeys.some(k => old[k] !== next[k])) {
      clearTimeout(this.layoutTimer)
      this.layoutWorker?.terminate()
      this.layoutWorker = undefined
      this.layoutTimer = window.setTimeout(() => this.relayout(),180)
    }
    this.request()
  }

  private relayout() {
    const args: Parameters<typeof displayLayout> = [
      this.graph.nodes.map(({position,group}, i) => ({id:String(i),position,group})),
      this.sizes,this.opticalSizes,this.graph.medium === 'movies',this.visual,
    ]
    const apply = (positions: THREE.Vector3[]) => {
      const attr = this.stars.geometry.getAttribute('center')
      const anchor = this.positions[this.selected]
      const followsSelection = anchor && !this.fitting && (this.controls.target.distanceToSquared(anchor)<.001 ||
        this.flying && this.target.distanceToSquared(anchor)<.001)
      const shift = followsSelection ? positions[this.selected].clone().sub(anchor) : null
      this.positions = positions
      this.navigation.measure(positions,this.sizes)
      positions.forEach((p,i) => attr.setXYZ(i,p.x,p.y,p.z))
      attr.needsUpdate = true
      if (shift) {
        this.camera.position.add(shift)
        this.controls.target.add(shift)
        this.target.add(shift)
        this.flightOrigin.add(shift)
        this.controls.update()
      }
      if (this.fitting) this.fitGalaxy()
      this.neighborhoodDust?.reposition(this.graph,positions)
      this.show(...this.shown)
    }
    const fallback = () => apply(displayLayout(...args).positions)
    try {
      const worker = new Worker(new URL('./layout.worker.ts',import.meta.url), {type:'module'})
      this.layoutWorker = worker
      worker.onmessage = ({data}: MessageEvent<{centers: Float32Array}>) => {
        if (this.layoutWorker !== worker) return
        worker.terminate()
        this.layoutWorker = undefined
        apply(this.positions.map((_,i) => new THREE.Vector3().fromArray(data.centers,3*i)))
      }
      worker.onerror = () => {
        if (this.layoutWorker !== worker) return
        worker.terminate()
        this.layoutWorker = undefined
        fallback()
      }
      worker.postMessage(args)
    } catch { fallback() }
  }

  private addDistantStars() {
    let seed = 461
    const next = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    // The first vertices are the constellation endpoints. Both sets of stars
    // share one sky draw, including the existing weak lens displacement.
    const xyz = [...skyPatterns.dots], phases = [...skyPatterns.phases]
    const rgb = phases.flatMap(() => [.52, .63, .81])
    for (let i = 0; i < 4800; i++) {
      const a = next() * Math.PI * 2,
        z = next() * 2 - 1,
        r = (i % 4 === 0 ? 520 : 1130) + next() * 260,
        s = Math.sqrt(1 - z * z)
      phases.push(-1)
      xyz.push(r * s * Math.cos(a), r * z, r * s * Math.sin(a))
      const luminance = 0.08 + 0.44 * next() ** 3
      rgb.push(luminance * 0.86, luminance * 0.9, luminance)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3))
    geo.setAttribute('cycle', new THREE.Float32BufferAttribute(phases, 1))
    const field = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 1,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: .42,
      depthWrite: false,
    }))
    // Weak thin-lens deflection only for environmental points behind the lens.
    field.material.onBeforeCompile = shader => {
      shader.uniforms.seconds = this.environment.seconds
      shader.uniforms.twinkle = this.environment.twinkle
      shader.uniforms.deflection = this.deflection
      shader.uniforms.skyLens = this.skyLens
      shader.vertexShader = 'attribute float cycle;uniform vec4 skyLens;uniform float seconds,twinkle,deflection;varying float pattern;\n' + shader.vertexShader.replace(
        '#include <color_vertex>', `#include <color_vertex>
        float phase=fract(dot(position,vec3(.0351,.0179,.0053)));
        pattern=cycle;
        if(cycle>=0.) vColor.rgb *= .62+.32*sin(cycle+seconds*(.095+.012*cycle));
        else vColor.rgb *= 1.+twinkle*(.09+.17*phase)*sin(phase*6.283+seconds*(.38+.65*fract(position.x*.013)));`
      ).replace(
        '#include <project_vertex>', `#include <project_vertex>
        if (skyLens.w > 0. && skyLens.z < 0. && mvPosition.z < skyLens.z) {
          vec2 d = (mvPosition.xy * (skyLens.z/mvPosition.z) - skyLens.xy) / skyLens.w;
          float b = max(.001,length(d));
          float shift = deflection*.5*(sqrt(b*b + 3.)-b)*(1.-smoothstep(2.,5.,b));
          gl_Position.xy += vec2(projectionMatrix[0][0],projectionMatrix[1][1])
            * (d/b) * (shift*skyLens.w / -skyLens.z) * gl_Position.w;
        }`)
      shader.vertexShader = shader.vertexShader.replace('gl_PointSize = size;', 'gl_PointSize = cycle>=0. ? size*2.6 : size;')
      shader.fragmentShader = 'varying float pattern;\n' + shader.fragmentShader.replace('#include <alphatest_fragment>',
        `if(pattern>=0.) diffuseColor.a *= 1.-smoothstep(.12,.51,length(gl_PointCoord-.5));
         #include <alphatest_fragment>`)
    }
    this.field = field
    field.renderOrder = -5
    this.sky.add(field)
  }
  setQuality(quality: Quality) {
    this.stars.material.uniforms.optics.value = (quality === 'cinematic' ? 1 : quality === 'balanced' ? .48 : 0) * this.visual.diffraction
    const endpoints = skyPatterns.phases.length
    const constrained = this.host.clientWidth < 700 || this.graph.nodes.length >= 2000
    const fieldCount = constrained ? 3200 : 4800
    this.field.geometry.setDrawRange(quality === 'minimal' ? endpoints : 0,
      quality === 'minimal' ? 1800 : endpoints + fieldCount)
    this.landmark?.setDetail(quality !== 'minimal' && this.universe.hole.detail)
    if (quality === 'minimal') {
      this.neighborhoodDust?.release()
      this.neighborhoodDust = undefined
    } else {
      if (!this.neighborhoodDust) {
        this.neighborhoodDust = new NeighborhoodDust(this.graph, this.positions, () => {
          if (this.neighborhoodDust) this.request()
        },this.assets)
        this.scene.add(this.neighborhoodDust)
      }
      this.neighborhoodDust.material.uniforms.density.value = (quality === 'cinematic' ? .55 : .30) * this.visual.gas
    }
    this.environment.setQuality(quality, this.host.clientWidth < 700, this.request)
    this.environment.setBandBrightness(this.visual.milkyWay)
    this.request()
  }
  setAmbient(enabled: boolean) {
    if (enabled === !!this.ambient) return
    this.navigation.stop()
    const levels = this.stars.geometry.getAttribute('emphasis') as THREE.InstancedBufferAttribute
    if (enabled) {
      this.ambient = {position: this.camera.position.clone(), target: this.controls.target.clone(),
        orbit: new THREE.Spherical().setFromVector3(this.cameraOffset.copy(this.camera.position).sub(this.controls.target)),
        levels: levels.clone(), elapsed: 0, flightAge: performance.now()-this.flightStart}
      // Use the existing overview optics during the tour. Keep the logical
      // selection weights available for updates and restoration.
      levels.array.fill(1)
      this.stars.material.uniforms.blend.value = 1
    } else if (this.ambient) {
      levels.array.set(this.ambient.levels.array)
      this.stars.material.uniforms.blend.value = this.blend
      this.camera.position.copy(this.ambient.position)
      this.controls.target.copy(this.ambient.target)
      this.camera.lookAt(this.controls.target)
      this.flightStart = performance.now()-this.ambient.flightAge
      this.ambient = null
    }
    levels.needsUpdate = true
    this.lines.visible = !enabled
    this.controls.enabled = !enabled
    this.labels.hidden = enabled
    this.request()
  }
  setUniverse(config:Universe) {
    this.universe=config
    const enabled=config.visible && (config.planets.visible || config.pulsar.visible || config.binary.visible || config.remnant.visible)
    if (enabled) {
      this.landmarks ??= new Landmarks(config)
      this.landmarks.refresh=this.request
      this.landmarks.configure(config)
      this.scene.add(this.landmarks)
    } else if(this.landmarks) {
      this.landmarks.removeFromParent()
      this.landmarks.dispose()
      this.landmarks=undefined
    }
    this.navigation.skyReach=enabled ? 19000 : 0
    this.setLandmark(this.holeEnabled)
  }
  inspect(id:Destination|'home'){
    if(id==='home') return this.focus([])
    this.interrupt()
    this.returningHome=false
    if(id==='hole'){
      if(!this.landmark?.visible) return
      // The existing parallax layer follows 90% of observer translation.
      // Solve eye = anchor + .9 eye + orbit for the requested framing.
      this.distance=this.landmark.scale.x*12/Math.min(1,this.camera.aspect)
      this.target.copy(this.camera.position).sub(this.controls.target).setLength(this.distance*9)
        .addScaledVector(this.landmark.position,10)
    } else {
      if(!this.landmarks) return
      this.target.copy(this.landmarks.groups[id].position)
      this.distance=this.landmarks.radius(id)*3.35/Math.min(1,this.camera.aspect)
    }
    this.controls.maxDistance=Math.max(this.controls.maxDistance,this.distance)
    this.startFlight(1500)
    if(id!=='hole'){
      // Approach above the orbital plane so both components stay legible.
      const direction=new THREE.Vector3(-.42,.33,-1)
      if(id==='planets'||id==='binary') direction.set(.24,.41,1)
      this.inspectionAngle=new THREE.Spherical().setFromVector3(direction)
    }
  }
  private frameHole(){
    const h=this.landmark, c=this.universe.hole
    if(!h) return
    this.holeOrientation ??= h.quaternion.clone()
    h.setAppearance(c)
    this.deflection.value=c.cinematic ? c.deflection : 1
    h.frame(this.camera.aspect,this.visual.blackHole*c.scale)
    const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(
      -THREE.MathUtils.degToRad(c.elevation),THREE.MathUtils.degToRad(c.azimuth),0,'YXZ'))
    h.position.multiplyScalar(c.distance).applyQuaternion(q)
    h.quaternion.copy(q).multiply(this.holeOrientation)
    h.rotateZ(THREE.MathUtils.degToRad(c.orientation))
  }
  setLandmark(enabled: boolean) {
    this.holeEnabled=enabled
    enabled=enabled && this.universe.visible && this.universe.hole.visible
    if (enabled && !this.landmark) {
      this.landmark = new BlackHole(this.request,this.assets)
      this.sky.add(this.landmark)
    }
    this.frameHole()
    this.landmark?.setDetail(this.environment.quality !== 'minimal' && this.universe.hole.detail)
    if (this.landmark) this.landmark.visible = enabled
    clearTimeout(this.skyTimer)
    this.request()
  }
  // Idle disk motion needs no label projection, picking, or camera update.
  private renderSky = (time: number, idle = false) => {
    if (!idle) this.paceMotion(time)
    clearTimeout(this.skyTimer)
    const visible = this.landmark?.visible && this.landmark.update(this.camera, this.motion.matches ? 0 : time*this.universe.hole.speed)
    if (visible && this.landmark) this.skyLens.value.copy(this.landmark.lens)
    else this.skyLens.value.w = 0
    const animated = !this.motion.matches && this.environment.quality !== 'minimal'
    // Refresh the quiet sky sparsely. Between these frames only the original
    // accretion rectangle needs repainting. Meteors briefly raise the cadence.
    const interval = this.environment.streaking ? 50 : this.host.clientWidth < 700 ? 550 : 380
    const cadence=this.landmarks?.update(this.camera,this.motion.matches?0:time,this.environment.quality==='minimal') ?? Infinity
    const wide = !idle || time-this.lastWideSky>=cadence || (animated && time - this.lastWideSky >= interval)
    if (wide) {
      this.lastWideSky = time
      this.environment.update(time, this.motion.matches, this.camera)
    }
    let affected: Set<Lens> | undefined
    const glass = this.ambient ? undefined : this.glass
    if (!wide && visible && this.landmark) {
      const { x, y, z, w } = this.landmark.bounds
      const width = this.host.clientWidth, height = this.host.clientHeight
      const left = Math.max(0, Math.floor(x * width) - 2)
      const bottom = Math.max(0, Math.floor(y * height) - 2)
      const right = Math.min(width, Math.ceil(z * width) + 2)
      const top = Math.min(height, Math.ceil(w * height) + 2)
      const dirty = {x:left,y:height-top,r:right,b:height-bottom}
      affected = glass?.expand(dirty)
      this.renderer.setScissor(dirty.x, height-dirty.b, dirty.r-dirty.x, dirty.b-dirty.y)
      this.renderer.setScissorTest(true)
    }
    this.lines.setViewport(this.renderer.domElement.width, this.renderer.domElement.height, this.renderer.getPixelRatio())
    this.renderer.render(this.scene, this.camera)
    if (idle) this.renderer.setScissorTest(false)
    if (this.dissolve) {
      this.dissolve.composite(this.renderer,this.camera,this.mix,this.ready)
      if (this.ready) this.request()
    }
    glass?.draw(this.renderer,affected)
    if ((visible || animated || cadence<Infinity) && !this.motion.matches && !document.hidden) {
      // Let active camera frames drive the shader. Once settled, budget one
      // local update per 1/30 second including its rendering time.
      const delay = visible ? (idle ? Math.max(4, 1000 / 30 - (performance.now() - time)) : 120) : interval
      this.skyTimer = window.setTimeout(() => {
        if (!this.frame && !document.hidden) this.renderSky(performance.now(), true)
      }, Math.min(delay,cadence))
    }
  }
  private openingDistance(height: number) {
    // Fit the actual silhouette from the opening direction, reserving room for the dock and header.
    const back = new THREE.Vector3().setFromSphericalCoords(1,homePolar,this.openingAngle)
    const right = new THREE.Vector3(back.z,0,-back.x).normalize()
    const up = new THREE.Vector3().crossVectors(back,right)
    const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2))
    const xScale = tanY * this.camera.aspect * .87
    const yScale = tanY * THREE.MathUtils.clamp(1-164/height,.45,.84)
    const offset = new THREE.Vector3()
    let distance = 1
    this.positions.forEach((point,i)=>{
      offset.subVectors(point,this.navigation.bounds.center)
      const r = this.sizes[i]/2
      distance = Math.max(distance,offset.dot(back)+r+Math.max(
        (Math.abs(offset.dot(right))+r)/xScale, (Math.abs(offset.dot(up))+r)/yScale))
    })
    return distance
  }

  private resize = () => {
    const w = Math.max(1, this.host.clientWidth),
      h = Math.max(1, this.host.clientHeight)
    const prior = this.home
    this.camera.aspect = w / h
    this.frameHole()
    this.home = Math.max(156, Math.min(252, 216 / this.camera.aspect))
    this.inspectionDistance = this.home * .57
    if (this.cloudRadius) {
      const halfAngle = THREE.MathUtils.degToRad(this.camera.fov / 2)
      // Frame the inhabited regions at a readable scale. The outer volume is available by zooming out.
      const field = Math.atan(Math.tan(halfAngle) * Math.min(1, Math.max(.62, this.camera.aspect)))
      this.home = Math.max(this.home, .95 * this.cloudRadius / Math.sin(field))
    }
    this.navigation.updateLimits()
    this.home = this.fittedOpening ? this.openingDistance(h) : this.home / this.visual.framing
    this.camera.updateProjectionMatrix()
    if (this.camera.position.lengthSq())
      this.camera.position
        .sub(this.controls.target)
        .multiplyScalar(this.home / prior)
        .add(this.controls.target)
    if (this.flying && this.returningHome) this.distance = this.home
    if (this.fitting) this.fitGalaxy()
    this.focalPixels = h * this.camera.projectionMatrix.elements[5] / 2
    this.fullResolution = Math.min(devicePixelRatio, w < 700 ? 1.5 : 2)
    const canvas = this.renderer.domElement
    if (this.renderer.getPixelRatio() !== this.fullResolution)
      this.renderer.setPixelRatio(this.fullResolution)
    if (canvas.style.width !== w+'px' || canvas.style.height !== h+'px')
      this.renderer.setSize(w, h)
    // A backing size change clears WebGL immediately, including on a
    // handoff from adaptive Cinema resolution. Refill before yielding.
    if (this.dissolve) this.dissolve.composite(this.renderer,this.camera,this.mix,false)
    this.measureLabels(this.labelItems)
    const u = this.stars.material.uniforms
    this.screenLift = viewportCoreLift(this.response.lift, w, h) * this.visual.distantLift
    u.coreLift.value = this.screenLift
    u.viewport.value.set(w, h)
    this.request()
  }
  enter() {
    if (this.motion.matches) return
    this.host.setAttribute('data-entering', '')
    this.target.copy(this.controls.target)
    this.camera.position.sub(this.target).multiplyScalar(this.fittedOpening ? 1.55 : 1.22).add(this.target)
    this.distance = this.home
    this.returningHome = true
    this.startFlight(1950)
  }
  private startFlight(duration: number) {
    this.inspectionAngle=undefined
    this.flightOrigin.copy(this.controls.target)
    this.flightOrbit.setFromVector3(this.cameraOffset.copy(this.camera.position).sub(this.controls.target))
    // Start from the current pose, including interrupted flights. A short
    // lead keeps the first frame moving even when its timestamp predates input.
    this.flightStart = performance.now() - (this.returningHome ? 0 : 16)
    this.duration = duration
    this.flying = true
    this.request()
  }
  private interrupt = () => {
    this.fitting = false
    this.host.removeAttribute('data-entering')
    this.flying = false
    this.navigation.stop()
  }
  private viewChanged = () => {
    this.cameraChanged = true
    this.request()
  }
  private cameraChanged = false
  private paceMotion(time: number) {
    // Sample once per rendered frame, independent of the mouse event rate.
    if (!this.cameraChanged || !this.cloudRadius || this.graph.nodes.length < 2000 || this.motion.matches) return
    this.cameraChanged = false
    const elapsed = time-this.lastViewChange
    this.lastViewChange = time
    this.slowFrames = elapsed > 25 && elapsed < 180 ? this.slowFrames+1 : 0
    const floor = .65
    if (this.slowFrames >= 2 && this.renderer.getPixelRatio() > floor)
      this.renderer.setPixelRatio(floor)
    if (this.renderer.getPixelRatio() < this.fullResolution) {
      clearTimeout(this.restoreResolution)
      this.restoreResolution = window.setTimeout(() => {
        this.renderer.setPixelRatio(this.fullResolution)
        this.slowFrames = 0
        this.request()
      }, 180)
    }
  }
  private request = () => {
    if (!this.abort.signal.aborted && !document.hidden && !this.frame) this.frame = requestAnimationFrame(this.draw)
  }
  private viewDepth(i: number) {
    return -this.projected.copy(this.positions[i]).applyMatrix4(this.camera.matrixWorldInverse).z
  }
  private worldRadius(i: number, depth: number) {
    const g = this.stars.geometry
    const level = THREE.MathUtils.lerp(g.getAttribute('previous').getX(i),
      g.getAttribute('emphasis').getX(i), this.blend)
    const optics = this.luminous ? musicOptics : stellarSize
    const scale = this.luminous ? musicCoreScale(this.opticalSizes[i], depth, this.response.nearGain) : 1
    const limit = THREE.MathUtils.lerp(optics.maxPixels, optics.selectedPixels,
      THREE.MathUtils.clamp(level - 1, 0, 1))
    const pixels = this.sizes[i] * scale * this.focalPixels / depth
    return Math.min(resolvedDiameter(pixels, this.screenLift), limit) * depth / (2 * this.focalPixels)
  }
  private pixelRadius(i: number) {
    const depth = this.viewDepth(i)
    if (depth <= this.camera.near || depth >= this.camera.far) return 0
    // Off-axis spheres have elliptical silhouettes in a perspective projection.
    const stretch = this.luminous ? 1 : this.projected.length() / depth
    return this.worldRadius(i, depth) * this.focalPixels / depth * stretch
  }
  private draw = (time: number) => {
    this.frame = 0
    // An idle pause is not time spent holding a key or scrolling.
    const elapsed = time-this.lastTime
    const dt = elapsed > 120 ? 1/60 : Math.max(0,Math.min(.05,elapsed/1000))
    this.lastTime = time
    if (this.dissolve) {
      this.mix = this.dissolve.progress(time,this.ready,this.motion.matches)
      this.labels.style.opacity = String(this.mix)
      // Ease the incoming view forward without changing orbit or flight targets.
      this.camera.zoom = this.motion.matches ? 1 : 1-.026*(1-this.mix)
      this.camera.updateProjectionMatrix()
      this.focalPixels = this.host.clientHeight*this.camera.projectionMatrix.elements[5]/2
      if (this.mix === 1) {
        this.dissolve.dispose()
        this.dissolve = undefined
        this.labels.style.removeProperty('opacity')
      }
    }
    if (this.ambient) {
      if (!this.motion.matches) {
        const view = this.ambient
        const t = view.elapsed += dt
        const ease = 1 - Math.exp(-t * .14)
        this.orbit.copy(view.orbit)
        this.orbit.theta += t*.051
        this.orbit.phi += ease*(.13*Math.sin(t*.044) + (homePolar-view.orbit.phi)*.65)
        this.orbit.radius = THREE.MathUtils.lerp(view.orbit.radius, this.home*(1.05+.12*Math.sin(t*.037)),ease)
        this.controls.target.copy(view.target).multiplyScalar(1-ease)
        this.camera.position.setFromSpherical(this.orbit).add(this.controls.target)
        this.camera.lookAt(this.controls.target)
        this.viewChanged()
      }
      this.sky.position.copy(this.camera.position).multiplyScalar(.90)
      this.navigation.updateClipping()
      this.renderSky(time)
      return
    }
    if (this.flying) {
      const t = this.motion.matches ? 1 : THREE.MathUtils.smoothstep(Math.max(time,performance.now()) - this.flightStart, 0, this.duration)
      this.orbit.copy(this.flightOrbit)
      if (this.returningHome || this.inspectionAngle) {
        const angle = (this.inspectionAngle?.theta ?? this.openingAngle) - this.flightOrbit.theta
        this.orbit.theta += t * Math.atan2(Math.sin(angle), Math.cos(angle))
        this.orbit.phi = THREE.MathUtils.lerp(this.flightOrbit.phi, this.inspectionAngle?.phi ?? homePolar, t)
      }
      this.orbit.radius = THREE.MathUtils.lerp(this.flightOrbit.radius, this.distance, t)
      this.controls.target.lerpVectors(this.flightOrigin, this.target, t)
      this.camera.position.setFromSpherical(this.orbit).add(this.controls.target)
      this.flying = t < 1
      if (!this.flying) this.host.removeAttribute('data-entering')
    }
    this.navigation.advance(dt,this.motion.matches)
    this.navigation.updateClipping()
    this.blend = this.motion.matches ? 1 : Math.min(1, this.blend + dt * 3)
    this.stars.material.uniforms.blend.value = this.blend
    this.controls.update()
    this.sky.position.copy(this.camera.position).multiplyScalar(.90)
    const revealing = this.lines.update(time, this.motion.matches)
    this.renderSky(time)
    const w = this.host.clientWidth,
      h = this.host.clientHeight
    if (this.pulseStarted) {
      const t = (time - this.pulseStarted) / 510
      this.pulse.hidden = this.motion.matches || t >= 1 || this.selected < 0
      if (this.pulse.hidden) this.pulseStarted = 0
      else {
        const radius = this.pixelRadius(this.selected) + 3 + 10 * t
        const p = this.projected.copy(this.positions[this.selected]).project(this.camera)
        this.pulse.style.width = this.pulse.style.height = 2 * radius + 'px'
        this.pulse.style.transform = `translate(${(1+p.x)*w/2-radius}px,${(1-p.y)*h/2-radius}px)`
        this.pulse.style.opacity = String(p.z > 1 || p.z < -1 ? 0 : .65 * (1 - t) ** 2)
      }
    }
    if (this.previewIndex !== undefined) {
      const radius = this.pixelRadius(this.previewIndex) + 3
      const p = this.projected.copy(this.positions[this.previewIndex]).project(this.camera)
      this.previewRing.hidden = p.z < -1 || p.z > 1
      this.previewRing.style.width = this.previewRing.style.height = (2 * radius) + 'px'
      this.previewRing.style.transform = `translate(${(1 + p.x) * w / 2 - radius}px,${(1 - p.y) * h / 2 - radius}px)`
    }
    const boxes = [...this.overlays]
    const zoom = this.home / Math.max(1, this.controls.getDistance())
    const overviewLabels = (w < 650 ? 3 : 7) - (this.cores.length > 500 ? 1 : 0)
    const budget = THREE.MathUtils.clamp(Math.round(overviewLabels * zoom), 2, w < 650 ? 9 : 26)
    const obstacles = new Map<number, ProjectedCore[]>()
    const columns = Math.ceil(w / 96) + 1
    const visible: number[] = []
    const previouslyVisible = new Set(this.labelContextChanged ? [] : this.labelItems.filter(l => !l.el.hidden).map(l => l.index))
    const retained: number[] = []
    let hovered = -1, closest = Infinity
    // Direct labels avoid only priority anchors. Skip the catalog-wide
    // collision grid on those frames, while preserving pointer hit tests.
    const directOnly = this.selected >= 0 && this.labelPriority.every(i => this.priority(i))
    for (const core of (directOnly && !this.hover ? [] : this.cores)) {
      core.r = this.pixelRadius(core.i)
      if (core.r <= 0) continue
      const p = this.projected.copy(this.positions[core.i]).project(this.camera)
      core.x = ((p.x + 1) * w) / 2
      core.y = ((1 - p.y) * h) / 2
      if (core.x + core.r < 0 || core.x - core.r > w || core.y + core.r < 0 || core.y - core.r > h) continue
      if (this.hover) {
        const distance = Math.hypot(core.x - this.hover.x, core.y - this.hover.y) / Math.max(3, core.r)
        if (distance <= 1 && distance < closest) { closest = distance; hovered = core.i }
      }
      if (core.y > 72 && core.y < h - 60 && core.x > 8 && core.x < w - 8) {
        if (previouslyVisible.has(core.i)) retained.push(core.i)
        if (visible.length < budget * 5) visible.push(core.i)
      }
      if (core.r < 6) continue
      // Index the projected core extent, including the label's clearance margin.
      const r = core.r + 4
      for (let y = Math.max(0, Math.floor((core.y-r)/96)); y <= Math.min(h/96, Math.floor((core.y+r)/96)); y++) {
        for (let x = Math.max(0, Math.floor((core.x-r)/96)); x <= Math.min(w/96, Math.floor((core.x+r)/96)); x++) {
          const key = y * columns + x
          const list = obstacles.get(key)
          if (list) list.push(core)
          else obstacles.set(key, [core])
        }
      }
    }
    // Priority follows the displayed edges, never incoming or inferred links.
    const candidates = [...new Set([this.selected, this.previewIndex ?? -1, ...this.direct, ...this.labelPriority, hovered,
      ...(this.selected < 0 && !this.labelPriority.length ? [...retained, ...visible] : [])])].filter(i => i >= 0).slice(0, 64)
    this.updateLabelItems(candidates)
    const anchors = candidates.filter(i => this.priority(i)).map(i => {
      const p = this.projected.copy(this.positions[i]).project(this.camera)
      return {x:(1+p.x)*w/2, y:(1-p.y)*h/2, z:p.z, radius:Math.min(22,this.pixelRadius(i))+3}
    }).filter(p => Math.abs(p.z) <= 1)
    let crowded = this.direct.size > 63
    for (const label of this.labelItems) {
      const { el, index, leader } = label
      const pinned = this.priority(index)
      const p = this.projected.copy(this.positions[index]).project(this.camera)
      const sx = (1+p.x)*w/2, sy = (1-p.y)*h/2
      leader.hidden = true
      if ((!pinned && boxes.length-this.overlays.length >= budget) ||
          Math.abs(p.z) > 1 || sx < 0 || sx > w || sy < 0 || sy > h) {
        el.hidden = true
        continue
      }
      const radius = this.pixelRadius(index)
      const scale = .96 + .12 * THREE.MathUtils.smoothstep(radius, 3, 25)
      // Faint background cores must not force a title or creator to jump
      // between sides. Only navigation, other titles and active stars win.
      const place = (compact: boolean, far: boolean) => placeLabel(sx,sy,radius,
        (compact ? label.compactWidth : label.width)*scale,
        (compact ? label.compactHeight : label.height)*scale,
        w,h,label.placement,boxes,far,({x,y,r,b}) =>
          anchors.some(a => a.x > x-a.radius && a.x < r+a.radius && a.y > y-a.radius && a.y < b+a.radius) ||
          (!pinned && this.labelHitsCore(obstacles,columns,index,x,y,r,b)))
      let spot = place(false,false)
      const compact = !spot && pinned && index !== this.selected
      if (compact) spot = place(true,false)
      if (!spot && pinned) spot = place(compact,true)
      el.hidden = !spot
      if (!spot) {
        if (pinned) crowded = true
        continue
      }
      el.toggleAttribute('data-compact',compact)
      const {box,side} = spot
      label.placement = side
      boxes.push(box)
      el.style.transform = `translate3d(${box.x}px,${box.y}px,0) scale(${scale})`
      el.style.opacity = String(pinned ? 1 : Math.min(1, .8 + radius / 65))
      const dx = THREE.MathUtils.clamp(sx,box.x,box.r)-sx
      const dy = THREE.MathUtils.clamp(sy,box.y,box.b)-sy
      const length = Math.hypot(dx,dy)
      const gap = Math.min(22,radius)+3
      if (pinned && length > gap+12) {
        leader.hidden = false
        leader.style.transform = `translate(${sx}px,${sy}px) rotate(${Math.atan2(dy,dx)}rad) translateX(${gap}px) scaleX(${length-gap-2})`
      }
    }
    this.labels.toggleAttribute('data-crowded',crowded)
    if (revealing || this.pulseStarted || this.flying || this.navigation.moving || this.blend < 1)
      this.request()
  }
  show(
    id: string | null,
    route: readonly string[],
    members: readonly string[] = [],
    preview?: string,
  ) {
    this.shown = [id,route,members,preview]
    const selected = id ? this.indices.get(id) : undefined
    if (selected !== undefined && selected !== this.selected && !this.motion.matches)
      this.pulseStarted = performance.now()
    this.selected = selected ?? -1
    const links =
      selected === undefined
        ? []
        : members.length
          ? members.filter((m) => m !== id).map((m) => this.indices.get(m)!)
          : this.graph.nodes[selected].edges.map((e) => this.indices.get(e.to)!)
    const path = route.map((id) => this.indices.get(id)!)
    const inspected = preview ? this.indices.get(preview) : undefined
    this.previewIndex = inspected
    const marked = new Set(path.length ? path : links)
    const g = this.stars.geometry,
      old = g.getAttribute('previous'),
      next = this.ambient?.levels ?? g.getAttribute('emphasis')
    this.positions.forEach((_, i) => {
      old.setX(i, THREE.MathUtils.lerp(old.getX(i), next.getX(i), this.blend))
      next.setX(
        i,
        i === selected
          ? 2.5
          : marked.has(i)
            ? 1.25
            : selected !== undefined || path.length
              ? 0.16
              : 1,
      )
    })
    this.blend = 0
    old.needsUpdate = next.needsUpdate = true
    const points = path.length
      ? path
          .slice(1)
          .flatMap((i, j) => [this.positions[path[j]], this.positions[i]])
      : links.flatMap((i) => [this.positions[selected!], this.positions[i]])
    const colors = inspected !== undefined && !path.length ? links.flatMap(i => {
      const rgb = new THREE.Color(i === inspected ? '#fff2ce' : '#777eaa').toArray()
      return [...rgb, ...rgb]
    }) : []
    this.lines.set(points, colors.length ? '#ffffff' : members.length ? '#e1b594' : '#aeb7ed',
      colors.length ? .85 : members.length ? .32 : .52, colors, this.motion.matches)
    this.direct = new Set(path.length || members.length ? [] : links)
    this.labelPriority = [...marked].slice(0, 48)
    this.labelContextChanged = true
    if (inspected !== undefined) this.labels.append(this.previewRing)
    else this.previewRing.remove()
    this.request()
  }
  private labelHitsCore(bins: Map<number, ProjectedCore[]>, columns: number, index: number,
    left: number, top: number, right: number, bottom: number) {
    for (let y = Math.floor(top/96); y <= Math.floor(bottom/96); y++)
      for (let x = Math.floor(left/96); x <= Math.floor(right/96); x++)
        for (const c of bins.get(y*columns+x) ?? []) {
          if (c.i === index) continue
          const dx = c.x - Math.max(left, Math.min(right, c.x))
          const dy = c.y - Math.max(top, Math.min(bottom, c.y))
          if (dx*dx + dy*dy < (c.r+4)**2) return true
        }
    return false
  }
  private priority(index: number) {
    return index === this.selected || index === this.previewIndex || this.direct.has(index)
  }
  private measureLabels(items: Label[]) {
    for (const {el} of items) {
      el.hidden = false
      el.removeAttribute('data-compact')
    }
    for (const label of items) {
      label.width = label.el.offsetWidth
      label.height = label.el.offsetHeight
    }
    for (const {el} of items) el.toggleAttribute('data-compact',true)
    for (const label of items) {
      label.compactHeight = label.el.offsetHeight
      label.compactWidth = label.el.offsetWidth
    }
  }
  private updateLabelItems(candidates: number[]) {
    if (!this.labelContextChanged && candidates.length === this.labelItems.length &&
        candidates.every((index, j) => index === this.labelItems[j].index)) return
    const existing = new Map(this.labelItems.map(label => [label.index, label]))
    const added: Label[] = []
    this.labelItems = candidates.map((index, j) => {
      const old = existing.get(index)

      const major = index === this.selected || index === this.previewIndex || (this.selected < 0 && j < 3)
      const className = 'star-label' + (major ? ' major' : '') + (index === this.previewIndex ? ' preview-label' : '')
      if (old && old.el.className === className && !!old.el.lastElementChild === (major || this.direct.has(index))) {
        existing.delete(index)
        return old
      }
      const n = this.graph.nodes[index], el = document.createElement('button')
      el.type = 'button'
      el.className = className
      el.dataset.node = n.id
      el.textContent = n.title
      if (major || this.direct.has(index)) {
        const small = document.createElement('small')
        small.textContent = n.creator
        el.append(small)
      }
      const leader = document.createElement('i')
      leader.className = 'label-leader'
      leader.hidden = true
      this.labels.append(leader,el)
      const label = { el, index, leader, width: 0, height: 0, placement: 0, compactHeight: 0, compactWidth: 0 }
      added.push(label)
      return label
    })
    for (const { el,leader } of existing.values()) { el.remove(); leader.remove() }
    this.measureLabels(added)
    this.labelContextChanged = false
  }
  focus(ids: readonly string[]) {
    this.fitting = false
    this.navigation.stop()
    this.returningHome = !ids.length
    if (!ids.length) {
      if (this.fittedOpening) this.target.copy(this.navigation.bounds.center)
      else this.target.set(0, 0, 0)
      this.distance = this.home
    } else {
      const points = ids.map((id) => this.positions[this.indices.get(id)!])
      const box = new THREE.Box3().setFromPoints(points)
      box.getCenter(this.target)
      const radius = box.getBoundingSphere(new THREE.Sphere()).radius
      this.distance = Math.max(
        this.inspectionDistance,
        (radius * 3) / Math.min(1, this.camera.aspect),
      )
    }
    this.controls.maxDistance = Math.max(this.controls.maxDistance,this.distance)
    this.host.removeAttribute('data-entering')
    const travel = this.controls.target.distanceTo(this.target) + Math.abs(this.controls.getDistance() - this.distance)
    this.startFlight(240 + 610 * travel / (travel + 100))
  }
  fitGalaxy() {
    this.interrupt()
    this.fitting = true
    this.returningHome = false
    this.target.copy(this.navigation.bounds.center)
    this.distance = this.navigation.fitDistance
    this.startFlight(720)
  }
  pressFlightKey(key: string, fast: boolean) {
    if (this.ambient || !this.navigation.press(key,fast)) return false
    this.fitting = false
    this.host.removeAttribute('data-entering')
    this.flying = false
    this.request()
    return true
  }
  releaseFlightKey(key: string) { this.navigation.release(key) }
  zoom(factor: number) {
    if (this.ambient) return
    this.fitting = false
    this.host.removeAttribute('data-entering')
    this.flying = false
    this.navigation.zoom(factor)
    this.request()
  }
  dispose(bridge?: HTMLElement | null) {
    this.dissolve?.dispose()
    this.dissolve = undefined
    clearTimeout(this.layoutTimer)
    this.layoutWorker?.terminate()
    this.layoutWorker = undefined
    this.host.removeAttribute('data-entering')
    clearTimeout(this.skyTimer)
    clearTimeout(this.restoreResolution)
    this.neighborhoodDust?.release()
    this.neighborhoodDust = undefined
    const {renderer,glass} = this
    const parked = !!bridge?.isConnected && !renderer.getContext().isContextLost()
    if (parked) bridge.append(renderer.domElement)
    const landmarks=this.landmarks
    if(landmarks){
      landmarks.removeFromParent()
      landmarks.refresh=undefined
    }
    const release = () => {
      landmarks?.dispose()
      renderer.domElement.remove()
      glass?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
    if (renderer.getContext().isContextLost()) release()
    else {
      spare?.release()
      const slot = spare = {renderer,glass,release,parked,landmarks}
      window.setTimeout(() => {
        if (spare === slot) { spare = undefined; release() }
      }, 500)
    }
    this.environment.dispose()
    this.landmark?.dispose()
    this.abort.abort()
    this.observer.disconnect()
    this.controls.dispose()
    cancelAnimationFrame(this.frame)
    // Retain compiled programs through the next scene's first paint. This
    // avoids recompilation while still disposing every outgoing material.
    const materials = new Set<THREE.Material>()
    const geometries = new Set<THREE.BufferGeometry>()
    this.scene.traverse((o) => {
      if (
        o instanceof THREE.Mesh ||
        o instanceof THREE.Points ||
        o instanceof THREE.LineSegments
      ) {
        geometries.add(o.geometry)
        materials.add(o.material)
      }
    })
    window.setTimeout(() => {
      for (const material of materials) material.dispose()
    }, 250)
    for (const geometry of geometries) geometry.dispose()
    if (!parked) this.renderer.domElement.remove()
    this.labels.remove()
    this.surface.remove()
  }
}
