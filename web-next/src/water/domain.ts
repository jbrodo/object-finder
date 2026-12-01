export type WaterUnit = { id: string; label: string; section: string | null }
export type WaterValue = { unit_id: string; kind: string; period_start: string; period_end: string; amount: number | string | null }
export type SortKey = 'unit' | 'period' | 'amount'
export type SortDirection = 'asc' | 'desc'

export function seasonSummary(rows: WaterValue[], units: WaterUnit[]) {
  if (!rows.length) return null
  const latest = rows.reduce((best, row) => row.period_end > best.period_end || (row.period_end === best.period_end && row.period_start < best.period_start) ? row : best)
  const current = rows.filter(row => row.period_start === latest.period_start && row.period_end === latest.period_end)
  const total = (data: WaterValue[], kind: string) => {
    const values = data.filter(row => row.kind === kind)
    return values.length ? values.reduce((sum, row) => sum + Math.round(Number(row.amount) * 1000), 0) / 1000 : null
  }
  const previousDate = (date: string) => `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`
  const earlier = rows.filter(row => row.period_start === previousDate(latest.period_start) && row.period_end === previousDate(latest.period_end))
  const previous = earlier.length ? { start: earlier[0].period_start, end: earlier[0].period_end, cold: total(earlier, 'cold'), hot: total(earlier, 'hot') } : null
  const covered = new Set(current.map(row => row.unit_id))
  return { start: latest.period_start, end: latest.period_end, cold: total(current, 'cold'), hot: total(current, 'hot'), covered: units.filter(unit => covered.has(unit.id)).length, total: units.length, missing: units.filter(unit => !covered.has(unit.id)).map(unit => [unit.section, unit.label].filter(Boolean).join(' · ')).sort((a, b) => a.localeCompare(b, 'it', { numeric: true })), previous }
}

export function changeText(current: number | null, previous: number | null): string | null {
  if (current === null || previous === null || !Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null
  const percent = Math.round((current - previous) / previous * 100)
  return percent === 0 ? 'come' : `${Math.abs(percent)}% in ${percent > 0 ? 'più' : 'meno'}`
}

export function sortRows<T extends WaterValue>(rows: T[], units: WaterUnit[], key: SortKey, direction: SortDirection): T[] {
  const names = new Map(units.map(unit => [unit.id, [unit.section, unit.label].filter(Boolean).join(' · ')]))
  const compare = (a: T, b: T) => key === 'unit' ? (names.get(a.unit_id) ?? '').localeCompare(names.get(b.unit_id) ?? '', 'it', { numeric: true }) : key === 'amount' ? Number(a.amount) - Number(b.amount) : a.period_end.localeCompare(b.period_end) || a.period_start.localeCompare(b.period_start)
  return rows.slice().sort((a, b) => (direction === 'asc' ? 1 : -1) * compare(a, b) || b.period_end.localeCompare(a.period_end))
}
