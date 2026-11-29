// Project members and invites, managed through the same RPCs used by the Android app
// (migrations 004, 007, 013): the client never reads auth.users or writes project_members directly.

export const ROLE_LABELS = { owner: 'Proprietario', admin: 'Amministratore', editor: 'Collaboratore', viewer: 'Solo lettura', tracker: 'Tracker' };
export const ASSIGNABLE_ROLES = ['admin', 'editor', 'viewer', 'tracker'];
export const VALID_EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const roleLabel = role => ROLE_LABELS[role] ?? role;

export function inviteMessage(projectName, email, role) {
  return `Ti ho invitato nel progetto «${projectName || 'Object Finder'}» su Object Finder come ${roleLabel(role).toLowerCase()}.\n`
    + `Registrati con questa email: ${email}\n`
    + 'Dopo aver confermato l’indirizzo email, il progetto comparirà al primo accesso. L’invito vale 30 giorni.';
}

export const inviteExpired = (invite, now = Date.now()) => Boolean(invite.expires_at) && Date.parse(invite.expires_at) <= now;

export function memberError(error) {
  if (error?.code === '22023') return 'Indirizzo email non valido o ruolo non assegnabile.';
  if (error?.code === '42501' || error?.status === 403) return 'Solo il proprietario e gli amministratori possono gestire i membri.';
  return 'Operazione non riuscita. Controlla la connessione e riprova.';
}

// Outcome of the `send-invite` Edge Function. When it is not deployed, not configured, or not
// reachable from the browser, the invite still exists: the manager sends the message by hand.
export function emailOutcome(error) {
  if (!error) return { sent: true, text: 'Abbiamo mandato un’email con l’invito.' };
  if (error.status === 429 || error.status === 409) return { sent: false, text: error.detail?.message || 'L’email non è partita.' };
  return { sent: false, text: 'L’email automatica non è disponibile da qui.' };
}

const node = (tag, text, className) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (className) n.className = className; return n; };
const button = (text, className, action) => { const b = node('button', text, `button ${className}`); b.type = 'button'; b.addEventListener('click', action); return b; };
const rpc = (request, name, body) => request(`/rest/v1/rpc/${name}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function roleSelect(selected, label) {
  const select = node('select'); select.setAttribute('aria-label', label);
  for (const role of ASSIGNABLE_ROLES) { const option = node('option', roleLabel(role)); option.value = role; option.selected = role === selected; select.append(option); }
  select.value = selected;
  return select;
}

/**
 * Builds the "Membri" section. `act(fn, done, revert)` runs one change at a time and reports through
 * the shared status line; after a successful change the whole panel is reloaded, so grant tables
 * follow the member list (grants of a removed member are deleted by the foreign key cascade).
 * `fn` may return `{ done, invite }`: the reloaded panel then shows the invite message (`flash`).
 */
export function renderMembers({ request, project, projectName, userId, members, invites, act, say, flash, enabled = [], grants = [] }) {
  const section = node('section', null, 'permission-section members');
  section.append(node('h2', 'Persone'));
  section.append(node('p', 'Il ruolo vale per tutto il progetto. Le funzioni opzionali, come i consumi d’acqua, richiedono anche i permessi più sotto.', 'review-info'));

  const list = node('ul', null, 'member-list');
  for (const member of members) {
    const item = node('li', null, 'member-row'); const who = node('div', null, 'member-who');
    who.append(node('strong', member.email || 'Membro'));
    if (member.user_id === userId) who.append(node('span', ' (tu)'));
    // A role alone shows nothing of the optional features: flag members who cannot see any of them.
    if (enabled.length && !grants.some(g => g.user_id === member.user_id && g.permission === 'view' && enabled.includes(g.feature))) {
      who.append(node('span', 'Non vede ancora nessuna funzione: dagli «Consulta» qui sotto', 'member-warning'));
    }
    item.append(who);
    if (member.role === 'owner' || member.user_id === userId) item.append(node('span', roleLabel(member.role), 'member-role'));
    else {
      const select = roleSelect(member.role, `Ruolo di ${member.email}`);
      select.addEventListener('change', () => act(async () => {
        await rpc(request, 'add_project_member', { p_project: project, p_email: member.email, p_role: select.value });
      }, 'Ruolo aggiornato.', () => { select.value = member.role; }));
      const remove = button('Rimuovi', 'text danger', () => {
        if (!globalThis.confirm(`Rimuovere ${member.email}? Non potrà più vedere il progetto e perderà i suoi permessi.`)) return;
        act(async () => { await rpc(request, 'remove_project_member', { p_project: project, p_user: member.user_id }); }, 'Membro rimosso.');
      });
      remove.setAttribute('aria-label', `Rimuovi ${member.email}`);
      item.append(select, remove);
    }
    list.append(item);
  }
  section.append(list);

  async function sendEmail(email) {
    try {
      await request('/functions/v1/send-invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ project_id: project, email }) });
      return emailOutcome(null);
    } catch (error) { return emailOutcome(error); }
  }
  async function addByEmail(email, role, grantView = false) {
    const outcome = await rpc(request, 'invite_project_member', { p_project: project, p_email: email, p_role: role });
    if (outcome === 'added') {
      const added = `${email} aggiunto come ${roleLabel(role).toLowerCase()}`;
      if (!grantView || !enabled.length) return { done: `${added}.` };
      try {
        const list = await rpc(request, 'list_project_members', { p_project: project });
        const member = Array.isArray(list) && list.find(m => (m.email ?? '').toLowerCase() === email);
        if (!member) throw new Error('member not found');
        const missing = enabled.filter(feature => !grants.some(g => g.user_id === member.user_id && g.feature === feature && g.permission === 'view'));
        if (missing.length) {
          await request('/rest/v1/project_feature_grants', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
            body: JSON.stringify(missing.map(feature => ({ project_id: project, feature, user_id: member.user_id, permission: 'view' }))) });
        }
        return { done: `${added}, con «Consulta» sulle funzioni attive.` };
      } catch { return { done: `${added}. Non è stato possibile dargli «Consulta»: assegnalo qui sotto.` }; }
    }
    if (outcome !== 'invited') throw new Error('unexpected');
    const mail = await sendEmail(email);
    return { done: `${mail.sent ? 'Invito inviato.' : 'Invito creato.'} Quando entrerà nel progetto, assegnagli i permessi qui.`, invite: { email, role, mail } };
  }

  if (invites.length) {
    section.append(node('h3', 'Inviti in attesa'));
    const pending = node('ul', null, 'member-list');
    for (const invite of invites) {
      const item = node('li', null, 'member-row'); const who = node('div', null, 'member-who');
      who.append(node('strong', invite.email), node('span', ` · ${roleLabel(invite.role)}${inviteExpired(invite) ? ' · scaduto' : ''}`));
      // Repeating the invite renews its 30-day validity (migration 013) before the email is sent.
      const resend = button(inviteExpired(invite) ? 'Rinnova' : 'Reinvia', 'text', () => act(() => addByEmail(invite.email, invite.role)));
      resend.setAttribute('aria-label', `Reinvia l’invito a ${invite.email}`);
      const revoke = button('Revoca', 'text danger', () => {
        if (!globalThis.confirm(`Revocare l’invito a ${invite.email}?`)) return;
        act(async () => {
          const deleted = await request(`/rest/v1/project_invites?${new URLSearchParams({ id: `eq.${invite.id}`, project_id: `eq.${project}` })}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
          if (!Array.isArray(deleted) || deleted.length !== 1) throw new Error('not deleted');
        }, 'Invito revocato.');
      });
      revoke.setAttribute('aria-label', `Revoca l’invito a ${invite.email}`);
      item.append(who, resend, revoke); pending.append(item);
    }
    section.append(pending);
  }

  const form = node('form', null, 'member-form'); form.noValidate = true;
  const emailLabel = node('label', 'Email'); const email = node('input'); email.type = 'email'; email.autocomplete = 'off'; email.required = true; emailLabel.append(email);
  const roleLabelNode = node('label', 'Ruolo'); const role = roleSelect('editor', 'Ruolo del nuovo membro'); roleLabelNode.append(role);
  const submit = node('button', 'Aggiungi', 'button primary'); submit.type = 'submit';
  const grantLabel = node('label', null, 'member-grant'); const grantView = node('input'); grantView.type = 'checkbox'; grantView.checked = true;
  grantLabel.append(grantView, node('span', 'Dagli subito «Consulta» sulle funzioni attive (solo se ha già un account)'));
  form.append(node('p', 'Se la persona non ha ancora un account, l’invito vale quando si registra con questa email e la conferma.', 'review-info'), emailLabel, roleLabelNode, ...(enabled.length ? [grantLabel] : []), submit);
  form.addEventListener('submit', event => {
    event.preventDefault?.();
    const address = email.value.trim().toLowerCase();
    if (!VALID_EMAIL.test(address)) return say('Scrivi un indirizzo email valido.');
    if (members.some(m => (m.email ?? '').toLowerCase() === address)) return say(`${address} è già membro: cambia il ruolo dall’elenco.`);
    return act(() => addByEmail(address, role.value, grantView.checked));
  });
  // Adding someone is occasional: the form waits behind a disclosure, open when the project has no one else.
  const adding = node('details', null, 'member-add'); adding.open = members.length <= 1;
  adding.append(node('summary', 'Aggiungi un membro'), form); section.append(adding);

  if (flash?.invite) {
    const { email: to, role: as, mail } = flash.invite, message = inviteMessage(projectName, to, as);
    const box = node('div', null, 'invite-result'); box.setAttribute('role', 'status');
    const copy = button('Copia messaggio', 'outlined', async () => {
      try { await globalThis.navigator.clipboard.writeText(message); copy.textContent = 'Copiato'; } catch { copy.textContent = 'Selezionalo e copialo a mano'; }
    });
    box.append(node('p', `${to} non ha ancora un account. ${mail.sent ? `${mail.text} Puoi anche mandargli questo messaggio:` : `${mail.text} Mandagli tu questo messaggio:`}`),
      node('pre', message, 'invite-message'), copy);
    section.append(box);
  }
  return section;
}
