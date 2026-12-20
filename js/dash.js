/* Solar Match — shared dashboard shell, messaging, helpers */

const userName = (id) => { const u = DB.find('users', id); return u ? (u.role === 'seller' ? u.company.name : u.name) : 'A Solar Match user'; };
const typeName = (t) => (SYSTEM_TYPES[t] || {}).name || t;
const STATUS_PILL = {
  open: 'sun', quoted: 'blue', closed: 'green', pending: 'sun', accepted: 'green', declined: 'red',
  New: 'sun', 'Site survey': 'blue', Installing: 'blue', Completed: 'green', Cancelled: 'red',
};
const pill = (s) => `<span class="pill ${STATUS_PILL[s] || ''}">${esc(String(s)[0].toUpperCase() + String(s).slice(1))}</span>`;

function specText(p) {
  const s = p.spec || {};
  const bits = [];
  if (s.watt) bits.push(s.watt + ' W');
  if (s.kw) bits.push(s.kw + ' kW');
  if (s.panels) bits.push(s.panels + ' panels');
  if (s.kwh || s.batteryKwh) bits.push((s.kwh || s.batteryKwh) + ' kWh storage');
  if (s.efficiency) bits.push(s.efficiency + '% efficiency');
  if (s.details) bits.push(s.details);
  return bits.join(' · ') || '—';
}

/** Show a loading spinner while the first data arrives. */
function dashLoading() {
  $('#dash').innerHTML = '<div class="loading" style="grid-column:1/-1"><div class="spinner"></div>Loading your dashboard…</div>';
}

/**
 * Builds the sidebar + main area and does hash routing.
 * sections: [{id, label, icon, count?: () => number, render: (main) => void, live?: (main) => void}]
 */
function Dashboard({ user, sections, accent }) {
  const root = $('#dash');
  const displayName = () => { const u = Auth.user(); return u.role === 'seller' ? u.company.name : u.name; };
  root.innerHTML = `
    <aside class="dash-side">
      <div class="dash-user">
        <div class="avatar ${accent || ''}" id="dash-avatar"></div>
        <div><b id="dash-name"></b><span class="small muted">${user.role === 'seller' ? 'Seller account' : 'Buyer account'}</span></div>
      </div>
      <nav class="dash-nav" id="dash-nav"></nav>
      <div class="divider"></div>
      <button class="btn btn-ghost btn-sm btn-block" id="dash-logout">Log out</button>
    </aside>
    <div>
      <div class="mobile-dash-nav"><select id="dash-select" aria-label="Dashboard section"></select></div>
      <main class="dash-main" id="dash-main"></main>
    </div>`;
  $('#dash-logout').onclick = () => Auth.logout();

  const api = {
    current: null,
    go(id) { if (location.hash !== '#' + id) location.hash = id; else api.render(); },
    nav() {
      $('#dash-avatar').textContent = initials(displayName());
      $('#dash-name').textContent = displayName();
      $('#dash-nav').innerHTML = sections.map((s) => {
        const c = s.count ? s.count() : 0;
        return `<button data-id="${s.id}" class="${api.current === s.id ? 'active' : ''}"><span>${s.icon}</span>${s.label}${c ? `<span class="count">${c}</span>` : ''}</button>`;
      }).join('');
      $('#dash-select').innerHTML = sections.map((s) => `<option value="${s.id}" ${api.current === s.id ? 'selected' : ''}>${s.icon} ${s.label}</option>`).join('');
    },
    render(keepScroll) {
      const id = location.hash.slice(1);
      const s = sections.find((x) => x.id === id) || sections[0];
      const y = window.scrollY;
      api.current = s.id;
      api.nav();
      // swap in a fresh <main> so listeners from the previous section don't pile up
      const old = $('#dash-main'), main = old.cloneNode(false);
      old.replaceWith(main);
      window._chatDraw = null;
      s.render(main);
      window.scrollTo({ top: keepScroll === true ? y : 0 });
    },
    /** Redraw the current section after data changed (keeps the scroll position). */
    refresh() { api.render(true); },
  };
  $('#dash-nav').onclick = (e) => { const b = e.target.closest('button'); if (b) api.go(b.dataset.id); };
  $('#dash-select').onchange = (e) => api.go(e.target.value);
  window.addEventListener('hashchange', () => api.render());
  api.render();

  // Pick up new requests, quotations and messages from other people every 20 s.
  // Only redraws when nobody is typing and no dialog is open, so nothing gets lost.
  let lastSig = JSON.stringify(DB._d);
  setInterval(async () => {
    if (document.hidden || API.busy) return;
    try { await DB.sync(); } catch { return; }
    if (!Auth.user()) { location.href = 'auth.html?mode=login'; return; }
    const sig = JSON.stringify(DB._d);
    if (sig === lastSig) return;
    lastSig = sig;
    api.nav();
    if (window._chatDraw && $('#chat-msgs')) { window._chatDraw(); return; }
    const typing = document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (!typing && !$('.modal-bg')) api.refresh();
  }, 20000);
  return api;
}

/* ---------- Messages ---------- */
function conversations(me) {
  const map = new Map();
  DB.get('messages').filter((m) => m.from === me.id || m.to === me.id).sort((a, b) => a.createdAt - b.createdAt)
    .forEach((m) => { const other = m.from === me.id ? m.to : m.from; map.set(other, m); });
  return [...map.entries()].sort((a, b) => b[1].createdAt - a[1].createdAt).map(([id, last]) => ({ id, last }));
}

function renderChat(main, me, openWith) {
  main.innerHTML = `
    <div class="dash-head"><div><h2>Messages</h2><p class="muted">Talk directly with ${me.role === 'buyer' ? 'sellers' : 'customers'}. New messages appear automatically.</p></div></div>
    <div class="chat">
      <div class="chat-list" id="chat-list"></div>
      <div class="chat-pane">
        <div class="chat-msgs" id="chat-msgs"></div>
        <form class="chat-input" id="chat-form"><input id="chat-text" placeholder="Write a message…" autocomplete="off" maxlength="2000"><button class="btn btn-primary btn-sm">Send</button></form>
      </div>
    </div>`;
  let active = openWith || sessionStorage.getItem('sm_chat_with') || null;
  sessionStorage.removeItem('sm_chat_with');

  const draw = () => {
    const convs = conversations(me);
    if (active && !convs.some((c) => c.id === active)) convs.unshift({ id: active, last: null });
    if (!active && convs.length) active = convs[0].id;
    $('#chat-list').innerHTML = convs.length ? convs.map((c) => `
      <button data-id="${esc(c.id)}" class="${c.id === active ? 'active' : ''}">
        <b>${esc(userName(c.id))}</b><br>
        <span class="small muted">${c.last ? esc(c.last.text.slice(0, 40)) + (c.last.text.length > 40 ? '…' : '') : 'New conversation'}</span>
      </button>`).join('') : '<p class="muted small" style="padding:1rem">No conversations yet.</p>';
    const msgs = DB.get('messages').filter((m) => (m.from === me.id && m.to === active) || (m.to === me.id && m.from === active)).sort((a, b) => a.createdAt - b.createdAt);
    $('#chat-msgs').innerHTML = !active
      ? `<div class="empty" style="margin:auto;border:0"><div class="e-ico">💬</div>${me.role === 'buyer' ? 'Message a seller from “Find sellers” or from a quotation.' : 'Message a customer from a request, lead or order.'}</div>`
      : msgs.length ? msgs.map((m) => `<div class="msg ${m.from === me.id ? 'me' : 'them'}">${esc(m.text)}<time>${timeAgo(m.createdAt)}</time></div>`).join('')
        : `<p class="muted small center" style="margin:auto">Say hello to ${esc(userName(active))} 👋</p>`;
    $('#chat-msgs').scrollTop = 1e6;
    $('#chat-form').classList.toggle('hidden', !active);
  };
  $('#chat-list').onclick = (e) => { const b = e.target.closest('button'); if (b) { active = b.dataset.id; draw(); } };
  $('#chat-form').onsubmit = async (e) => {
    e.preventDefault();
    const input = $('#chat-text'), t = input.value.trim();
    if (!t || !active) return;
    input.value = '';
    const r = await act($('#chat-form button'), 'sendMessage', { to: active, text: t });
    if (!r) input.value = t; // keep it so they can retry
    draw();
    $('#chat-text') && $('#chat-text').focus();
  };
  window._chatDraw = draw;
  draw();
}

const emptyState = (icon, text, btn = '') => `<div class="empty"><div class="e-ico">${icon}</div><p>${text}</p>${btn}</div>`;
