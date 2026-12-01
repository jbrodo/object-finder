import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { ObjectDetail } from './ObjectDetail'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it('scarica le foto private con il token e libera gli URL temporanei', async () => {
  const create = vi.fn(() => 'blob:photo')
  const revoke = vi.fn()
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }))
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.includes('/object_photos?')) return new Response(JSON.stringify([{ id: 'photo', storage_path: 'p/o/a b.jpg' }]), { headers: { 'content-range': '0-0/1' } })
    if (url.includes('/locations?')) return new Response('[]', { headers: { 'content-range': '*/0' } })
    expect(url).toContain('/p/o/a%20b.jpg')
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer token')
    return new Response(new Blob(['photo'], { type: 'image/jpeg' }))
  })
  vi.stubGlobal('fetch', fetchMock)
  const view = render(<ObjectDetail object={{ id: 'o', name: 'Trapano', category: null, status: 'active', place_id: null, place: null, notes: null, loaned_to: null }} places={[]} config={{ url: 'https://test.example', key: 'sb_publishable_test' }} token="token" onBack={() => {}} onExpired={() => {}} />)
  expect(await screen.findByAltText('Trapano, foto 1')).toHaveAttribute('src', 'blob:photo')
  view.unmount()
  await waitFor(() => expect(revoke).toHaveBeenCalledWith('blob:photo'))
})
