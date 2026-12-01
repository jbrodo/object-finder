import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ApiError, createApi, type Session } from './lib/api'
import { readConfig } from './lib/config'
import { clearSession, loadSession, saveSession } from './lib/session'
import { ProjectWorkspace } from './ProjectWorkspace'
import { canLeave } from './lib/leaveGuard'
import { ProjectForm } from './settings/ProjectForm'

type Project = { id: string; name: string; description?: string }
const config = readConfig(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY)

export function App() {
  const token = useRef<string | null>(null)
  const generation = useRef(0)
  const [session, setSession] = useState<Session | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [projectId, setProjectId] = useState('')
  const [creatingProject, setCreatingProject] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const expireSession = useCallback(() => {
    generation.current++; token.current = null
    if (config) clearSession(config.url)
    setSession(null); setProjects([]); setProjectId(''); setCreatingProject(false); setError('Sessione scaduta. Accedi di nuovo.')
  }, [])

  useEffect(() => {
    if (!config) return
    const saved = loadSession(config.url)
    if (!saved) return
    const generationRef = generation
    const requestId = ++generation.current
    token.current = saved.access_token
    const api = createApi(config, () => token.current)
    // Validate the stored token and retrieve the authoritative user before showing data.
    api.request<Session['user']>('/auth/v1/user').then(async user => {
      if (requestId !== generation.current) return
      if (!user?.id || user.id !== saved.user.id) throw new ApiError('Sessione scaduta. Accedi di nuovo.', 401)
      setSession({ ...saved, user }); setBusy(true)
      const data = await api.allRows<Project>('projects', { select: 'id,name,description', order: 'name.asc,id.asc' })
      if (requestId === generation.current) { setProjects(data); setProjectId(data[0]?.id ?? '') }
    }).catch(reason => {
      if (requestId !== generation.current) return
      if (reason instanceof ApiError && reason.status === 401) {
        token.current = null; clearSession(config!.url); setSession(null); setError('Sessione scaduta. Accedi di nuovo.')
      } else setError('Impossibile ripristinare la sessione. Controlla la connessione e ricarica la pagina.')
    }).finally(() => { if (requestId === generation.current) setBusy(false) })
    return () => { generationRef.current++ }
  }, [])

  useEffect(() => {
    if (!session || !config) return
    const delay = Math.max(0, session.expires_at * 1000 - Date.now())
    const timer = window.setTimeout(() => {
      expireSession()
    }, Math.min(delay, 2_147_483_647))
    return () => window.clearTimeout(timer)
  }, [session, expireSession])

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!config) { setError('La connessione non è configurata. Contatta chi gestisce l’app.'); return }
    const api = createApi(config, () => token.current)
    const requestId = ++generation.current
    setBusy(true); setError(''); setNotice('')
    try {
      const current = await api.signIn(email, password)
      if (requestId !== generation.current) return
      token.current = current.access_token
      saveSession(current, config.url)
      setSession(current); setPassword('')
      try { await api.acceptInvites() } catch { /* L'invito sarà riprovato al prossimo accesso. */ }
      const data = await api.allRows<Project>('projects', { select: 'id,name,description', order: 'name.asc,id.asc' })
      if (requestId !== generation.current) return
      setProjects(data); setProjectId(data[0]?.id ?? '')
    } catch (reason) {
      if (requestId === generation.current) {
        if (token.current) { token.current = null; clearSession(config!.url); setSession(null) }
        setError(reason instanceof Error ? reason.message : 'Accesso non riuscito. Riprova.')
      }
    } finally { if (requestId === generation.current) setBusy(false) }
  }

  async function signOut() {
    if (!config || !token.current) return
    if (!canLeave()) return
    const oldToken = token.current
    generation.current++
    clearSession(config.url)
    token.current = null; setSession(null); setProjects([]); setProjectId(''); setCreatingProject(false); setBusy(false); setError('')
    try { await createApi(config!, () => oldToken).signOut() }
    catch { setNotice('Sei uscito da questa pagina. Non è stato possibile terminare la sessione sul server.') }
  }

  if (!session) return <div className="app-frame">
    <header className="topbar"><a className="brand" href="./">Object Finder</a><span>Area web</span></header>
    <main className="login-layout">
      <section className="login-intro"><h1>Le informazioni che contano, a portata di mano.</h1><p>Consulta oggetti e consumi d’acqua insieme alle persone del tuo progetto.</p></section>
      <form className="login-form" onSubmit={signIn}>
        <h2>Accedi</h2><p>Usa lo stesso account di Object Finder.</p>
        <label htmlFor="email">Email</label><input id="email" type="email" autoComplete="username" required value={email} onChange={event => setEmail(event.target.value)} />
        <label htmlFor="password">Password</label><input id="password" type="password" autoComplete="current-password" required value={password} onChange={event => setPassword(event.target.value)} />
        {error && <p className="error" role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
        <button className="button primary" type="submit" disabled={busy}>{busy ? 'Accesso in corso…' : 'Accedi'}</button>
        <p className="form-note">La sessione termina alla scadenza o chiudendo la pagina.</p>
      </form>
    </main>
  </div>

  return <div className="app-frame">
    <header className="topbar"><a className="brand" href="./">Object Finder</a><div className="account"><span>{session.user.email}</span><button className="button secondary" onClick={signOut}>Esci</button></div></header>
    <div className="workspace">
      <aside className="sidebar"><label htmlFor="project">Progetto</label><select id="project" value={projectId} onChange={event => { if ((!creatingProject && event.target.value === projectId) || canLeave()) { setProjectId(event.target.value); setCreatingProject(false) } }} disabled={busy || !projects.length}>{projects.length ? projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>) : <option value="">{busy ? 'Caricamento…' : 'Nessun progetto'}</option>}</select><button className="button secondary" onClick={() => { if (!creatingProject && canLeave()) setCreatingProject(true) }}>Nuovo progetto</button></aside>
      <main className="workspace-main">{creatingProject && config ? <ProjectForm config={config} token={session.access_token} userId={session.user.id} onExpired={expireSession} onCancel={() => setCreatingProject(false)} onSaved={project => { setProjects(current => [...current.filter(item => item.id !== project.id), project].sort((a, b) => a.name.localeCompare(b.name))); setProjectId(project.id); setCreatingProject(false) }} /> : <><h1>{projects.find(project => project.id === projectId)?.name ?? (busy ? 'Caricamento dei progetti…' : 'Nessun progetto')}</h1>{error && <p role="alert">{error}</p>}{projectId && config && <ProjectWorkspace key={projectId} config={config} token={session.access_token} projectId={projectId} projectName={projects.find(project => project.id === projectId)?.name} projectDescription={projects.find(project => project.id === projectId)?.description} userId={session.user.id} onExpired={expireSession} onProjectSaved={updated => setProjects(current => current.map(project => project.id === updated.id ? updated : project))} />}<section className="migration-note"><h2>Migrazione in corso</h2><p>Alcune funzioni sono ancora in migrazione.</p></section></>}</main>
    </div>
  </div>
}
