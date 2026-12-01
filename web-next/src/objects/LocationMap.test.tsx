import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, waitFor } from '@testing-library/react'
import { LocationMap } from './LocationMap'

const leaflet = vi.hoisted(() => {
  const map = { remove: vi.fn(), setView: vi.fn() }
  map.setView.mockReturnValue(map)
  const layer = { addTo: vi.fn() }
  layer.addTo.mockReturnValue(layer)
  return { map, layer, createMap: vi.fn(() => map), circleMarker: vi.fn(() => layer), circle: vi.fn(() => layer), tileLayer: vi.fn(() => layer) }
})
vi.mock('leaflet', () => ({ map: leaflet.createMap, circleMarker: leaflet.circleMarker, circle: leaflet.circle, tileLayer: leaflet.tileLayer }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

it('mostra il punto e la precisione GPS e libera la mappa', async () => {
  const view = render(<LocationMap latitude={45} longitude={9} accuracy={25} />)
  await waitFor(() => expect(leaflet.circle).toHaveBeenCalledOnce())
  expect(leaflet.circleMarker).toHaveBeenCalledWith([45, 9], expect.any(Object))
  expect(leaflet.circle).toHaveBeenCalledWith([45, 9], expect.objectContaining({ radius: 25 }))
  view.unmount()
  expect(leaflet.map.remove).toHaveBeenCalledOnce()
})

it('non disegna un raggio di precisione non valido', async () => {
  render(<LocationMap latitude={45} longitude={9} accuracy={-1} />)
  await waitFor(() => expect(leaflet.circleMarker).toHaveBeenCalledOnce())
  expect(leaflet.circle).not.toHaveBeenCalled()
})
