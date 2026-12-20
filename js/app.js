/* ===========================================================
   Solar Match — shared app code
   - header / footer / theme toggle
   - data layer talking to the Google Sheet backend
   - Egyptian electricity tariff + solar sizing maths
   =========================================================== */

/* ---------- Theme (runs immediately to avoid a flash) ---------- */
(function initTheme() {
  const saved = localStorage.getItem('sm_theme');
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-theme', saved || (prefersDark ? 'dark' : 'light'));
})();

function toggleTheme() {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('sm_theme', next);
}

/* ---------- Helpers ---------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const uid = (p = 'id') => p + '_' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
const fmt = (n, d = 0) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const egp = (n) => 'EGP ' + fmt(Math.round(n));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const timeAgo = (t) => {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return Math.floor(s / 86400) + ' d ago';
};
const stars = (r) => '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r));
const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

function openModal(html, onMount) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><button class="close" aria-label="Close">✕</button>${html}</div>`;
  const close = () => { bg.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  $('.close', bg).onclick = close;
  document.addEventListener('keydown', onKey);
  document.body.appendChild(bg);
  if (onMount) onMount($('.modal', bg), close);
  return close;
}

/* ---------- Constants ---------- */
const GOVERNORATES = ['Cairo', 'Giza', 'Alexandria', 'Qalyubia', 'Sharqia', 'Dakahlia', 'Gharbia', 'Monufia', 'Beheira',
  'Kafr El Sheikh', 'Damietta', 'Port Said', 'Ismailia', 'Suez', 'Faiyum', 'Beni Suef', 'Minya', 'Asyut', 'Sohag',
  'Qena', 'Luxor', 'Aswan', 'Red Sea', 'Matrouh', 'North Sinai', 'South Sinai', 'New Valley'];
const PROPERTY_TYPES = ['Apartment', 'Villa / House', 'Farm', 'Shop / Commercial', 'Factory', 'School / Clinic'];
const SYSTEM_TYPES = {
  ongrid: { name: 'On-grid', costPerKw: 28000, desc: 'Connected to the national grid with a net meter. Lowest cost, no batteries — no power during outages.' },
  hybrid: { name: 'Hybrid', costPerKw: 42000, desc: 'Grid + batteries. Keeps essentials running during outages and load-shedding.' },
  offgrid: { name: 'Off-grid', costPerKw: 48000, desc: 'Fully independent with batteries. Best for farms and remote sites without a grid connection.' },
};

/* ---------- Egyptian residential tariff (EGP / kWh) ----------
   Based on the residential tariff published Aug 2024. Rates change —
   edit them here in one place. */
const TARIFF = {
  t1: 0.68,  // 0–50 kWh
  t2: 0.78,  // 51–100 kWh
  t3: 0.95,  // 0–200 kWh   (once you pass 100 kWh)
  t4: 1.55,  // 201–350 kWh
  t5: 1.95,  // 351–650 kWh
  t6: 2.10,  // flat for every kWh when 651–1000
  t7: 2.23,  // flat for every kWh above 1000
  updated: 'August 2024',
};

/** Monthly bill (EGP) for a given monthly consumption (kWh). Returns {total, parts:[{label,kwh,rate,cost}]} */
function billFromKwh(k) {
  k = Math.max(0, Number(k) || 0);
  const parts = [];
  const add = (label, kwh, rate) => { if (kwh > 0) parts.push({ label, kwh, rate, cost: kwh * rate }); };
  if (k <= 100) {
    add('0–50 kWh', Math.min(k, 50), TARIFF.t1);
    add('51–100 kWh', Math.max(0, k - 50), TARIFF.t2);
  } else if (k <= 650) {
    add('0–200 kWh', Math.min(k, 200), TARIFF.t3);
    add('201–350 kWh', Math.min(Math.max(0, k - 200), 150), TARIFF.t4);
    add('351–650 kWh', Math.max(0, k - 350), TARIFF.t5);
  } else if (k <= 1000) {
    add('All kWh (651–1000 bracket)', k, TARIFF.t6);
  } else {
    add('All kWh (above 1000 bracket)', k, TARIFF.t7);
  }
  return { total: parts.reduce((s, p) => s + p.cost, 0), parts };
}

/** Reverse: estimate monthly kWh from a bill amount (EGP). Bill is monotonic, so binary search. */
function kwhFromBill(egpAmount) {
  let lo = 0, hi = 20000;
  if (billFromKwh(hi).total < egpAmount) return hi;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (billFromKwh(mid).total < egpAmount) lo = mid; else hi = mid;
  }
  return Math.round(hi);
}

/* ---------- Solar sizing ---------- */
const SOLAR = {
  peakSunHours: 5.6,      // Egypt average (Cairo ~5.4, Aswan ~6.5)
  performanceRatio: 0.78, // losses: heat, dust, inverter, wiring
  panelWatt: 550,         // typical mono panel
  m2PerPanel: 2.6,        // incl. spacing
  co2KgPerKwh: 0.45,      // Egypt grid emission factor (approx.)
};

/** Everything a buyer wants to know from a monthly consumption. coverage = 0..1 */
function solarSizing(monthlyKwh, coverage = 1, type = 'ongrid') {
  const target = monthlyKwh * coverage;
  const dailyKwh = target / 30;
  const kw = dailyKwh / (SOLAR.peakSunHours * SOLAR.performanceRatio);
  const systemKw = Math.max(1, Math.ceil(kw * 2) / 2); // round up to 0.5 kW
  const panels = Math.ceil((systemKw * 1000) / SOLAR.panelWatt);
  const realKw = (panels * SOLAR.panelWatt) / 1000;
  const cost = realKw * SYSTEM_TYPES[type].costPerKw;
  const billBefore = billFromKwh(monthlyKwh).total;
  const billAfter = billFromKwh(Math.max(0, monthlyKwh - target)).total;
  const monthlySaving = billBefore - billAfter;
  const yearlyKwh = realKw * SOLAR.peakSunHours * SOLAR.performanceRatio * 365;
  return {
    monthlyKwh, target, dailyKwh, systemKw: realKw, panels,
    roofM2: Math.ceil(panels * SOLAR.m2PerPanel),
    cost, billBefore, billAfter, monthlySaving,
    paybackYears: monthlySaving > 0 ? cost / (monthlySaving * 12) : Infinity,
    yearlyKwh, co2Tons: (yearlyKwh * SOLAR.co2KgPerKwh) / 1000,
    batteryKwh: type === 'ongrid' ? 0 : Math.ceil(dailyKwh * (type === 'offgrid' ? 1.2 : 0.5)),
  };
}

/** Monthly installment for a loan (annual rate %, months) */
function installment(principal, annualRatePct, months) {
  const r = annualRatePct / 100 / 12;
  if (!r) return principal / months;
  return (principal * r) / (1 - Math.pow(1 + r, -months));
}

/* ===========================================================
   Data: everything lives in the online Google Sheet backend.
   DB keeps the latest copy the server sent for this person;
   API.call() sends a change and gets a fresh copy back.
   =========================================================== */
// After deploying the Google Apps Script, paste its web-app URL here:
const API_URL_LIVE = 'https://script.google.com/macros/s/AKfycbyZw8901lfJgj7aF3AjYZJcIwdBw6rZmqikb-byGVZb3aHq6oCCjY3Mspv6RnlzWyTi/exec';
// For local testing against tools/dev-server.js, run  localStorage.sm_api = 'local'  in the browser console.
const API_URL = (() => { try { return localStorage.getItem('sm_api') === 'local' ? 'http://localhost:5520' : API_URL_LIVE; } catch { return API_URL_LIVE; } })();

const DB = {
  _d: { me: null, users: [], products: [], requests: [], quotes: [], orders: [], messages: [], reviews: [] },
  get(table) { return this._d[table] || []; },
  find(table, id) { return this.get(table).find((r) => r.id === id); },
  apply(data) {
    if (!data) return;
    this._d = data;
    Auth._me = data.me;
    try { data.me ? localStorage.setItem('sm_me', JSON.stringify({ id: data.me.id, role: data.me.role, name: data.me.name })) : localStorage.removeItem('sm_me'); } catch { /* private mode */ }
  },
  async sync() { return API.call('sync'); },
};

const API = {
  busy: 0,
  token() { try { return localStorage.getItem('sm_token'); } catch { return null; } },
  async call(action, payload = {}) {
    API.busy++; API.indicator();
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      const res = await fetch(API_URL, {
        method: 'POST', signal: ctrl.signal,
        body: JSON.stringify({ ...payload, action, token: API.token() }), // text/plain: no CORS pre-flight
      }).finally(() => clearTimeout(timer));
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Something went wrong.');
      if (json.token) localStorage.setItem('sm_token', json.token);
      if (json.data) {
        // the session ended (expired, or logged out elsewhere)
        if (!json.data.me && API.token() && action !== 'logout') { localStorage.removeItem('sm_token'); }
        DB.apply(json.data);
      }
      return json;
    } catch (e) {
      const msg = e.name === 'AbortError' ? 'The server took too long to answer. Please try again.'
        : e instanceof TypeError ? 'Could not reach the server. Check your internet connection.' : e.message;
      throw new Error(msg);
    } finally { API.busy--; API.indicator(); }
  },
  indicator() {
    let bar = document.getElementById('api-bar');
    if (!bar) { bar = document.createElement('div'); bar.id = 'api-bar'; document.body && document.body.appendChild(bar); }
    if (bar) bar.classList.toggle('on', API.busy > 0);
  },
};

/** Run an API change from a button: shows progress, toasts errors. Returns the response or null. */
async function act(btn, action, payload, okMsg) {
  if (btn) { btn.disabled = true; btn.dataset.label = btn.dataset.label || btn.innerHTML; btn.innerHTML = 'Saving…'; }
  try {
    const r = await API.call(action, payload);
    if (okMsg) toast(okMsg);
    return r;
  } catch (e) { toast('⚠️ ' + e.message); return null; }
  finally { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = btn.dataset.label; } }
}

/* ---------- Auth ---------- */
const Auth = {
  _me: undefined,
  /** The signed-in person: from the server once synced, before that a small cached copy for the header. */
  user() {
    if (Auth._me !== undefined) return Auth._me;
    try { return API.token() ? JSON.parse(localStorage.getItem('sm_me')) : null; } catch { return null; }
  },
  async login(email, password) {
    try { const r = await API.call('login', { email, password }); return { user: r.data.me }; } catch (e) { return { error: e.message }; }
  },
  async signup(data) {
    try { const r = await API.call('signup', data); return { user: r.data.me }; } catch (e) { return { error: e.message }; }
  },
  async logout() {
    try { await API.call('logout'); } catch { /* still log out here */ }
    localStorage.removeItem('sm_token'); localStorage.removeItem('sm_me');
    location.href = 'index.html';
  },
  /** For dashboard pages: loads this person's data, or sends them to log in. */
  async require(role) {
    if (!API.token()) { location.href = 'auth.html?mode=login&role=' + role; return null; }
    try { await DB.sync(); } catch (e) {
      $('#dash').innerHTML = `<div class="empty" style="margin:3rem auto;max-width:520px"><div class="e-ico">📡</div><p>${esc(e.message)}</p><button class="btn btn-primary" onclick="location.reload()">Try again</button></div>`;
      return null;
    }
    const u = Auth.user();
    if (!u) { location.href = 'auth.html?mode=login&role=' + role; return null; }
    if (u.role !== role) { location.href = u.role + '.html'; return null; }
    return u;
  },
};

/* ---------- Layout: header + footer ---------- */
const ICONS = {
  facebook: '<svg viewBox="0 0 24 24"><path d="M14 8V6c0-.9.6-1 1-1h2V1.5h-3C10.9 1.5 10 3.8 10 5.6V8H7.5v3.6H10V22h4V11.6h3l.5-3.6H14z"/></svg>',
  instagram: '<svg viewBox="0 0 24 24"><path d="M12 7.3A4.7 4.7 0 1 0 12 16.7 4.7 4.7 0 0 0 12 7.3zm0 7.7a3 3 0 1 1 0-6 3 3 0 0 1 0 6zM17 5.8a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zM21.9 7c-.1-1.6-.4-3-1.6-4.2S17.6 1.3 16 1.2C14.4 1.1 9.6 1.1 8 1.2 6.4 1.3 5 1.6 3.8 2.8S2.3 5.4 2.2 7c-.1 1.6-.1 6.4 0 8 .1 1.6.4 3 1.6 4.2s2.6 1.5 4.2 1.6c1.6.1 6.4.1 8 0 1.6-.1 3-.4 4.2-1.6s1.5-2.6 1.6-4.2c.1-1.6.1-6.4 0-8zm-2.1 9.7a3.3 3.3 0 0 1-1.8 1.8c-1.3.5-4.3.4-5.8.4s-4.5.1-5.8-.4a3.3 3.3 0 0 1-1.8-1.8c-.5-1.3-.4-4.3-.4-5.7s-.1-4.4.4-5.7a3.3 3.3 0 0 1 1.8-1.8C7.7 3 10.7 3.1 12 3.1s4.5-.1 5.8.4a3.3 3.3 0 0 1 1.8 1.8c.5 1.3.4 4.3.4 5.7s.1 4.4-.4 5.7z"/></svg>',
  linkedin: '<svg viewBox="0 0 24 24"><path d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9.5h4V21H3V9.5zm7 0h3.8v1.6h.1c.5-1 1.8-2 3.7-2 4 0 4.7 2.6 4.7 6V21h-4v-5.2c0-1.3 0-2.9-1.8-2.9s-2 1.4-2 2.8V21h-4V9.5z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M17.8 2.5h3.3l-7.2 8.2 8.5 10.8h-6.6l-5.2-6.8-6 6.8H1.3l7.7-8.8L.8 2.5h6.8l4.7 6.2 5.5-6.2zm-1.2 17h1.8L6.5 4.3H4.6l12 15.2z"/></svg>',
  whatsapp: '<svg viewBox="0 0 24 24"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.1l-.9 1.1c-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.4-.5.3-.5v-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5 2.5 1 3 .8 3.6.7.6-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.4l-.6-.3zM12 21.8a9.8 9.8 0 0 1-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8zm0-21.6A11.8 11.8 0 0 0 2 18l-1.7 6 6.2-1.6A11.8 11.8 0 1 0 12 .2z"/></svg>',
};
const SOCIALS = [
  ['facebook', 'https://facebook.com/'], ['instagram', 'https://instagram.com/'],
  ['linkedin', 'https://linkedin.com/'], ['x', 'https://x.com/'], ['whatsapp', 'https://wa.me/201000000000'],
];
const CONTACT = { email: 'hello@solarmatch.eg', phone: '+20 100 000 0000', address: 'New Cairo, Cairo, Egypt' };

function renderLayout() {
  const page = document.body.dataset.page || '';
  const u = Auth.user();
  const link = (href, label, key) => `<a href="${href}" class="${page === key ? 'active' : ''}">${label}</a>`;
  const header = document.createElement('header');
  header.className = 'site-header';
  header.innerHTML = `
    <div class="container nav">
      <a class="brand" href="index.html" aria-label="Solar Match home">
        <img src="assets/logo.webp" alt="Solar Match logo"><span>Solar<b>Match</b></span>
      </a>
      <button class="nav-toggle" aria-label="Open menu">☰</button>
      <nav class="nav-links">
        ${link('index.html', 'Home', 'home')}
        ${link('calculator.html', 'Calculator', 'calculator')}
        ${link('index.html#how', 'How it works', '')}
        ${link('about.html', 'About us', 'about')}
        ${link('contact.html', 'Contact', 'contact')}
      </nav>
      <div class="nav-actions">
        ${u
          ? `<a class="btn btn-sun btn-sm" href="${u.role}.html">My dashboard</a><button class="btn btn-ghost btn-sm" data-logout>Log out</button>`
          : `<a class="btn btn-ghost btn-sm" href="auth.html?mode=login">Log in</a><a class="btn btn-primary btn-sm" href="auth.html?mode=signup">Sign up</a>`}
      </div>
      <button class="theme-toggle" title="Switch light / dark mode" aria-label="Switch light or dark mode"><span class="sun-ico">☀️</span><span class="moon">🌙</span></button>
    </div>`;
  document.body.prepend(header);
  $('.nav-toggle', header).onclick = () => header.classList.toggle('open');
  $('.theme-toggle', header).onclick = toggleTheme;
  const lo = $('[data-logout]', header); if (lo) lo.onclick = () => Auth.logout();

  if (document.body.dataset.noFooter !== undefined) return;
  const footer = document.createElement('footer');
  footer.className = 'site-footer';
  footer.innerHTML = `
    <div class="container footer-grid">
      <div>
        <div class="footer-brand"><img src="assets/logo.webp" alt=""><span>Solar Match</span></div>
        <p>Connecting Egyptian homes and businesses with trusted solar panel sellers — transparent prices, real quotations, cleaner energy.</p>
        <div class="socials">${SOCIALS.map(([k, h]) => `<a href="${h}" target="_blank" rel="noopener" aria-label="${k}">${ICONS[k]}</a>`).join('')}</div>
      </div>
      <div><h4>Platform</h4><ul>
        <li><a href="calculator.html">Solar calculator</a></li>
        <li><a href="auth.html?mode=signup&role=buyer">For buyers</a></li>
        <li><a href="auth.html?mode=signup&role=seller">For sellers</a></li>
        <li><a href="index.html#how">How it works</a></li></ul></div>
      <div><h4>Company</h4><ul>
        <li><a href="about.html">About us</a></li>
        <li><a href="about.html#mission">Mission &amp; vision</a></li>
        <li><a href="about.html#benefits">Why solar</a></li>
        <li><a href="contact.html">Contact</a></li></ul></div>
      <div><h4>Get in touch</h4><ul>
        <li>✉️ <a href="mailto:${CONTACT.email}">${CONTACT.email}</a></li>
        <li>📞 <a href="tel:${CONTACT.phone.replace(/\s/g, '')}">${CONTACT.phone}</a></li>
        <li>📍 ${CONTACT.address}</li></ul></div>
    </div>
    <div class="container footer-bottom">
      <span>© ${new Date().getFullYear()} Solar Match. All rights reserved.</span>
      <span>Made with ☀️ in Egypt</span>
    </div>`;
  document.body.appendChild(footer);
}

document.addEventListener('DOMContentLoaded', renderLayout);
