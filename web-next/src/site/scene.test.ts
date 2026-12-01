import { expect, it } from 'vitest'
import { buildScene, disposeScene } from './scene'
import { parseSiteModel } from './model'

it('genera scale, tetto e piano garage dai dati esistenti', () => {
  const model = parseSiteModel({ version: 1, lot: [[0, 0], [20, 0], [20, 20], [0, 20]], blocks: [{ id: 'a', label: 'Scala A', section: 'A', floors: 2, roof: 'hip', footprint: [[1, 1], [9, 1], [9, 7], [1, 7]] }], garage: { outline: [[0, 0], [20, 0], [20, 20], [0, 20]], rooms: [{ label: 'Box 1', kind: 'box', outline: [[1, 1], [4, 1], [4, 4], [1, 4]] }] } })
  const ground = buildScene(model, 'ground', null)
  expect(ground.selectable).toHaveLength(2)
  expect(ground.selectable.every(item => item.userData.blockId === 'a')).toBe(true)
  expect(ground.scene.children.length).toBeGreaterThan(2)
  const garage = buildScene(model, 'garage', null)
  expect(garage.selectable).toHaveLength(0)
  expect(garage.scene.children.length).toBeGreaterThan(2)
  disposeScene(ground.scene); disposeScene(garage.scene)
})
