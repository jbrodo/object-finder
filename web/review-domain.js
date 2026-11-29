export function reviewRow(form) {
  const amount = form.amount.trim();
  if (!form.unit_id) return { error: 'Scegli un appartamento.' };
  if (!['cold', 'hot'].includes(form.kind)) return { error: 'Scegli il tipo di acqua.' };
  const periodError = validPeriod(form.period_start, form.period_end);
  if (periodError) return { error: periodError };
  if (!/^\d+(?:[.,]\d{1,3})?$/.test(amount) || Number(amount.replace(',', '.')) >= 1e9) return { error: 'Inserisci un consumo non negativo con al massimo tre decimali.' };
  return { value: { unit_id: form.unit_id, kind: form.kind, period_start: form.period_start, period_end: form.period_end, amount: amount.replace(',', '.') } };
}

export function canReview(grants, project, user, action) {
  return grants.some(g => g.project_id === project && g.user_id === user && g.feature === 'water' && g.permission === action);
}

export function validPeriod(start, end) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return 'Inserisci entrambe le date del periodo.';
  const validDate = value => { const d = new Date(value + 'T00:00:00Z'); return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === value; };
  if (!validDate(start) || !validDate(end) || start > end) return 'Controlla le date: la fine deve seguire l’inizio.';
  return null;
}

// Rows grouped by the period label read from the source, in first-appearance order. A label such
// as "23/24" does not define dates: the reviewer assigns them once for the whole group.
export function periodGroups(rows) {
  const groups = new Map();
  for (const row of rows) {
    const label = row.source_period_label ?? '';
    if (!groups.has(label)) groups.set(label, { label, rows: [] });
    groups.get(label).rows.push(row);
  }
  return [...groups.values()].map(group => {
    const dated = group.rows.filter(row => row.period_start && row.period_end);
    const ranges = new Set(dated.map(row => `${row.period_start}/${row.period_end}`));
    const [start, end] = ranges.size === 1 ? [...ranges][0].split('/') : ['', ''];
    return { ...group, missing: group.rows.length - dated.length, mixed: ranges.size > 1, start, end };
  });
}
