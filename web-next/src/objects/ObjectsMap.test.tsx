import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ObjectsMap } from './ObjectsMap'
import type { InventoryObject } from './domain'

const leaflet = vi.hoisted(() => {
  const map = { remove: vi.fn(), setView: vi.fn(), fitBounds: vi.fn() }
  const marker = { addTo: vi.fn(), bindPopup: vi.fn(), bindTooltip: vi.fn() }
  marker.addTo.mockReturnValue(marker)
  return { map, marker, createMap: vi.fn(() => map), circleMarker: vi.fn(() => marker), tileLayer: vi.fn(() => ({ addTo: vi.fn() })) }
})
vi.mock('leaflet', () => ({ map: leaflet.createMap, circleMarker: leaflet.circleMarker, tileLayer: leaflet.tileLayer }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('mostra gli oggetti localizzati e libera la mappa alla chiusura', async () => {
  const object: InventoryObject = { id: 'one', name: 'Trapano', status: 'active', category: null, notes: null, place: null, place_id: null, loaned_to: null, latitude: 45, longitude: 9 }
  const select = vi.fn()
  const view = render(<ObjectsMap objects={[object]} places={[]} onSelect={select} />)
  await waitFor(() => expect(leaflet.circleMarker).toHaveBeenCalledOnce())
  fireEvent.click(screen.getByRole('button', { name: 'Trapano' }))
  expect(select).toHaveBeenCalledWith(object)
  view.unmount()
  expect(leaflet.map.remove).toHaveBeenCalledOnce()
})
