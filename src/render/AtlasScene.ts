import { Environment, skyPatterns, type Quality } from './Environment'
import { BlackHole } from './BlackHole'
import { Connections } from './Connections'
import { movieAnchors, musicCoreScale, separateCores } from './separation'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { displayImportance, type Graph } from '../graph/schema'
import { musicOptics, orbitLimits, stellarDiameter, stellarSize, wheelFactor, zoomRadius } from './projection'
import { bodyVertex, bodyFragment, haloVertex, musicVertex, musicFragment, haloFragment } from './shaders'

const homeAzimuth = THREE.MathUtils.degToRad(-112)
const homePolar = THREE.MathUtils.degToRad(67)

type ProjectedCore = { i: number; x: number; y: number; r: number }
type Label = { el: HTMLElement; index: number; width: number; height: number; placement: number }
export class AtlasScene {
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
  private environment = new Environment()
  private field!: THREE.Points
  private lastWideSky = 0
  private ambient: { position: THREE.Vector3; target: THREE.Vector3; orbit: THREE.Spherical; levels: THREE.BufferAttribute; elapsed: number; flightAge: number } | null = null
  private skyTimer = 0
  private skyLens = { value: new THREE.Vector4() }
  private sky = new THREE.Group()
  private flightOrigin = new THREE.Vector3()
  private flightOrbit = new THREE.Spherical()
  private flightStart = 0
  private duration = 0
  private previewRing = document.createElement('i')
  private previewIndex: number | undefined
  private labels = document.createElement('div')
  private labelItems: Label[] = []
  private labelPriority: number[] = []
  private hover: { x: number; y: number } | null = null
  private labelContextChanged = true
  private ranked: number[]
  private cores: ProjectedCore[]
  private sizes: number[]
  private motion = matchMedia('(prefers-reduced-motion: reduce)')
  private abort = new AbortController()
  private frame = 0
  private lastViewChange = 0
  private fullResolution = 1
  private restoreResolution = 0
  private lastTime = 0
  private cloudRadius = 0
  private inspectionDistance = 108
  private home = 190
  private focalPixels = 1
  private selected = -1
  private projected = new THREE.Vector3()
  private target = new THREE.Vector3()
  private cameraOffset = new THREE.Vector3()
  private orbit = new THREE.Spherical()
  private distance = 190
  private returningHome = false
  private flying = false
  private blend = 1
  private pendingRadius: number | null = null
  private down: { x: number; y: number } | null = null
  constructor(
    private host: HTMLElement,
    private graph: Graph,
    onPick: (id: string | null, promote?: boolean) => void,
    onLoss: () => void,
    landmarkEnabled = true,
    onPortal?: () => void,
    quality: Quality = 'balanced',
  ) {
    this.indices = new Map(graph.nodes.map((n, i) => [n.id, i]))
    this.ranked = graph.nodes
      .map((_, i) => i)
      .sort(
        (a, b) =>
          displayImportance(graph.nodes[b]) - displayImportance(graph.nodes[a]),
      )
    const luminous = graph.medium === 'music' || (graph.source === 'curated-cinema' || graph.source === 'local-cinema' || graph.source === 'expanded-cinema')
    this.luminous = luminous
    const cinema = graph.source === 'local-cinema' || graph.source === 'expanded-cinema' || graph.source === 'curated-cinema'
    this.sizes = graph.nodes.map(n => {
      const size = n.diameter ?? stellarDiameter(n.id, n.popularity, luminous)
      if (!cinema) return size
      // Reserve a few bright landmarks at the much wider cinema overview.
      const giant = THREE.MathUtils.smoothstep(size, 7.3, 9.18)
      return size * (1.30 + .62 * THREE.MathUtils.smoothstep(size, 1.48, 6) + 2.8 * giant)
    })
    this.positions = graph.provenance?.mode === 'curated'
      ? separateCores(cinema ? movieAnchors(graph.nodes) : graph.nodes, this.sizes)
      : graph.nodes.map(n => new THREE.Vector3(...n.position))
    if (cinema) {
      const distances = this.positions.map(p => p.length()).sort((a, b) => a - b)
      this.cloudRadius = distances[Math.floor(.87 * distances.length)] ?? 0
    }
    this.cores = this.ranked.map(i => ({ i, x: 0, y: 0, r: 0 }))
    this.renderer = new THREE.WebGLRenderer({
      alpha: false,
      preserveDrawingBuffer: true, // Keep the settled scene outside idle disk redraws.
      antialias: false,
      powerPreference: 'high-performance',
    })
    this.renderer.setClearColor(0x030408)
    const canvas = this.renderer.domElement
    canvas.setAttribute('aria-label', 'Interactive three-dimensional galaxy')
    this.host.append(canvas, this.labels)
    this.pulse.className = 'selection-pulse'
    this.pulse.hidden = true
    this.labels.append(this.pulse)
    this.previewRing.className = 'preview-ring'
    this.labels.className = 'node-labels'
    this.labels.setAttribute('aria-hidden', 'true')
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.enableDamping = !this.motion.matches
    this.controls.dampingFactor = 0.12
    this.controls.minDistance = orbitLimits.min
    this.controls.maxDistance = orbitLimits.max
    this.controls.addEventListener('change', this.viewChanged)
    this.controls.addEventListener('start', this.interrupt)
    const options = { signal: this.abort.signal }
    // Handle wheel distance here; OrbitControls retains native one/two-finger gestures.
    canvas.addEventListener(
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
    canvas.addEventListener(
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
    g.setAttribute(
      'tint',
      attr(
        graph.nodes.flatMap((n, i) => {
          const color = new THREE.Color(graph.groups[n.group].color)
          // Small hue variations within a community retain the genre palette.
          color.offsetHSL((((i * 17) % 13) - 6) * 0.002, 0, 0)
          return color.toArray()
        }),
        3,
      ),
    )
    for (const key of ['previous', 'emphasis'])
      g.setAttribute(
        key,
        attr(
          graph.nodes.map(() => 1),
          1,
        ),
      )
    g.instanceCount = graph.nodes.length
    const uniforms = { viewport: { value: new THREE.Vector2() }, blend: { value: 1 } }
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
    this.setLandmark(landmarkEnabled)
    const stopEntrance = () => {
      if (this.host.hasAttribute('data-entering')) this.interrupt()
    }
    for (const event of ['pointerdown', 'keydown', 'wheel'])
      window.addEventListener(event, stopEntrance, { ...options, capture: true, passive: true })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.environment.pauseClock()
        clearTimeout(this.skyTimer)
        cancelAnimationFrame(this.frame)
        this.frame = 0
      } else this.request()
    }, options)
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        this.down = e.isPrimary ? { x: e.clientX, y: e.clientY } : null
      },
      options,
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'mouse') {
          this.hover = e.buttons ? null : { x: e.offsetX, y: e.offsetY }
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
    canvas.addEventListener('pointerleave', () => {
      if (this.hover) { this.hover = null; this.request() }
    }, options)
    let lastPick = -1, previousPick = -1
    canvas.addEventListener('dblclick', () => {
      if (lastPick >= 0 && previousPick === lastPick) onPick(graph.nodes[lastPick].id, true)
    }, options)
    canvas.addEventListener(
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
    this.camera.position.setFromSphericalCoords(
      this.home,
      homePolar,
      homeAzimuth,
    )
    this.controls.update()
    this.show(null, [])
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
      shader.uniforms.skyLens = this.skyLens
      shader.vertexShader = 'attribute float cycle;uniform vec4 skyLens;uniform float seconds,twinkle;varying float pattern;\n' + shader.vertexShader.replace(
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
          float shift = .5*(sqrt(b*b + 3.)-b)*(1.-smoothstep(2.,5.,b));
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
    const endpoints = skyPatterns.phases.length
    const constrained = this.host.clientWidth < 700 || this.graph.nodes.length >= 2000
    const fieldCount = constrained ? 3200 : 4800
    this.field.geometry.setDrawRange(quality === 'minimal' ? endpoints : 0,
      quality === 'minimal' ? 1800 : endpoints + fieldCount)
    this.environment.setQuality(quality, this.host.clientWidth < 700, this.request)
    this.request()
  }
  setAmbient(enabled: boolean) {
    if (enabled === !!this.ambient) return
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
  setLandmark(enabled: boolean) {
    if (enabled && !this.landmark) {
      this.landmark = new BlackHole()
      this.landmark.frame(this.camera.aspect)
      this.sky.add(this.landmark)
    }
    if (this.landmark) this.landmark.visible = enabled
    clearTimeout(this.skyTimer)
    this.request()
  }
  // Idle disk motion needs no label projection, picking, or camera update.
  private renderSky = (time: number, idle = false) => {
    clearTimeout(this.skyTimer)
    const visible = this.landmark?.visible && this.landmark.update(this.camera, this.motion.matches ? 0 : time)
    if (visible && this.landmark) this.skyLens.value.copy(this.landmark.lens)
    else this.skyLens.value.w = 0
    const animated = !this.motion.matches && this.environment.quality !== 'minimal'
    // Refresh the quiet sky sparsely. Between these frames only the original
    // accretion rectangle needs repainting. Meteors briefly raise the cadence.
    const interval = this.environment.streaking ? 50 : this.host.clientWidth < 700 ? 550 : 380
    const wide = !idle || (animated && time - this.lastWideSky >= interval)
    if (wide) {
      this.lastWideSky = time
      this.environment.update(time, this.motion.matches, this.camera)
    }
    if (!wide && visible && this.landmark) {
      const { x, y, z, w } = this.landmark.bounds
      const width = this.host.clientWidth, height = this.host.clientHeight
      const left = Math.max(0, Math.floor(x * width) - 2)
      const bottom = Math.max(0, Math.floor(y * height) - 2)
      const right = Math.min(width, Math.ceil(z * width) + 2)
      const top = Math.min(height, Math.ceil(w * height) + 2)
      this.renderer.setScissor(left, bottom, right - left, top - bottom)
      this.renderer.setScissorTest(true)
    }
    this.renderer.render(this.scene, this.camera)
    if (idle) this.renderer.setScissorTest(false)
    if ((visible || animated) && !this.motion.matches && !document.hidden) {
      // Let active camera frames drive the shader. Once settled, budget one
      // local update per 1/30 second including its rendering time.
      const delay = visible ? (idle ? Math.max(4, 1000 / 30 - (performance.now() - time)) : 120) : interval
      this.skyTimer = window.setTimeout(() => {
        if (!this.frame && !document.hidden) this.renderSky(performance.now(), true)
      }, delay)
    }
  }
  private resize = () => {
    const w = Math.max(1, this.host.clientWidth),
      h = Math.max(1, this.host.clientHeight)
    const prior = this.home
    this.camera.aspect = w / h
    this.landmark?.frame(this.camera.aspect)
    this.home = Math.max(156, Math.min(252, 216 / this.camera.aspect))
    this.inspectionDistance = this.home * .57
    if (this.cloudRadius) {
      const halfAngle = THREE.MathUtils.degToRad(this.camera.fov / 2)
      // Frame the inhabited regions at a readable scale. The outer volume is available by zooming out.
      const field = Math.atan(Math.tan(halfAngle) * Math.min(1, Math.max(.62, this.camera.aspect)))
      this.home = Math.max(this.home, .95 * this.cloudRadius / Math.sin(field))
      this.controls.maxDistance = Math.max(orbitLimits.max, this.home * 3)
      this.camera.far = Math.max(orbitLimits.far, this.controls.maxDistance * 1.6)
    }
    this.camera.updateProjectionMatrix()
    if (this.camera.position.lengthSq())
      this.camera.position
        .sub(this.controls.target)
        .multiplyScalar(this.home / prior)
        .add(this.controls.target)
    this.focalPixels = h * this.camera.projectionMatrix.elements[5] / 2
    this.fullResolution = Math.min(devicePixelRatio, w < 700 ? 1.5 : 2)
    this.renderer.setPixelRatio(this.fullResolution)
    this.renderer.setSize(w, h)
    for (const label of this.labelItems) {
      label.el.hidden = false
      label.width = label.el.offsetWidth
      label.height = label.el.offsetHeight
    }
    const u = this.stars.material.uniforms
    u.viewport.value.set(w, h)
    this.request()
  }
  enter() {
    if (this.motion.matches) return
    this.host.setAttribute('data-entering', '')
    this.camera.position.multiplyScalar(1.22)
    this.distance = this.home
    this.returningHome = true
    this.startFlight(1950)
  }
  private startFlight(duration: number) {
    this.flightOrigin.copy(this.controls.target)
    this.flightOrbit.setFromVector3(this.cameraOffset.copy(this.camera.position).sub(this.controls.target))
    this.flightStart = performance.now()
    this.duration = duration
    this.flying = true
    this.request()
  }
  private interrupt = () => {
    this.host.removeAttribute('data-entering')
    this.flying = false
    this.pendingRadius = null
  }
  private viewChanged = () => {
    // On expensive large-film orbits, scale only the WebGL backing buffer.
    // CSS-space optics, picking and HTML labels retain their full resolution.
    if ((this.graph.source === 'local-cinema' || this.graph.source === 'expanded-cinema') && this.graph.nodes.length >= 2000) {
      const now = performance.now()
      const elapsed = now - this.lastViewChange
      this.lastViewChange = now
      if (elapsed > 34 && elapsed < 450 && this.renderer.getPixelRatio() === this.fullResolution)
        this.renderer.setPixelRatio(Math.min(.65, this.fullResolution))
      if (this.renderer.getPixelRatio() < this.fullResolution) {
        clearTimeout(this.restoreResolution)
        this.restoreResolution = window.setTimeout(() => {
          this.renderer.setPixelRatio(this.fullResolution)
          this.request()
        }, 500)
      }
    }
    this.request()
  }
  private request = () => {
    if (!document.hidden && !this.frame) this.frame = requestAnimationFrame(this.draw)
  }
  private viewDepth(i: number) {
    return -this.projected.copy(this.positions[i]).applyMatrix4(this.camera.matrixWorldInverse).z
  }
  private worldRadius(i: number, depth: number) {
    const g = this.stars.geometry
    const level = THREE.MathUtils.lerp(g.getAttribute('previous').getX(i),
      g.getAttribute('emphasis').getX(i), this.blend)
    const optics = this.luminous ? musicOptics : stellarSize
    const scale = this.luminous ? musicCoreScale(this.sizes[i], depth) : 1
    const limit = THREE.MathUtils.lerp(optics.maxPixels, optics.selectedPixels,
      THREE.MathUtils.clamp(level - 1, 0, 1))
    return Math.min(this.sizes[i] * scale / 2, depth * limit / (2 * this.focalPixels))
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
    const dt = Math.min(0.05, (time - this.lastTime) / 1000)
    this.lastTime = time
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
      this.renderSky(time)
      return
    }
    if (this.flying) {
      const t = this.motion.matches ? 1 : THREE.MathUtils.smoothstep(time - this.flightStart, 0, this.duration)
      this.orbit.copy(this.flightOrbit)
      if (this.returningHome) {
        const angle = homeAzimuth - this.flightOrbit.theta
        this.orbit.theta += t * Math.atan2(Math.sin(angle), Math.cos(angle))
        this.orbit.phi = THREE.MathUtils.lerp(this.flightOrbit.phi, homePolar, t)
      }
      this.orbit.radius = THREE.MathUtils.lerp(this.flightOrbit.radius, this.distance, t)
      this.controls.target.lerpVectors(this.flightOrigin, this.target, t)
      this.camera.position.setFromSpherical(this.orbit).add(this.controls.target)
      this.flying = t < 1
      if (!this.flying) this.host.removeAttribute('data-entering')
    }
    if (this.pendingRadius !== null) {
      const dir = this.cameraOffset
        .copy(this.camera.position)
        .sub(this.controls.target)
      const remaining = Math.log(this.pendingRadius / dir.length())
      const step = this.motion.matches ? 1 : 1 - Math.exp(-dt * 18)
      if (this.motion.matches || Math.abs(remaining) < 0.001) {
        dir.setLength(this.pendingRadius)
        this.pendingRadius = null
      } else {
        dir.multiplyScalar(Math.exp(remaining * step))
      }
      this.camera.position.copy(this.controls.target).add(dir)
    }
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
    const boxes: { x: number; y: number; r: number; b: number }[] = []
    const zoom = this.home / Math.max(1, this.controls.getDistance())
    const overviewLabels = (w < 650 ? 3 : 7) - (this.cores.length > 500 ? 1 : 0)
    const budget = THREE.MathUtils.clamp(Math.round(overviewLabels * zoom), 2, w < 650 ? 9 : 26)
    const obstacles = new Map<number, ProjectedCore[]>()
    const columns = Math.ceil(w / 96) + 1
    const visible: number[] = []
    const previouslyVisible = new Set(this.labelContextChanged ? [] : this.labelItems.filter(l => !l.el.hidden).map(l => l.index))
    const retained: number[] = []
    let hovered = -1, closest = Infinity
    for (const core of this.cores) {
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
    const candidates = [...new Set([this.selected, this.previewIndex ?? -1, hovered, ...this.labelPriority,
      ...(this.selected < 0 && !this.labelPriority.length ? [...retained, ...visible] : [])])].filter(i => i >= 0).slice(0, 64)
    this.updateLabelItems(candidates)
    for (const label of this.labelItems) {
      const { el, index } = label
      if (boxes.length >= budget) {
        el.hidden = true
        continue
      }
      const radius = this.pixelRadius(index)
      // Use the same optical scale for the DOM and its collision bounds.
      const labelScale = .96 + .12 * THREE.MathUtils.smoothstep(radius, 3, 25)
      const width = label.width * labelScale, height = label.height * labelScale
      const offset = 7 + Math.max(6, radius)
      const p = this.projected.copy(this.positions[index]).project(this.camera)
      const sx = ((p.x + 1) * w) / 2,
        sy = ((1 - p.y) * h) / 2
      const diagonal = 7 + radius * Math.SQRT1_2
      const places = [
        [sx + offset, sy - height / 2],
        [sx - offset - width, sy - height / 2],
        [sx - width / 2, sy - offset - height],
        [sx - width / 2, sy + offset],
        [sx + diagonal, sy - diagonal - height],
        [sx - diagonal - width, sy - diagonal - height],
        [sx + diagonal, sy + diagonal],
        [sx - diagonal - width, sy + diagonal],
      ]
      // Prefer the last successful side until it becomes obstructed.
      const order = [label.placement, ...places.keys()].filter((v, i, a) => a.indexOf(v) === i)
      const placement = order.find(side => {
        const [x, y] = places[side]
        const r = x + width,
          b = y + height
        return (
          p.z >= -1 &&
          p.z <= 1 &&
          sx > 0 &&
          sx < w &&
          sy > 0 &&
          sy < h &&
          x >= 8 &&
          r < w - 8 &&
          y >= 72 &&
          b < h - 60 &&
          !boxes.some(
            (a) => x < a.r + 10 && r > a.x - 10 && y < a.b + 7 && b > a.y - 7,
          ) &&
          !this.labelHitsCore(obstacles, columns, index, x, y, r, b)
        )
      })
      let spot = placement === undefined ? undefined : places[placement]
      if (placement !== undefined) label.placement = placement
      if (
        !spot &&
        index === this.selected &&
        sx >= 0 &&
        sx < w &&
        sy > 72 &&
        sy < h - 60
      ) {
        spot = [
          Math.max(8, Math.min(w - width - 8, sx - width / 2)),
          Math.max(72, sy - offset - height),
        ]
      }
      el.hidden = !spot
      if (!spot) continue
      const [x, y] = spot
      boxes.push({ x, y, r: x + width, b: y + height })
      el.style.transform = `translate3d(${x}px,${y}px,0) scale(${labelScale})`
      el.style.opacity = String(
        index === this.selected || index === this.previewIndex ? 1 : Math.min(1, .8 + radius / 65),
      )
    }
    if (revealing || this.pulseStarted || this.flying || this.pendingRadius !== null || this.blend < 1)
      this.request()
  }
  show(
    id: string | null,
    route: readonly string[],
    members: readonly string[] = [],
    preview?: string,
  ) {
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
  private updateLabelItems(candidates: number[]) {
    if (!this.labelContextChanged && candidates.length === this.labelItems.length &&
        candidates.every((index, j) => index === this.labelItems[j].index)) return
    const existing = new Map(this.labelItems.map(label => [label.index, label]))
    const added: Label[] = []
    this.labelItems = candidates.map((index, j) => {
      const old = existing.get(index)
      if (old && !this.labelContextChanged) { existing.delete(index); return old }
      const n = this.graph.nodes[index], el = document.createElement('div')
      const major = index === this.selected || index === this.previewIndex || (this.selected < 0 && j < 3)
      el.className = 'star-label' + (major ? ' major' : '') + (index === this.previewIndex ? ' preview-label' : '')
      el.dataset.node = n.id
      el.textContent = n.title
      if (major) {
        const small = document.createElement('small')
        small.textContent = n.creator
        el.append(small)
      }
      this.labels.append(el)
      const label = { el, index, width: 0, height: 0, placement: 0 }
      added.push(label)
      return label
    })
    for (const { el } of existing.values()) el.remove()
    for (const label of added) {
      label.width = label.el.offsetWidth
      label.height = label.el.offsetHeight
    }
    this.labelContextChanged = false
  }
  focus(ids: readonly string[]) {
    this.pendingRadius = null
    this.returningHome = !ids.length
    if (!ids.length) {
      this.target.set(0, 0, 0)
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
    this.controls.maxDistance = Math.max(orbitLimits.max, this.cloudRadius ? this.home * 3 : 0, this.distance)
    this.host.removeAttribute('data-entering')
    const travel = this.controls.target.distanceTo(this.target) + Math.abs(this.controls.getDistance() - this.distance)
    this.startFlight(280 + 720 * travel / (travel + 100))
  }
  zoom(factor: number) {
    this.host.removeAttribute('data-entering')
    this.flying = false
    this.pendingRadius = zoomRadius(
      this.pendingRadius ?? this.controls.getDistance(),
      factor,
      this.controls.maxDistance,
    )
    this.request()
  }
  dispose() {
    this.host.removeAttribute('data-entering')
    clearTimeout(this.skyTimer)
    clearTimeout(this.restoreResolution)
    this.environment.dispose()
    this.landmark?.dispose()
    this.abort.abort()
    this.observer.disconnect()
    this.controls.dispose()
    cancelAnimationFrame(this.frame)
    const geometries = new Set<THREE.BufferGeometry>()
    this.scene.traverse((o) => {
      if (
        o instanceof THREE.Mesh ||
        o instanceof THREE.Points ||
        o instanceof THREE.LineSegments
      ) {
        geometries.add(o.geometry)
        o.material.dispose()
      }
    })
    for (const geometry of geometries) geometry.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()
    this.renderer.domElement.remove()
    this.labels.remove()
  }
}
