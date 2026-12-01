import { useEffect, useRef } from 'react'
import { ApiError, createApi } from '../lib/api'
import { registerLeaveGuard } from '../lib/leaveGuard'
import type { PublicConfig } from '../lib/config'
import 'leaflet/dist/leaflet.css'
// @ts-expect-error Reuse the current management panels while they are converted to React.
import { createPermissions } from '../../../web/permissions.js'
// @ts-expect-error Reuse the current building editor, including its map and model controls.
import { createBuildings } from '../../../web/buildings.js'

type Props = { kind: 'permissions' | 'buildings'; config: PublicConfig; token: string; projectId: string; projectName: string; userId: string; onClose: () => void; onExpired: () => void }
export function LegacySettings({ kind, config, token, projectId, projectName, userId, onClose, onExpired }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose); const expiredRef = useRef(onExpired)
  useEffect(() => { closeRef.current = onClose; expiredRef.current = onExpired }, [onClose, onExpired])
  useEffect(() => {
    if (!root.current) return
    const api = createApi(config, () => token)
    async function request(path: string, options?: RequestInit) {
      try { return await api.request(path, options) } catch (reason) { if (reason instanceof ApiError && reason.status === 401) expiredRef.current(); throw reason }
    }
    async function allRows(table: string, filters: Record<string, string>) {
      try { return await api.allRows(table, filters) } catch (reason) { if (reason instanceof ApiError && reason.status === 401) expiredRef.current(); throw reason }
    }
    const args = { root: root.current, context: () => ({ projectId, projectName, userId, backLabel: 'Torna al progetto' }), request, allRows, close: () => closeRef.current() }
    const manager = (kind === 'permissions' ? createPermissions(args) : createBuildings(args)) as { open: () => Promise<void>; isBusy: () => boolean; invalidate: () => void }
    const unregister = registerLeaveGuard(() => manager.isBusy() ? 'busy' : null)
    void manager.open()
    return () => { unregister(); manager.invalidate() }
  }, [kind, config, token, projectId, projectName, userId])
  return <section className="legacy-settings" ref={root} aria-label={kind === 'permissions' ? 'Membri e permessi' : 'Condomini'} />
}
