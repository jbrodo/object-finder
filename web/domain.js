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

export function formatAmount(value, { minimumFractionDigits = 0 } = {}) {
  const numeric = Number(value);
  return value !== null && value !== undefined && value !== '' && Number.isFinite(numeric)
    ? new Intl.NumberFormat('it-IT', { minimumFractionDigits, maximumFractionDigits: 3 }).format(numeric) : '—';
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
  // The same period one year earlier, when it was recorded, for a like-for-like comparison.
  const yearBefore = date => `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;
  const before = rows.filter(row => row.period_start === yearBefore(latest.period_start) && row.period_end === yearBefore(latest.period_end));
  const sum = (list, kind) => list.filter(row => row.kind === kind).reduce((acc, row) => acc + Math.round(Number(row.amount) * 1000), 0) / 1000;
  const previous = before.length ? { start: before[0].period_start, end: before[0].period_end, cold: sum(before, 'cold'), hot: sum(before, 'hot'),
    hasCold: before.some(row => row.kind === 'cold'), hasHot: before.some(row => row.kind === 'hot') } : null;
  return { start: latest.period_start, end: latest.period_end, cold: total('cold'), hot: total('hot'),
    hasCold: inPeriod.some(row => row.kind === 'cold'), hasHot: inPeriod.some(row => row.kind === 'hot'),
    covered: units.filter(unit => covered.has(unit.id)).length, units: units.length, missing, previous };
}

// "12% in più" / "3% in meno" / "come"; null when there is nothing to compare with.
export function changeText(current, previous) {
  if (!Number.isFinite(previous) || previous <= 0 || !Number.isFinite(current)) return null;
  const percent = Math.round((current - previous) / previous * 100);
  return percent === 0 ? 'come' : `${Math.abs(percent)}% in ${percent > 0 ? 'più' : 'meno'}`;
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

// Messages people may read: only the app's own sentences. A network failure or a bug in the code
// (TypeError and other built-in errors) gets a plain sentence instead of the browser's text.
export function userMessage(error, fallback) {
  if (error instanceof TypeError && /fetch|network|load failed/i.test(error.message ?? '')) return 'Connessione non riuscita. Controlla la rete e riprova.';
  if (error?.constructor === Error && typeof error.message === 'string' && error.message.trim()) return error.message;
  return fallback;
}

// A date written out in Italian ("1 ottobre 2025"), shown next to date fields so day and month
// cannot be swapped whatever the browser's language.
export function longDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return '';
  return new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])));
}

export const KIND_LABELS = { cold: 'Fredda (AFS)', hot: 'Calda (ACS)' };
export const KIND_NAMES = { cold: 'Acqua fredda (AFS)', hot: 'Acqua calda (ACS)' };

// The path to a secondary page: the project for context, then the pages above it as links, then
// the current page. Every project page uses it in place of a single back link.
export function crumbs(items) {
  const nav = document.createElement('nav'); nav.className = 'crumbs'; nav.setAttribute('aria-label', 'Percorso');
  const list = document.createElement('ol');
  items.filter(item => item?.label).forEach((item, index, all) => {
    const li = document.createElement('li');
    if (item.action) { const b = document.createElement('button'); b.type = 'button'; b.className = 'button text crumb-link'; b.textContent = item.label; b.addEventListener('click', item.action); li.append(b); }
    else { const span = document.createElement('span'); span.textContent = item.label; span.className = index === all.length - 1 ? 'crumb-current' : 'crumb-context'; if (index === all.length - 1) span.setAttribute('aria-current', 'page'); li.append(span); }
    list.append(li);
  });
  nav.append(list); return nav;
}
