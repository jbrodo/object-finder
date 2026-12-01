import * as THREE from 'three'
import type { Block, Point, SiteModel } from './model'

export type Level = 'ground' | 'garage'
function shape(points: Point[]): THREE.Shape {
  const result = new THREE.Shape()
  result.moveTo(points[0][0], points[0][1])
  for (const [x, y] of points.slice(1)) result.lineTo(x, y)
  result.closePath()
  return result
}
function flat(points: Point[], color: number, height: number) {
  const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape(points)), new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }))
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = height
  return mesh
}
function solid(points: Point[], color: number, height: number) {
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape(points), { depth: height, bevelEnabled: false }), new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }))
  mesh.rotation.x = -Math.PI / 2
  return mesh
}
function roof(block: Block, height: number) {
  const points = block.roofBase ?? block.footprint
  const [p0, p1, p2, p3] = points
  const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1])
  const [a, b, c, d] = distance(p0, p1) >= distance(p1, p2) ? [p0, p1, p2, p3] : [p1, p2, p3, p0]
  const long = distance(a, b), short = distance(b, c)
  if (long < 1e-8 || short < 1e-8) return null
  const inset = Math.min(short / 2, long / 2), ux = (b[0] - a[0]) / long, uy = (b[1] - a[1]) / long
  const r0: Point = [(a[0] + d[0]) / 2 + ux * inset, (a[1] + d[1]) / 2 + uy * inset]
  const r1: Point = [(b[0] + c[0]) / 2 - ux * inset, (b[1] + c[1]) / 2 - uy * inset]
  const faces: [Point, number][][] = [[[a, 0], [b, 0], [r1, 2.2], [r0, 2.2]], [[b, 0], [c, 0], [r1, 2.2]], [[c, 0], [d, 0], [r0, 2.2], [r1, 2.2]], [[d, 0], [a, 0], [r0, 2.2]]]
  const vertices: number[] = []
  for (const face of faces) for (let i = 1; i < face.length - 1; i++) for (const [point, rise] of [face[0], face[i], face[i + 1]]) vertices.push(point[0], height + rise, -point[1])
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3)); geometry.computeVertexNormals()
  return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ color: 0x9a6d58, side: THREE.DoubleSide }))
}
export function buildScene(model: SiteModel, level: Level, selected: string | null) {
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xf4f7f7)
  scene.add(new THREE.AmbientLight(0xffffff, 1.4))
  const light = new THREE.DirectionalLight(0xffffff, 2); light.position.set(-80, 120, 100); scene.add(light)
  const selectable: THREE.Object3D[] = []
  if (level === 'garage' && model.garage) {
    scene.add(flat(model.garage.outline, 0xd5dfe2, 0))
    for (const lane of model.garage.lanes) scene.add(flat(lane, 0xaebfc5, .03))
    for (const room of model.garage.rooms) scene.add(flat(room.outline, room.kind === 'box' ? 0xb9cbd0 : room.kind === 'cantina' ? 0xd2c6af : 0xbac6b9, .06))
    if (model.garage.ramp) scene.add(flat(model.garage.ramp, 0x98a9af, .09))
  } else {
    if (model.lot) scene.add(flat(model.lot, 0xd8e2d7, 0))
    for (const path of model.paths) scene.add(flat(path, 0xd9d3c7, .05))
    if (model.garage?.ramp) scene.add(flat(model.garage.ramp, 0xaebfc5, .07))
    for (const block of model.blocks) {
      const height = block.floors * model.floorHeight
      const building = solid(block.footprint, selected === block.id ? 0x84b9d1 : 0xd5dfe3, height)
      building.userData.blockId = block.id; scene.add(building); selectable.push(building)
      if (block.roof === 'hip') {
        const top = roof(block, height)
        if (top) { top.userData.blockId = block.id; scene.add(top); selectable.push(top) }
      }
    }
  }
  return { scene, selectable }
}
export function disposeScene(scene: THREE.Scene) {
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return
    object.geometry.dispose()
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of materials) material.dispose()
  })
}
