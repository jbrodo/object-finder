import { crumbs } from './domain.js';
import { renderMembers, memberError, roleLabel } from './members.js';

const node = (tag, text) => { const n = document.createElement(tag); if (text != null) n.textContent = text; return n; };
const labels = { water: 'Consumi d’acqua', inventory_analytics: 'Analisi inventario' };
const actions = { view: 'Consulta', import: 'Importa', edit: 'Modifica', manage: 'Gestisce' };
// Permissions each feature actually checks (RLS in migrations 018–023), with what they allow.
export const FEATURE_ACTIONS = {
  water: [['view', 'vede i consumi'], ['import', 'carica file Excel e crea bozze'], ['edit', 'conferma le bozze e gestisce gli appartamenti'], ['manage', 'elimina appartamenti e consumi registrati']],
  inventory_analytics: [['view', 'vede l’analisi inventario']],
};

export function createPermissions({ root, request, allRows, context, close }) {
  let epoch = 0, busy = false;
  const button = (text, action) => { const b = node('button', text); b.type = 'button'; b.className = 'button text'; b.addEventListener('click', action); return b; };
  async function open(flash) {
    const current = ++epoch, { projectId: project, projectName, userId } = context();
    root.replaceChildren(); root.append(crumbs([{ label: projectName }, { label: context().backLabel ?? 'Indietro', action: () => { if (!busy) { epoch++; close(); } } }, { label: 'Membri e permessi' }]));
    root.append(node('h1', 'Membri e permessi'));
    const intro = node('p', 'Prima le persone del progetto e il loro ruolo, poi le funzioni e cosa può fare ognuno. I permessi delle funzioni valgono per tutti, anche per il proprietario: spunta anche i tuoi.'); intro.className = 'review-lead'; root.append(intro);
    const status = node('p', flash?.done ?? 'Caricamento dei membri…'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); root.append(status);
    try {
      const [members, features, grants, invites] = await Promise.all([
        request('/rest/v1/rpc/list_project_members', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_project: project }) }),
        allRows('project_features', { project_id: `eq.${project}`, select: 'feature,enabled', order: 'feature.asc' }),
        allRows('project_feature_grants', { project_id: `eq.${project}`, select: 'feature,user_id,permission', order: 'user_id.asc,feature.asc,permission.asc' }),
        allRows('project_invites', { project_id: `eq.${project}`, accepted_at: 'is.null', select: 'id,email,role,created_at,expires_at', order: 'created_at.desc' }),
      ]);
      if (current !== epoch) return;
      if (!Array.isArray(members)) throw new Error();
      status.textContent = flash?.done ?? '';
      // One member change at a time; on success the panel reloads so every table matches the server.
      const act = async (change, done, revert) => {
        if (busy) { revert?.(); return; }
        busy = true; root.setAttribute('aria-busy', 'true'); status.textContent = 'Salvataggio…';
        let outcome;
        try { outcome = await change(); } catch (error) { revert?.(); if (current === epoch) status.textContent = memberError(error); return; }
        finally { busy = false; root.removeAttribute('aria-busy'); }
        if (current === epoch) await open({ done: outcome?.done ?? done, invite: outcome?.invite });
      };
      const say = message => { status.textContent = message; };
      const enabled = features.filter(f => f.enabled && FEATURE_ACTIONS[f.feature]).map(f => f.feature);
      root.append(renderMembers({ request, project, projectName, userId, members, invites, act, say, flash, enabled, grants }));
      const featuresTitle = node('h2', 'Funzioni e permessi'); featuresTitle.className = 'permissions-group-title'; root.append(featuresTitle);
      for (const [feature, title] of Object.entries(labels)) {
        const section = node('section'); section.className = 'permission-section'; section.append(node('h3', title));
        // Feedback for this section's controls stays next to them.
        const local = node('p'); local.className = 'permission-status'; local.setAttribute('role', 'status'); local.setAttribute('aria-live', 'polite');
        const toggleLabel = node('label'); toggleLabel.className = 'permission-toggle'; const toggle = node('input'); toggle.type = 'checkbox';
        toggle.checked = features.some(f => f.feature === feature && f.enabled); toggleLabel.append(toggle, document.createTextNode(' Funzione attiva nel progetto')); section.append(toggleLabel);
        toggle.addEventListener('change', async () => {
          if (busy) { toggle.checked = !toggle.checked; return; } busy = true; toggle.disabled = true; local.textContent = 'Salvataggio…';
          try {
            await request('/rest/v1/project_features?on_conflict=project_id%2Cfeature', { method: 'POST',
              headers: { 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=representation' },
              body: JSON.stringify({ project_id: project, feature, enabled: toggle.checked }) });
            local.textContent = 'Funzione aggiornata.';
          } catch { toggle.checked = !toggle.checked; local.textContent = 'Impossibile aggiornare la funzione. Riprova.'; }
          finally { busy = false; toggle.disabled = false; }
        });
        const tableWrap = node('div'); tableWrap.className = 'table-wrap'; const table = node('table'); table.className = 'permission-table';
        const head = node('thead'), tr = node('tr');
        const featureActions = FEATURE_ACTIONS[feature].map(([action]) => [action, actions[action]]);
        // Each permission says what it allows right under its name.
        const meaning = Object.fromEntries(FEATURE_ACTIONS[feature]);
        for (const [action, name] of [[null, 'Membro'], ...featureActions]) {
          const th = node('th', name); th.scope = 'col';
          if (action) { const what = node('small', meaning[action]); what.className = 'permission-what'; th.append(what); }
          tr.append(th);
        }
        head.append(tr); table.append(head); const body = node('tbody');
        for (const member of members) {
          const row = node('tr'); const who = node('td', `${member.email || 'Membro'} · ${roleLabel(member.role)}`); who.className = 'permission-member'; row.append(who);
          for (const [action, actionLabel] of featureActions) {
            // The visible name is for the stacked mobile layout, where the column headers are hidden.
            const td = node('td'), cell = node('label'), check = node('input'); check.type = 'checkbox'; cell.className = 'permission-cell';
            const name = node('span', actionLabel); name.className = 'permission-name';
            check.setAttribute('aria-label', `${actionLabel}: ${member.email || 'membro'} · ${title}`);
            check.checked = grants.some(g => g.feature === feature && g.user_id === member.user_id && g.permission === action);
            check.addEventListener('change', async () => {
              if (busy) { check.checked = !check.checked; return; } busy = true; check.disabled = true; local.textContent = 'Salvataggio…';
              try {
                const filters = new URLSearchParams({ project_id: `eq.${project}`, feature: `eq.${feature}`, user_id: `eq.${member.user_id}`, permission: `eq.${action}` });
                const response = check.checked
                  ? await request('/rest/v1/project_feature_grants', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ project_id: project, feature, user_id: member.user_id, permission: action }) })
                  : await request(`/rest/v1/project_feature_grants?${filters}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
                if (!Array.isArray(response) || response.length !== 1) throw new Error();
                local.textContent = `${actionLabel} ${check.checked ? 'concesso a' : 'tolto a'} ${member.email || 'membro'}.`;
              } catch { check.checked = !check.checked; local.textContent = 'Impossibile aggiornare il permesso. Riprova.'; }
              finally { busy = false; check.disabled = false; }
            });
            cell.append(check, name); td.append(cell); row.append(td);
          }
          body.append(row);
        }
        table.append(body); tableWrap.append(table); section.append(tableWrap);
        // Everyone can be given "Consulta" in one step; the other permissions stay one by one.
        const missing = members.filter(member => !grants.some(g => g.feature === feature && g.user_id === member.user_id && g.permission === 'view'));
        if (toggle.checked && missing.length) {
          const all = button(`Dai «Consulta» a tutti (${missing.length} ${missing.length === 1 ? 'membro' : 'membri'})`, () => act(async () => {
            await request('/rest/v1/project_feature_grants', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
              body: JSON.stringify(missing.map(member => ({ project_id: project, feature, user_id: member.user_id, permission: 'view' }))) });
          }, `«Consulta» dato a ${missing.length} ${missing.length === 1 ? 'membro' : 'membri'} per ${title.toLowerCase()}.`));
          all.className = 'button outlined permission-all'; section.append(all);
        }
        section.append(local); root.append(section);
      }
    } catch { if (current === epoch) status.textContent = 'Impossibile caricare i permessi. Torna indietro e riprova.'; }
  }
  return { open, isBusy: () => busy, invalidate() { epoch++; root.replaceChildren(); } };
}
