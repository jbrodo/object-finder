export function canViewWater(features, grants, projectId, userId) {
  return features.some(f => f.project_id === projectId && f.feature === 'water' && f.enabled === true)
    && grants.some(g => g.project_id === projectId && g.user_id === userId && g.feature === 'water' && g.permission === 'view');
}

export function isPublicKey(key) {
  if (!key || key.startsWith('YOUR_') || key.startsWith('sb_secret_')) return false;
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      if (JSON.parse(atob(payload)).role === 'service_role') return false;
    } catch { return false; }
  }
  return true;
}

export function formatDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '—';
}

export function formatAmount(value) {
  const numeric = Number(value);
  return value !== null && value !== undefined && value !== '' && Number.isFinite(numeric)
    ? new Intl.NumberFormat('it-IT', { maximumFractionDigits: 3 }).format(numeric) : '—';
}

// "25-26 - AFS!F2" → "Foglio «25-26 - AFS» · cella F2"; other references (OCR) are shown as they are.
export function sourceRef(ref) {
  const match = /^(.+)!([A-Z]{1,3}\d+)$/.exec(ref ?? '');
  return match ? `Foglio «${match[1]}» · cella ${match[2]}` : (ref ?? '');
}

// The building's latest period at a glance: totals per water type and which apartments have no
// value yet. Sums use thousandths of m³ to avoid floating-point drift.
export function seasonSummary(rows, units) {
  if (!rows.length) return null;
  const latest = rows.reduce((best, row) => (row.period_end > best.period_end || (row.period_end === best.period_end && row.period_start < best.period_start) ? row : best));
  const inPeriod = rows.filter(row => row.period_start === latest.period_start && row.period_end === latest.period_end);
  const total = kind => inPeriod.filter(row => row.kind === kind).reduce((sum, row) => sum + Math.round(Number(row.amount) * 1000), 0) / 1000;
  const covered = new Set(inPeriod.map(row => row.unit_id));
  const missing = units.filter(unit => !covered.has(unit.id))
    .map(unit => [unit.section, unit.label].filter(Boolean).join(' · '))
    .sort((a, b) => a.localeCompare(b, 'it', { numeric: true }));
  return { start: latest.period_start, end: latest.period_end, cold: total('cold'), hot: total('hot'),
    hasCold: inPeriod.some(row => row.kind === 'cold'), hasHot: inPeriod.some(row => row.kind === 'hot'),
    covered: units.filter(unit => covered.has(unit.id)).length, units: units.length, missing };
}

// Table order: by apartment (natural order), period or amount; ties keep the most recent period first.
export function sortRows(rows, units, { key = 'period', dir = 'desc' } = {}) {
  const name = new Map(units.map(unit => [unit.id, [unit.section, unit.label].filter(Boolean).join(' · ')]));
  const compare = {
    unit: (a, b) => (name.get(a.unit_id) ?? '').localeCompare(name.get(b.unit_id) ?? '', 'it', { numeric: true }),
    period: (a, b) => a.period_end.localeCompare(b.period_end) || a.period_start.localeCompare(b.period_start),
    amount: (a, b) => Number(a.amount) - Number(b.amount),
  }[key];
  const sign = dir === 'asc' ? 1 : -1;
  return rows.slice().sort((a, b) => sign * compare(a, b) || b.period_end.localeCompare(a.period_end));
}
