import { test, expect } from '@playwright/test'

test('sky presets persist independently of the landmark; ambient returns to the selected star', async ({page}) => {
  await page.goto('/?catalog=synthetic&mode=music&id=music-001')
  const info = page.getByRole('button',{name:'About the music atlas'})
  const settings = async () => {
    await info.click()
    await page.getByText('Sky and ambient mode',{exact:true}).click()
  }
  const select = page.getByLabel('Environment quality')
  await page.getByRole('button',{name:'Black hole'}).click()
  await settings()
  await expect(select).toHaveValue('balanced')
  await select.selectOption('cinematic')
  await page.reload()
  await expect(page.getByRole('button',{name:'Black hole'})).toHaveAttribute('aria-pressed','false')
  await settings()
  await expect(select).toHaveValue('cinematic')
  const url = page.url()
  await page.getByRole('button',{name:'Enter ambient mode'}).click()
  await expect(page.getByRole('button',{name:'Exit ambient mode'})).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(info).toBeFocused()
  await expect(page.locator('.inspector h2')).toHaveText('Solar Drift')
  expect(page.url()).toBe(url)
  await page.getByRole('button',{name:'Discovery trail'}).click()
  await expect(page.locator('.trail-entries button')).toHaveCount(1)
})

test.describe('Portrait ambient mode', () => {
  test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'})
  test('tapping the view exits without picking a star',async({page})=>{
    await page.goto('/')
    await expect(page.locator('[data-mode="3D"]')).toBeVisible()
    await page.getByRole('button',{name:'About the music atlas'}).tap()
    await page.getByText('Sky and ambient mode',{exact:true}).tap()
    await page.getByLabel('Environment quality').selectOption('cinematic')
    await page.getByRole('button',{name:'Enter ambient mode'}).tap()
    await page.touchscreen.tap(180,320)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.locator('.inspector')).toHaveCount(0)
    await expect(page.getByRole('button',{name:'Discover a random star'})).toBeVisible()
  })
})

test('the environment freezes, restores its camera, and releases preset resources', async({page})=>{
  await page.goto('http://127.0.0.1:4174/?catalog=synthetic')
  const result = await page.evaluate(async()=>{
    const path='/src/render/AtlasScene.ts'
    const {AtlasScene}=await import(path)
    const host=document.createElement('div')
    host.style.cssText='position:fixed;inset:0'
    document.body.append(host)
    const graph=await(await fetch('/data/music.json')).json()
    const scene=new AtlasScene(host,graph,()=>{},()=>{},false,undefined,'minimal')
    const wait=(ms:number)=>new Promise(r=>setTimeout(r,ms))
    try {
      // Include recommendation-line geometry in both Minimal measurements.
      scene.show(graph.nodes[0].id, [])
      await wait(200)
      const baseline={...scene.renderer.info.memory}
      const start=scene.camera.position.clone(), target=scene.controls.target.clone()
      scene.setQuality('cinematic')
      await wait(850)
      const rich={...scene.renderer.info.memory}
      const weights=scene.stars.geometry.getAttribute('emphasis').array
      const before=Array.from(weights)
      scene.setAmbient(true)
      const overview=weights.every((n:number)=>n===1) && !scene.lines.visible
      await wait(360)
      const travel=start.distanceTo(scene.camera.position)
      scene.setAmbient(false)
      const selectionRestored=before.every((n,i)=>n===weights[i]) && scene.lines.visible
      const restored=start.distanceTo(scene.camera.position)+target.distanceTo(scene.controls.target)
      Object.defineProperty(document,'hidden',{configurable:true,value:true})
      document.dispatchEvent(new Event('visibilitychange'))
      const hiddenFrame=scene.renderer.info.render.frame
      await wait(650)
      const hiddenDraws=scene.renderer.info.render.frame-hiddenFrame
      Reflect.deleteProperty(document,'hidden')
      document.dispatchEvent(new Event('visibilitychange'))
      scene.setQuality('minimal')
      await wait(600)
      return {baseline,rich,overview,selectionRestored,after:{...scene.renderer.info.memory},travel,restored,hiddenDraws,
        restarted:scene.renderer.info.render.frame>hiddenFrame}
    } finally {scene.dispose();host.remove()}
  })
  expect(result.rich.geometries).toBeGreaterThan(result.baseline.geometries)
  expect(result.rich.textures).toBeGreaterThan(result.baseline.textures)
  expect(result.after).toEqual(result.baseline)
  expect(result.overview).toBe(true)
  expect(result.selectionRestored).toBe(true)
  expect(result.travel).toBeGreaterThan(.01)
  expect(result.restored).toBeLessThan(.00001)
  expect(result.hiddenDraws).toBe(0)
  expect(result.restarted).toBe(true)
})

test('reduced motion leaves ambient camera, sky and idle frame count still',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('http://127.0.0.1:4174/?catalog=synthetic')
  const sample=await page.evaluate(async()=>{
    const path='/src/render/AtlasScene.ts'
    const {AtlasScene}=await import(path)
    const host=document.createElement('div')
    host.style.cssText='position:fixed;inset:0';document.body.append(host)
    const scene=new AtlasScene(host,await(await fetch('/data/music.json')).json(),()=>{},()=>{},true,undefined,'cinematic')
    try {
      scene.setAmbient(true)
      await new Promise(r=>setTimeout(r,800))
      const frame=scene.renderer.info.render.frame, start=scene.camera.position.clone()
      await new Promise(r=>setTimeout(r,650))
      return [scene.renderer.info.render.frame-frame,start.distanceTo(scene.camera.position),scene.environment.seconds.value,scene.environment.streaking]
    } finally {scene.dispose();host.remove()}
  })
  expect(sample).toEqual([0,0,0,false])
})
