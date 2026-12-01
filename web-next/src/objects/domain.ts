export type Place = { id: string; name: string; parent_id: string | null }
export type InventoryObject = { id: string; name: string; category: string | null; status: string; place_id: string | null; place: string | null; notes: string | null; loaned_to: string | null; latitude?: number | null; longitude?: number | null; accuracy_meters?: number | null; loan_due?: string | null; loaned_at?: string | null; last_seen_at?: string | null; location_source?: string | null }
export type Filters = { text: string; place: string; category: string; archived: boolean }
export function hasCoordinates(object: InventoryObject): object is InventoryObject & { latitude: number; longitude: number } {
  return typeof object.latitude === 'number' && Number.isFinite(object.latitude) && Math.abs(object.latitude) <= 90
    && typeof object.longitude === 'number' && Number.isFinite(object.longitude) && Math.abs(object.longitude) <= 180
}

export function placePath(id: string | null, places: Place[]): string {
  const path: string[] = [], seen = new Set<string>()
  let current = id
  while (current && !seen.has(current)) {
    seen.add(current)
    const place = places.find(item => item.id === current)
    if (!place) break
    path.unshift(place.name); current = place.parent_id
  }
  return path.join(' › ')
}
export function filterObjects(objects: InventoryObject[], places: Place[], filters: Filters): InventoryObject[] {
  const descendants = new Set<string>()
  if (filters.place) {
    const queue = [filters.place]
    while (queue.length) {
      const id = queue.pop()!
      if (descendants.has(id)) continue
      descendants.add(id)
      queue.push(...places.filter(place => place.parent_id === id).map(place => place.id))
    }
  }
  const text = filters.text.trim().toLocaleLowerCase('it')
  return objects.filter(object => (filters.archived || object.status !== 'archived')
    && (!filters.place || (!!object.place_id && descendants.has(object.place_id)))
    && (!filters.category || object.category === filters.category)
    && (!text || [object.name, object.notes, object.place, object.category, object.loaned_to, placePath(object.place_id, places)].some(value => (value ?? '').toLocaleLowerCase('it').includes(text))))
}
