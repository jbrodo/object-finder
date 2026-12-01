export type Feature = { project_id: string; feature: string; enabled: boolean }
export type Grant = { project_id: string; user_id: string; feature: string; permission: string }
export function canViewWater(features: Feature[], grants: Grant[], projectId: string, userId: string): boolean {
  return features.some(feature => feature.project_id === projectId && feature.feature === 'water' && feature.enabled === true)
    && grants.some(grant => grant.project_id === projectId && grant.user_id === userId && grant.feature === 'water' && grant.permission === 'view')
}
