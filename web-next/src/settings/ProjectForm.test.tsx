import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ProjectForm } from './ProjectForm'
afterEach(() => { cleanup(); vi.unstubAllGlobals() })
it('crea un progetto con proprietario e risposta minimale', async () => {
  const fetchMock = vi.fn(async (...args: [string, RequestInit?]) => { void args; return new Response(null, { status: 201 }) })
  vi.stubGlobal('fetch', fetchMock); const saved = vi.fn()
  render(<ProjectForm config={{ url: 'https://test.example', key: 'key' }} token="token" userId="user" onSaved={saved} onCancel={() => {}} onExpired={() => {}} />)
  fireEvent.change(screen.getByLabelText('Nome'), { target: { value: ' Casa ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Crea progetto' }))
  await waitFor(() => expect(saved).toHaveBeenCalled())
  const [url, options] = fetchMock.mock.calls[0]
  expect(url).toContain('/rest/v1/projects'); expect(options?.headers).toBeInstanceOf(Headers)
  expect(JSON.parse(String(options?.body))).toMatchObject({ owner_id: 'user', name: 'Casa' })
  expect(vi.mocked(fetchMock).mock.calls).toHaveLength(1)
})
it('modifica il progetto selezionato', async () => {
  const fetchMock = vi.fn(async (...args: [string, RequestInit?]) => { void args; return new Response(JSON.stringify([{ id: 'p', name: 'Nuovo', description: '' }])) })
  vi.stubGlobal('fetch', fetchMock); const saved = vi.fn()
  render(<ProjectForm config={{ url: 'https://test.example', key: 'key' }} token="token" userId="user" project={{ id: 'p', name: 'Vecchio' }} onSaved={saved} onCancel={() => {}} onExpired={() => {}} />)
  fireEvent.change(screen.getByLabelText('Nome'), { target: { value: 'Nuovo' } })
  fireEvent.click(screen.getByRole('button', { name: 'Salva progetto' }))
  await waitFor(() => expect(saved).toHaveBeenCalledWith({ id: 'p', name: 'Nuovo', description: '' }))
  expect(fetchMock.mock.calls[0][0]).toContain('id=eq.p'); expect(fetchMock.mock.calls[0][1]?.method).toBe('PATCH')
})
