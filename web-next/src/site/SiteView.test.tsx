import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SiteView } from './SiteView'
import { parseSiteModel } from './model'

vi.mock('three', () => ({ WebGLRenderer: class { constructor() { throw new Error('WebGL unavailable') } } }))
vi.mock('./scene', () => ({ buildScene: vi.fn(), disposeScene: vi.fn() }))
afterEach(cleanup)

it('consente di scegliere scale e garage se WebGL non è disponibile', async () => {
  const model = parseSiteModel({ version: 1, blocks: [{ id: 'a', label: 'Scala A', section: 'A', floors: 2, footprint: [[0, 0], [8, 0], [8, 8], [0, 8]] }], garage: { outline: [[0, 0], [8, 0], [8, 8], [0, 8]], rooms: [{ label: 'Box 1', kind: 'box', outline: [[0, 0], [2, 0], [2, 2]] }] } })
  const select = vi.fn()
  render(<SiteView model={model} selected={null} onSelect={select} />)
  expect(await screen.findByText(/modello 3D non è disponibile/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Scala A' }))
  expect(select).toHaveBeenCalledWith('a')
  fireEvent.click(screen.getByRole('button', { name: 'Autorimessa' }))
  expect(screen.getByText('Box 1 · box auto')).toBeInTheDocument()
})
