/* Solar Match — electricity & solar calculator */
const PRESETS = [
  { name: 'Air conditioner 1.5 HP', icon: '❄️', w: 1200, h: 8 },
  { name: 'Air conditioner 2.25 HP', icon: '❄️', w: 1800, h: 8 },
  { name: 'Air conditioner 3 HP', icon: '❄️', w: 2400, h: 6 },
  { name: 'Refrigerator', icon: '🧊', w: 150, h: 10 },
  { name: 'Deep freezer', icon: '🧊', w: 200, h: 10 },
  { name: 'LED lamp', icon: '💡', w: 12, h: 6 },
  { name: 'Ceiling / stand fan', icon: '🌀', w: 70, h: 8 },
  { name: 'Television', icon: '📺', w: 120, h: 6 },
  { name: 'Washing machine', icon: '🧺', w: 500, h: 1 },
  { name: 'Electric water heater', icon: '🚿', w: 1500, h: 2 },
  { name: 'Microwave', icon: '🍲', w: 1200, h: 0.3 },
  { name: 'Electric oven', icon: '🍞', w: 2400, h: 1 },
  { name: 'Electric kettle', icon: '☕', w: 1500, h: 0.3 },
  { name: 'Iron', icon: '👔', w: 1000, h: 0.5 },
  { name: 'Laptop', icon: '💻', w: 60, h: 6 },
  { name: 'Desktop computer', icon: '🖥️', w: 300, h: 5 },
  { name: 'Wi-Fi router', icon: '📶', w: 12, h: 24 },
  { name: 'Water pump', icon: '💧', w: 750, h: 1 },
  { name: 'Vacuum cleaner', icon: '🧹', w: 1400, h: 0.3 },
  { name: 'Hair dryer', icon: '💨', w: 1800, h: 0.2 },
];
const DEFAULT_ROWS = [
  ['Air conditioner 1.5 HP', 2], ['Refrigerator', 1], ['LED lamp', 10], ['Television', 2],
  ['Washing machine', 1], ['Ceiling / stand fan', 3], ['Wi-Fi router', 1], ['Laptop', 2], ['Electric water heater', 1],
];

const state = {
  mode: 'appliances',
  type: 'ongrid',
  coverage: 1,
  rows: [],
};

function presetRow(name, qty = 1) {
  const p = PRESETS.find((x) => x.name === name);
  return { id: uid('r'), name: p.name, w: p.w, qty, h: p.h };
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem('sm_calc_rows'));
    state.rows = Array.isArray(saved) && saved.length ? saved : DEFAULT_ROWS.map(([n, q]) => presetRow(n, q));
  } catch { state.rows = DEFAULT_ROWS.map(([n, q]) => presetRow(n, q)); }
  const params = new URLSearchParams(location.search);
  if (params.get('bill')) { $('#bill-egp').value = params.get('bill'); setMode('bill'); }
}
const saveRows = () => localStorage.setItem('sm_calc_rows', JSON.stringify(state.rows));

const rowKwhMonth = (r) => (r.w * r.qty * r.h * 30) / 1000;

function renderRows() {
  const body = $('#appl-body');
  if (!state.rows.length) {
    body.innerHTML = `<tr><td colspan="6" class="center muted" style="padding:2rem">No appliances yet — tap a suggestion above to add one.</td></tr>`;
    return;
  }
  body.innerHTML = state.rows.map((r) => `
    <tr data-id="${r.id}">
      <td><input data-f="name" value="${esc(r.name)}" aria-label="Appliance name"></td>
      <td><input data-f="w" type="number" min="0" step="10" value="${r.w}" aria-label="Watts"></td>
      <td><input data-f="qty" type="number" min="0" step="1" value="${r.qty}" aria-label="Quantity" style="width:70px"></td>
      <td><input data-f="h" type="number" min="0" max="24" step="0.5" value="${r.h}" aria-label="Hours per day" style="width:80px"></td>
      <td><b data-kwh>${fmt(rowKwhMonth(r), 1)}</b></td>
      <td><button class="btn btn-danger btn-sm" data-del aria-label="Remove">✕</button></td>
    </tr>`).join('');
}

function setMode(mode) {
  state.mode = mode;
  $$('#mode button').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  $('#mode-appliances').classList.toggle('hidden', mode !== 'appliances');
  $('#mode-bill').classList.toggle('hidden', mode !== 'bill');
  update();
}

function currentKwh() {
  if (state.mode === 'appliances') return state.rows.reduce((s, r) => s + rowKwhMonth(r), 0);
  const k = Number($('#bill-kwh').value);
  if (k > 0) return k;
  return kwhFromBill(Number($('#bill-egp').value) || 0);
}

const TIER_COLORS = ['#7cc832', '#2fa84f', '#ffc93c', '#f7a11a', '#e0702a', '#d9443a', '#b02a2a'];

function update() {
  const kwh = currentKwh();
  const s = solarSizing(kwh, state.coverage, state.type);
  const bill = billFromKwh(kwh);
  const has = kwh > 0;

  $('#r-kwh').textContent = fmt(kwh);
  $('#r-bill').textContent = egp(bill.total);

  // tier bar
  $('#r-tiers').innerHTML = bill.parts.map((p, i) => `<span style="width:${(p.cost / (bill.total || 1)) * 100}%;background:${TIER_COLORS[i + (kwh > 1000 ? 6 : kwh > 650 ? 5 : kwh > 100 ? 2 : 0)]}" title="${p.label}"></span>`).join('');
  $('#r-tier-legend').innerHTML = bill.parts.map((p) => `${p.label}: ${fmt(p.kwh)} kWh × ${p.rate.toFixed(2)} = ${egp(p.cost)}`).join('<br>');

  // peak load only makes sense for appliances mode
  const peakW = state.rows.reduce((t, r) => t + r.w * r.qty, 0);
  $('#r-load-row').classList.toggle('hidden', state.mode !== 'appliances');
  $('#r-load').textContent = fmt(peakW / 1000, 1) + ' kW';

  let inverterKw = s.systemKw;
  if (state.type !== 'ongrid' && state.mode === 'appliances') inverterKw = Math.max(s.systemKw, (peakW * 0.7) / 1000); // not everything runs together
  inverterKw = Math.ceil(inverterKw);

  $('#r-kw').textContent = has ? fmt(s.systemKw, 2) + ' kW' : '–';
  $('#r-panels').textContent = has ? s.panels : '–';
  $('#r-roof').textContent = has ? '≈ ' + s.roofM2 + ' m²' : '–';
  $('#r-inv').textContent = has ? inverterKw + ' kW' : '–';
  $('#r-batt-row').classList.toggle('hidden', state.type === 'ongrid');
  $('#r-batt').textContent = s.batteryKwh + ' kWh';
  $('#r-cost').textContent = has ? egp(s.cost) : '–';
  $('#r-after').textContent = has ? egp(s.billAfter) + ' / mo' : '–';
  $('#r-save').textContent = has ? egp(s.monthlySaving * 12) : '–';
  $('#r-payback').textContent = has && isFinite(s.paybackYears) ? fmt(s.paybackYears, 1) + ' years' : '–';
  $('#r-co2').textContent = has ? fmt(s.co2Tons, 1) + ' tonnes' : '–';
  $('#coverage-val').textContent = Math.round(state.coverage * 100) + '%';
  $('#sys-desc').textContent = SYSTEM_TYPES[state.type].desc;

  // remember for the buyer dashboard
  sessionStorage.setItem('sm_calc_result', JSON.stringify({ kwh: Math.round(kwh), bill: Math.round(bill.total), type: state.type }));
}

document.addEventListener('DOMContentLoaded', () => {
  $('#presets').innerHTML = PRESETS.map((p) => `<button class="chip" data-p="${esc(p.name)}">${p.icon} ${esc(p.name)}</button>`).join('');
  $('#tariff-body').innerHTML = `
    <tr><td>Up to 100 kWh</td><td>0–50 at ${TARIFF.t1.toFixed(2)}, then 51–100 at ${TARIFF.t2.toFixed(2)}</td><td>${TARIFF.t1.toFixed(2)} – ${TARIFF.t2.toFixed(2)}</td></tr>
    <tr><td>101 – 650 kWh</td><td>0–200 at ${TARIFF.t3.toFixed(2)}, 201–350 at ${TARIFF.t4.toFixed(2)}, 351–650 at ${TARIFF.t5.toFixed(2)}</td><td>${TARIFF.t3.toFixed(2)} – ${TARIFF.t5.toFixed(2)}</td></tr>
    <tr><td>651 – 1000 kWh</td><td>Every kWh at one flat rate</td><td>${TARIFF.t6.toFixed(2)}</td></tr>
    <tr><td>Above 1000 kWh</td><td>Every kWh at one flat rate</td><td>${TARIFF.t7.toFixed(2)}</td></tr>`;
  $('#tariff-date').textContent = TARIFF.updated;
  $('#psh').textContent = SOLAR.peakSunHours;

  loadState();
  renderRows();
  update();

  $('#mode').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setMode(b.dataset.mode); });
  $('#sys-type').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state.type = b.dataset.type;
    $$('#sys-type button').forEach((x) => x.classList.toggle('active', x === b));
    update();
  });
  $('#coverage').addEventListener('input', (e) => { state.coverage = e.target.value / 100; update(); });
  $('#bill-egp').addEventListener('input', () => { $('#bill-kwh').value = ''; update(); });
  $('#bill-kwh').addEventListener('input', update);

  $('#presets').addEventListener('click', (e) => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    const existing = state.rows.find((r) => r.name === b.dataset.p);
    if (existing) existing.qty += 1; else state.rows.push(presetRow(b.dataset.p));
    saveRows(); renderRows(); update();
    toast('Added ' + b.dataset.p);
  });
  $('#add-row').onclick = () => { state.rows.push({ id: uid('r'), name: 'My appliance', w: 100, qty: 1, h: 2 }); saveRows(); renderRows(); update(); };
  $('#clear-rows').onclick = () => { state.rows = []; saveRows(); renderRows(); update(); };

  $('#appl-body').addEventListener('input', (e) => {
    const tr = e.target.closest('tr'); const f = e.target.dataset.f; if (!tr || !f) return;
    const r = state.rows.find((x) => x.id === tr.dataset.id);
    r[f] = f === 'name' ? e.target.value : Math.max(0, Number(e.target.value) || 0);
    if (f === 'h') r.h = Math.min(24, r.h);
    $('[data-kwh]', tr).textContent = fmt(rowKwhMonth(r), 1);
    saveRows(); update();
  });
  $('#appl-body').addEventListener('click', (e) => {
    if (!e.target.closest('[data-del]')) return;
    const id = e.target.closest('tr').dataset.id;
    state.rows = state.rows.filter((r) => r.id !== id);
    saveRows(); renderRows(); update();
  });

  $('#use-results').addEventListener('click', (e) => {
    e.preventDefault();
    const u = Auth.user();
    if (u && u.role === 'buyer') location.href = 'buyer.html#needs';
    else location.href = 'auth.html?mode=signup&role=buyer';
  });
});
