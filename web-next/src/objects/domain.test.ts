import { describe, expect, it } from 'vitest'
import { filterObjects, placePath, hasCoordinates, type InventoryObject, type Place } from './domain'

const places: Place[] = [{ id: 'a', name: 'Casa', parent_id: null }, { id: 'b', name: 'Cantina', parent_id: 'a' }]
const objects: InventoryObject[] = [
  { id: '1', name: 'Trapano', category: 'Attrezzi', status: 'active', place_id: 'b', place: 'Scaffale', notes: null, loaned_to: null },
  { id: '2', name: 'Lampada', category: null, status: 'archived', place_id: null, place: null, notes: null, loaned_to: null },
]
describe('filtri inventario', () => {
  it('include i luoghi figli e cerca nel percorso', () => {
    expect(placePath('b', places)).toBe('Casa › Cantina')
    expect(filterObjects(objects, places, { text: 'cantina', place: 'a', category: '', archived: false })).toEqual([objects[0]])
  })
  it('nasconde gli archiviati fino alla richiesta esplicita', () => {
    expect(filterObjects(objects, places, { text: '', place: '', category: '', archived: false })).toHaveLength(1)
    expect(filterObjects(objects, places, { text: '', place: '', category: '', archived: true })).toHaveLength(2)
  })
  it('accetta solo coordinate GPS finite e geograficamente valide', () => {
    expect(hasCoordinates({ ...objects[0], latitude: 0, longitude: 0 })).toBe(true)
    expect(hasCoordinates({ ...objects[0], latitude: 91, longitude: 0 })).toBe(false)
    expect(hasCoordinates({ ...objects[0], latitude: null, longitude: 0 })).toBe(false)
  })
})
