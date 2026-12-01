import { expect, it } from 'vitest'
import { parseSiteModel, unitsOfBlock } from './model'

it('valida il formato esistente e associa le sezioni senza distinguere maiuscole e spazi', () => {
  const model = parseSiteModel({ version: 1, blocks: [{ id: 'a', label: 'Scala A', section: ' A ', floors: 2, footprint: [[0, 0], [10, 0], [10, 10], [0, 10]] }] })
  expect(model.floorHeight).toBe(3)
  expect(unitsOfBlock(model.blocks[0], [{ section: 'a' }, { section: 'B' }])).toEqual([{ section: 'a' }])
  expect(() => parseSiteModel({ version: 2, blocks: [] })).toThrow()
})
