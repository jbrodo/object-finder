import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { buildScene, disposeScene, type Level } from './scene'
import type { SiteModel } from './model'

type Props = { model: SiteModel; selected: string | null; onSelect: (id: string | null) => void }
export function SiteView({ model, selected, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const [level, setLevel] = useState<Level>('ground')
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    const node = container.current
    if (!node) return
    let active = true
    let renderer: THREE.WebGLRenderer
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }) }
    catch { queueMicrotask(() => { if (active) setUnavailable(true) }); return () => { active = false } }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    node.appendChild(renderer.domElement)
    let built: ReturnType<typeof buildScene>
    try { built = buildScene(model, level, selected) }
    catch { renderer.dispose(); renderer.domElement.remove(); queueMicrotask(() => { if (active) setUnavailable(true) }); return () => { active = false } }
    const { scene, selectable } = built
    const box = new THREE.Box3().setFromObject(scene)
    const center = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3())
    const extent = Math.max(size.x, size.y, size.z, 10) * .75
    const camera = new THREE.OrthographicCamera(-extent, extent, extent, -extent, .1, extent * 12)
    camera.position.copy(center).add(new THREE.Vector3(-extent * 2, extent * 2, extent * 2)); camera.lookAt(center)
    const draw = () => {
      const width = Math.max(node.clientWidth, 1), height = Math.max(node.clientHeight, 1), aspect = width / height
      camera.left = -extent * aspect; camera.right = extent * aspect; camera.top = extent; camera.bottom = -extent
      try { camera.updateProjectionMatrix(); renderer.setSize(width, height); renderer.render(scene, camera) }
      catch { if (active) setUnavailable(true) }
    }
    const raycaster = new THREE.Raycaster(), mouse = new THREE.Vector2()
    const click = (event: MouseEvent) => {
      if (level !== 'ground') return
      const rect = renderer.domElement.getBoundingClientRect()
      mouse.set((event.clientX - rect.left) / rect.width * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1)
      raycaster.setFromCamera(mouse, camera)
      const hit = raycaster.intersectObjects(selectable)[0]?.object.userData.blockId as string | undefined
      if (hit) onSelect(hit === selected ? null : hit)
    }
    renderer.domElement.addEventListener('click', click)
    const contextLost = (event: Event) => { event.preventDefault(); setUnavailable(true) }
    renderer.domElement.addEventListener('webglcontextlost', contextLost)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(draw)
    if (observer) observer.observe(node); else window.addEventListener('resize', draw)
    draw()
    return () => { active = false; observer?.disconnect(); window.removeEventListener('resize', draw); renderer.domElement.removeEventListener('click', click); renderer.domElement.removeEventListener('webglcontextlost', contextLost); disposeScene(scene); renderer.dispose(); renderer.domElement.remove() }
  }, [model, level, selected, onSelect])
  return <section className="site-section" aria-labelledby="site-title">
    <h3 id="site-title">Complesso</h3>
    <div className="site-controls" role="group" aria-label="Piano del complesso"><button className="button secondary" aria-pressed={level === 'ground'} onClick={() => setLevel('ground')}>Piano terra</button>{model.garage && <button className="button secondary" aria-pressed={level === 'garage'} onClick={() => { setLevel('garage'); onSelect(null) }}>Autorimessa</button>}</div>
    <div className="site-canvas" ref={container} aria-hidden="true" />
    {unavailable && <p role="status">Il modello 3D non è disponibile. Puoi scegliere la scala con i pulsanti qui sotto.</p>}
    {level === 'ground' ? <div className="site-controls" role="group" aria-label="Scegli una scala"><button className="button secondary" aria-pressed={selected === null} onClick={() => onSelect(null)}>Tutte le scale</button>{model.blocks.map(block => <button className="button secondary" key={block.id} aria-pressed={selected === block.id} onClick={() => onSelect(block.id === selected ? null : block.id)}>{block.label}</button>)}</div> : model.garage && <div><p>{model.garage.label}</p>{model.garage.rooms.length > 0 && <ul>{model.garage.rooms.map((room, index) => <li key={`${room.label}-${index}`}>{room.label || 'Locale'} · {room.kind === 'box' ? 'box auto' : room.kind === 'cantina' ? 'cantina' : 'locale tecnico'}</li>)}</ul>}</div>}
  </section>
}
