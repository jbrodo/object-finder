import { useEffect, useState } from 'react'
import { ApiError, createApi } from './lib/api'
import type { PublicConfig } from './lib/config'
import { ObjectsView } from './objects/ObjectsView'
import { canViewWater, type Feature, type Grant } from './water/access'
import { WaterView } from './water/WaterView'
import { canLeave } from './lib/leaveGuard'
import { LegacySettings } from './settings/LegacySettings'
import { ProjectForm } from './settings/ProjectForm'

type Props = { config: PublicConfig; token: string; projectId: string; projectName?: string; projectDescription?: string; userId: string; onProjectSaved?: (project: { id: string; name: string; description?: string }) => void; onExpired: () => void }
export function ProjectWorkspace({ config, token, projectId, projectName = '', projectDescription = '', userId, onProjectSaved, onExpired }: Props) {
  const [water, setWater] = useState(false)
  const [canImport, setCanImport] = useState(false)
  const [canEditWater, setCanEditWater] = useState(false)
  const [role, setRole] = useState('')
  const [waterEnabled, setWaterEnabled] = useState(false)
  const [settings, setSettings] = useState<'permissions' | 'buildings' | 'project' | null>(null)
  const [mode, setMode] = useState<'objects' | 'water'>('objects')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    const api = createApi(config, () => token)
    Promise.all([
      api.allRows<Feature>('project_features', { project_id: `eq.${projectId}`, select: 'project_id,feature,enabled', order: 'project_id.asc,feature.asc' }),
      api.allRows<Grant>('project_feature_grants', { project_id: `eq.${projectId}`, user_id: `eq.${userId}`, select: 'project_id,user_id,feature,permission', order: 'project_id.asc,feature.asc,permission.asc' }),
      api.allRows<{ role: string }>('project_members', { project_id: `eq.${projectId}`, user_id: `eq.${userId}`, select: 'role' }),
    ]).then(([features, grants, members]) => {
      if (active) { setRole(members[0]?.role ?? ''); setWaterEnabled(features.some(feature => feature.project_id === projectId && feature.feature === 'water' && feature.enabled)); setWater(canViewWater(features, grants, projectId, userId)); setCanImport(grants.some(grant => grant.project_id === projectId && grant.user_id === userId && grant.feature === 'water' && grant.permission === 'import')); setCanEditWater(grants.some(grant => grant.project_id === projectId && grant.user_id === userId && grant.feature === 'water' && grant.permission === 'edit')); setError('') }
    }).catch(reason => {
      if (!active) return
      if (reason instanceof ApiError && reason.status === 401) onExpired()
      else setError('Impossibile verificare le funzionalità del progetto. Riprova.')
    })
    return () => { active = false }
  }, [config, token, projectId, userId, onExpired, retry])
  if (settings === 'project') return <ProjectForm config={config} token={token} userId={userId} project={{ id: projectId, name: projectName, description: projectDescription }} onExpired={onExpired} onCancel={() => setSettings(null)} onSaved={project => { onProjectSaved?.(project); setSettings(null) }} />
  if (settings) return <LegacySettings kind={settings} config={config} token={token} projectId={projectId} projectName={projectName} userId={userId} onExpired={onExpired} onClose={() => { setSettings(null); setRetry(value => value + 1) }} />
  return <>
    <nav className="project-nav" aria-label="Sezioni del progetto"><button className="button secondary" aria-current={mode === 'objects' ? 'page' : undefined} onClick={() => { if (mode === 'objects' || canLeave()) setMode('objects') }}>Oggetti</button>{water && <button className="button secondary" aria-current={mode === 'water' ? 'page' : undefined} onClick={() => setMode('water')}>Consumi d’acqua</button>}</nav>
    {error && <div role="alert"><p>{error}</p><button className="button secondary" onClick={() => setRetry(value => value + 1)}>Riprova</button></div>}
    {(['owner', 'admin'].includes(role) || (waterEnabled && role === 'editor')) && <details><summary>Impostazioni progetto</summary>{['owner', 'admin'].includes(role) && <><button className="button secondary" onClick={() => { if (canLeave()) setSettings('project') }}>Modifica progetto</button><button className="button secondary" onClick={() => { if (canLeave()) setSettings('permissions') }}>Membri e permessi</button></>}{waterEnabled && ['owner', 'admin', 'editor'].includes(role) && <button className="button secondary" onClick={() => { if (canLeave()) setSettings('buildings') }}>Condomini</button>}</details>}
    {mode === 'objects' ? <ObjectsView config={config} token={token} projectId={projectId} onExpired={onExpired} /> : <WaterView config={config} token={token} projectId={projectId} userId={userId} canImport={canImport} canEdit={canEditWater} onExpired={onExpired} />}
  </>
}
