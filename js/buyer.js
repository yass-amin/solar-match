/* Solar Match — Buyer dashboard */
document.addEventListener('DOMContentLoaded', async () => {
  dashLoading();
  const me = await Auth.require('buyer');
  if (!me) return;
  const fresh = () => Auth.user();

  const sellers = () => DB.get('users').filter((u) => u.role === 'seller');
  const myRequests = () => DB.get('requests').filter((r) => r.buyerId === me.id).sort((a, b) => b.createdAt - a.createdAt);
  const myQuotes = () => DB.get('quotes').filter((q) => q.buyerId === me.id);
  const myOrders = () => DB.get('orders').filter((o) => o.buyerId === me.id).sort((a, b) => b.createdAt - a.createdAt);
  const pendingQuotes = () => myQuotes().filter((q) => q.status === 'pending').length;
  const needs = () => fresh().needs;
  const sizing = (type) => { const n = needs(); return n ? solarSizing(n.kwh, 1, type || n.type) : null; };

  /** Estimated price a seller would charge for this buyer's system */
  function sellerEstimate(seller, type) {
    const s = sizing(type); if (!s) return null;
    const t = type || needs().type;
    return s.systemKw * seller.company.pricePerKw * (SYSTEM_TYPES[t].costPerKw / SYSTEM_TYPES.ongrid.costPerKw);
  }

  /* ---------------- Sections ---------------- */
  function overview(main) {
    const u = fresh(), n = u.needs, s = sizing();
    const quotes = myQuotes(), best = quotes.filter((q) => q.status !== 'declined').sort((a, b) => a.price - b.price)[0];
    main.innerHTML = `
      <div class="dash-head"><div><h2>Hello, ${esc(u.name.split(' ')[0])} 👋</h2><p class="muted">Here's where your solar journey stands.</p></div>
        <a href="#sellers" class="btn btn-green">Find sellers</a></div>
      ${!n ? `<div class="card" style="border-left:5px solid var(--sun);margin-bottom:1.4rem">
          <h3>Start by telling us about your home</h3>
          <p class="muted">Enter your electricity bill, property type, location and budget so we can recommend a system and match you with sellers.</p>
          <a href="#needs" class="btn btn-sun">Enter my details</a></div>` : ''}
      <div class="grid grid-4" style="margin-bottom:1.4rem">
        <div class="stat accent"><b>${s ? fmt(s.systemKw, 1) + ' kW' : '–'}</b><span>Recommended system</span></div>
        <div class="stat"><b>${myRequests().length}</b><span>Quote requests</span></div>
        <div class="stat"><b>${quotes.length}</b><span>Quotations received</span></div>
        <div class="stat"><b>${best ? egp(best.price) : '–'}</b><span>Best offer so far</span></div>
      </div>
      <div class="grid grid-2">
        <div class="card">
          <h3>My energy profile</h3>
          ${n ? `<div class="kv" style="flex-direction:column;gap:.4rem">
              <span>Monthly bill: <b>${egp(n.bill)}</b> (≈ ${fmt(n.kwh)} kWh)</span>
              <span>Property: <b>${esc(n.property)}</b> in <b>${esc(n.governorate)}</b></span>
              <span>Budget: <b>${egp(n.budget)}</b> · Roof: <b>${n.roof || '–'} m²</b></span>
              <span>Preferred system: <b>${typeName(n.type)}</b></span></div>
              <a href="#needs" class="btn btn-outline btn-sm" style="margin-top:1rem">Edit</a>`
            : '<p class="muted">Not filled in yet.</p>'}
        </div>
        <div class="card">
          <h3>Potential savings</h3>
          ${s ? `<div class="kv" style="flex-direction:column;gap:.4rem">
              <span>Yearly savings: <b>${egp(s.monthlySaving * 12)}</b></span>
              <span>Estimated cost: <b>${egp(s.cost)}</b></span>
              <span>Payback: <b>${isFinite(s.paybackYears) ? fmt(s.paybackYears, 1) + ' years' : '–'}</b></span>
              <span>CO₂ avoided: <b>${fmt(s.co2Tons, 1)} t/year</b> 🌱</span></div>
              <a href="#solutions" class="btn btn-outline btn-sm" style="margin-top:1rem">See solutions</a>`
            : '<p class="muted">Fill in your details to see your savings.</p>'}
        </div>
      </div>
      ${myOrders().length ? `<h3 style="margin-top:2rem">Latest order</h3>${orderCard(myOrders()[0])}` : ''}`;
  }

  function profile(main) {
    const u = fresh();
    main.innerHTML = `
      <div class="dash-head"><div><h2>My profile</h2><p class="muted">Your account details. Sellers see your name and governorate when you request a quote.</p></div></div>
      <div class="card" style="max-width:720px">
        <div id="p-msg"></div>
        <form class="form-grid" id="p-form">
          <div><label for="p-name">Full name</label><input id="p-name" value="${esc(u.name)}"></div>
          <div><label for="p-email">Email</label><input id="p-email" type="email" value="${esc(u.email)}"></div>
          <div><label for="p-phone">Phone</label><input id="p-phone" value="${esc(u.phone)}"></div>
          <div><label for="p-city">Governorate</label><select id="p-city">${GOVERNORATES.map((g) => `<option ${g === u.city ? 'selected' : ''}>${g}</option>`).join('')}</select></div>
          <div class="full"><button class="btn btn-primary">Save changes</button></div>
        </form>
      </div>`;
    $('#p-form').onsubmit = async (e) => {
      e.preventDefault();
      const name = $('#p-name').value.trim(), email = $('#p-email').value.trim();
      if (name.length < 2 || !/^\S+@\S+\.\S+$/.test(email)) { $('#p-msg').innerHTML = '<div class="form-msg err">Please enter a valid name and email.</div>'; return; }
      const r = await act($('#p-form button'), 'updateMe', { patch: { name, email, phone: $('#p-phone').value.trim(), city: $('#p-city').value } }, 'Profile saved');
      if (r) dash.refresh();
    };
  }

  function needsForm(main) {
    const u = fresh();
    const calc = JSON.parse(sessionStorage.getItem('sm_calc_result') || 'null');
    const n = Object.assign({ bill: 1500, property: 'Apartment', governorate: u.city || 'Cairo', budget: 150000, roof: '', type: 'ongrid' }, u.needs || {});
    if (calc && calc.kwh) { n.bill = calc.bill; n.kwh = calc.kwh; n.type = calc.type || n.type; }
    main.innerHTML = `
      <div class="dash-head"><div><h2>My energy needs</h2><p class="muted">We use this to size your system and match you with sellers. Sellers in your governorate can see these details and your first name — not your email or phone.</p></div></div>
      ${calc && calc.kwh ? `<div class="form-msg ok">We filled in your consumption from the calculator (${fmt(calc.kwh)} kWh / month).</div>` : ''}
      <div class="card" style="max-width:820px">
        <form class="form-grid" id="n-form">
          <div><label for="n-bill">Average monthly electricity bill</label>
            <div class="input-group"><input id="n-bill" type="number" min="0" step="10" value="${n.bill}"><span class="suffix">EGP</span></div>
            <div class="hint">≈ <b id="n-kwh">${fmt(n.kwh || kwhFromBill(n.bill))}</b> kWh per month · <a href="calculator.html">not sure? use the calculator</a></div></div>
          <div><label for="n-prop">Property type</label><select id="n-prop">${PROPERTY_TYPES.map((p) => `<option ${p === n.property ? 'selected' : ''}>${p}</option>`).join('')}</select></div>
          <div><label for="n-gov">Location (governorate)</label><select id="n-gov">${GOVERNORATES.map((g) => `<option ${g === n.governorate ? 'selected' : ''}>${g}</option>`).join('')}</select></div>
          <div><label for="n-budget">Budget</label><div class="input-group"><input id="n-budget" type="number" min="0" step="5000" value="${n.budget}"><span class="suffix">EGP</span></div></div>
          <div><label for="n-roof">Available roof / land area (optional)</label><div class="input-group"><input id="n-roof" type="number" min="0" value="${n.roof || ''}"><span class="suffix">m²</span></div></div>
          <div><label for="n-type">Preferred system</label><select id="n-type">${Object.entries(SYSTEM_TYPES).map(([k, v]) => `<option value="${k}" ${k === n.type ? 'selected' : ''}>${v.name}</option>`).join('')}</select>
            <div class="hint" id="n-type-desc"></div></div>
          <div class="full"><button class="btn btn-green">Save &amp; see my solutions →</button></div>
        </form>
      </div>`;
    let fromCalcKwh = calc && calc.kwh ? calc.kwh : null;
    const desc = () => { $('#n-type-desc').textContent = SYSTEM_TYPES[$('#n-type').value].desc; };
    $('#n-type').onchange = desc; desc();
    $('#n-bill').oninput = () => { fromCalcKwh = null; $('#n-kwh').textContent = fmt(kwhFromBill(Number($('#n-bill').value) || 0)); };
    $('#n-form').onsubmit = async (e) => {
      e.preventDefault();
      const bill = Number($('#n-bill').value) || 0;
      if (bill <= 0) { toast('Please enter your monthly bill'); return; }
      const r = await act($('#n-form button'), 'updateMe', { patch: { needs: {
        bill, kwh: fromCalcKwh || kwhFromBill(bill), property: $('#n-prop').value, governorate: $('#n-gov').value,
        budget: Number($('#n-budget').value) || 0, roof: Number($('#n-roof').value) || 0, type: $('#n-type').value,
      } } }, 'Saved! Here are your solutions');
      if (!r) return;
      sessionStorage.removeItem('sm_calc_result');
      dash.go('solutions');
    };
  }

  function solutions(main) {
    const n = needs();
    if (!n) { main.innerHTML = `<div class="dash-head"><h2>Solar solutions</h2></div>` + emptyState('☀️', 'Tell us about your electricity use first.', '<a href="#needs" class="btn btn-sun">Enter my details</a>'); return; }
    const cards = Object.entries(SYSTEM_TYPES).map(([k, v]) => {
      const s = solarSizing(n.kwh, 1, k);
      const fits = s.cost <= n.budget;
      const roofOk = !n.roof || s.roofM2 <= n.roof;
      return `<div class="card pkg ${k === n.type ? 'recommended' : ''}">
        ${k === n.type ? '<span class="ribbon">Your preference</span>' : ''}
        <h3>${v.name}</h3>
        <p class="muted small">${v.desc}</p>
        <div class="price">${egp(s.cost)}</div>
        <div>${fits ? '<span class="pill green">Within budget</span>' : `<span class="pill red">${egp(s.cost - n.budget)} over budget</span>`}
          ${roofOk ? '' : '<span class="pill sun">Needs more roof space</span>'}</div>
        <ul style="margin-top:1rem">
          <li>${fmt(s.systemKw, 2)} kW · ${s.panels} panels</li>
          <li>≈ ${s.roofM2} m² of roof</li>
          ${s.batteryKwh ? `<li>${s.batteryKwh} kWh battery storage</li>` : '<li>No batteries needed</li>'}
          <li>Saves ≈ ${egp(s.monthlySaving)} / month</li>
          <li>Payback ≈ ${isFinite(s.paybackYears) ? fmt(s.paybackYears, 1) : '–'} years</li>
        </ul>
        <button class="btn ${k === n.type ? 'btn-green' : 'btn-outline'} btn-block" data-type="${k}">Find ${v.name} sellers</button>
      </div>`;
    }).join('');
    // a budget-fitting partial system, if the full one is too expensive
    const full = solarSizing(n.kwh, 1, n.type);
    let partial = '';
    if (full.cost > n.budget && n.budget > 0) {
      const cov = Math.max(0.1, Math.min(1, n.budget / full.cost));
      const p = solarSizing(n.kwh, cov, n.type);
      partial = `<div class="card" style="margin-top:1.4rem;border-left:5px solid var(--sun)">
        <h3>💡 Fits your budget: a ${fmt(p.systemKw, 1)} kW ${typeName(n.type)} system</h3>
        <p class="muted">With ${egp(n.budget)} you could cover about <b>${Math.round(cov * 100)}%</b> of your consumption — saving ≈ ${egp(p.monthlySaving)} a month. You can add panels later, or look at <a href="#financing">financing</a> to cover the full system.</p></div>`;
    }
    main.innerHTML = `
      <div class="dash-head"><div><h2>Solar solutions for you</h2>
        <p class="muted">${esc(n.property)} in ${esc(n.governorate)} · ${fmt(n.kwh)} kWh/month · budget ${egp(n.budget)}</p></div>
        <a href="#needs" class="btn btn-ghost btn-sm">Edit details</a></div>
      <div class="grid grid-3">${cards}</div>${partial}
      <p class="hint" style="margin-top:1rem">Estimates use typical Egyptian market prices. Sellers confirm the final design after a site survey.</p>`;
    $$('[data-type]', main).forEach((b) => b.onclick = () => { sessionStorage.setItem('sm_filter_type', b.dataset.type); dash.go('sellers'); });
  }

  /* ---------- Sellers: find, compare, contact ---------- */
  let compareSet = new Set();
  function sellersSection(main) {
    const n = needs();
    const typeFilter = sessionStorage.getItem('sm_filter_type') || (n ? n.type : '');
    sessionStorage.removeItem('sm_filter_type');
    main.innerHTML = `
      <div class="dash-head"><div><h2>Find &amp; compare sellers</h2><p class="muted">Tick up to 3 sellers to compare them side by side.</p></div>
        <div class="actions"><button class="btn btn-outline btn-sm" id="cmp-btn">Compare (0)</button><button class="btn btn-green btn-sm" id="rq-all">Request quotes</button></div></div>
      <div class="toolbar">
        <input id="f-q" placeholder="Search by name…">
        <select id="f-area"><option value="mine">Serves ${esc(n ? n.governorate : 'my area')}</option><option value="">All governorates</option></select>
        <select id="f-type"><option value="">All system types</option>${Object.entries(SYSTEM_TYPES).map(([k, v]) => `<option value="${k}" ${k === typeFilter ? 'selected' : ''}>${v.name}</option>`).join('')}</select>
        <select id="f-sort"><option value="rating">Top rated</option><option value="price">Lowest price</option><option value="installs">Most installations</option><option value="warranty">Longest warranty</option></select>
      </div>
      <div class="list" id="s-list"></div>`;
    if (!n) $('#f-area').value = '';

    const draw = () => {
      const q = $('#f-q').value.toLowerCase(), area = $('#f-area').value, type = $('#f-type').value, sort = $('#f-sort').value;
      let list = sellers().filter((s) => s.company.name.toLowerCase().includes(q))
        .filter((s) => area !== 'mine' || !n || s.company.areas.includes(n.governorate))
        .filter((s) => !type || s.company.types.includes(type));
      const key = { rating: (s) => -s.company.rating, price: (s) => s.company.pricePerKw, installs: (s) => -s.company.installs, warranty: (s) => -s.company.warranty }[sort];
      list.sort((a, b) => key(a) - key(b));
      $('#s-list').innerHTML = list.length ? list.map((s) => {
        const c = s.company, est = n ? sellerEstimate(s, type && c.types.includes(type) ? type : (c.types.includes(n.type) ? n.type : c.types[0])) : null;
        return `<div class="card row-card">
          <div class="avatar sun" style="width:56px;height:56px;font-size:1.2rem">${esc(initials(c.name))}</div>
          <div class="grow">
            <h3 style="margin:0">${esc(c.name)} ${c.verified ? '<span class="pill green" title="Documents checked">✓ Verified</span>' : ''}</h3>
            <div class="small"><span class="stars">${stars(c.rating || 0)}</span> ${c.rating ? c.rating.toFixed(1) : 'New'} <span class="muted">(${c.reviews} review${c.reviews === 1 ? '' : 's'}) · ${c.installs} installations · ${c.years} yrs</span></div>
            <p class="muted small" style="margin:.4rem 0">${esc(c.about || '')}</p>
            <div class="kv"><span>From <b>${egp(c.pricePerKw)}</b>/kW</span><span>Warranty <b>${c.warranty} yrs</b></span>
              <span>${c.types.map((t) => `<span class="pill blue">${typeName(t)}</span>`).join(' ')}</span>
              <span>📍 ${esc(c.areas.slice(0, 3).join(', '))}${c.areas.length > 3 ? ' +' + (c.areas.length - 3) : ''}</span></div>
          </div>
          <div style="text-align:right;min-width:170px">
            ${est ? `<div class="small muted">Est. for your system</div><div style="font-family:var(--display);font-size:1.4rem;color:var(--heading)">${egp(est)}</div>` : ''}
            <label class="small" style="display:flex;gap:.4rem;align-items:center;justify-content:flex-end;margin:.5rem 0;font-weight:500">
              <input type="checkbox" data-cmp="${s.id}" ${compareSet.has(s.id) ? 'checked' : ''} style="width:auto"> Compare</label>
            <div class="actions" style="justify-content:flex-end">
              <button class="btn btn-ghost btn-sm" data-products="${s.id}">Products &amp; reviews</button>
              <button class="btn btn-ghost btn-sm" data-msg="${s.id}">Message</button>
              <button class="btn btn-green btn-sm" data-rq="${s.id}">Request quote</button>
            </div>
          </div>
        </div>`;
      }).join('') : emptyState('🔍', sellers().length ? 'No sellers match these filters. Try “All governorates” or another system type.' : 'No sellers have joined Solar Match yet — check back soon!');
      $('#cmp-btn').textContent = `Compare (${compareSet.size})`;
    };
    ['#f-q', '#f-area', '#f-type', '#f-sort'].forEach((s) => $(s).addEventListener('input', draw));
    draw();

    $('#s-list').addEventListener('change', (e) => {
      const id = e.target.dataset.cmp; if (!id) return;
      if (e.target.checked) { if (compareSet.size >= 3) { e.target.checked = false; toast('You can compare up to 3 sellers'); return; } compareSet.add(id); }
      else compareSet.delete(id);
      $('#cmp-btn').textContent = `Compare (${compareSet.size})`;
    });
    $('#s-list').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.msg) { sessionStorage.setItem('sm_chat_with', b.dataset.msg); dash.go('messages'); }
      if (b.dataset.rq) requestQuoteModal([b.dataset.rq]);
      if (b.dataset.products) productsModal(b.dataset.products);
    });
    $('#cmp-btn').onclick = () => compareSet.size < 2 ? toast('Tick at least 2 sellers to compare') : compareModal([...compareSet]);
    $('#rq-all').onclick = () => requestQuoteModal(compareSet.size ? [...compareSet] : []);
  }

  function compareModal(ids) {
    const n = needs();
    const list = ids.map((id) => DB.find('users', id));
    const rows = [
      ['Rating', (s) => s.company.rating || 0, (v) => v ? v.toFixed(1) + ' ★' : 'New', 'max'],
      ['Reviews', (s) => s.company.reviews, fmt, 'max'],
      ['Installations', (s) => s.company.installs, fmt, 'max'],
      ['Years in business', (s) => s.company.years, (v) => v + ' yrs', 'max'],
      ['Price per kW', (s) => s.company.pricePerKw, egp, 'min'],
      ['Est. for your system', (s) => n ? sellerEstimate(s, s.company.types.includes(n.type) ? n.type : s.company.types[0]) : 0, (v) => v ? egp(v) : '–', 'min'],
      ['Warranty', (s) => s.company.warranty, (v) => v + ' yrs', 'max'],
      ['System types', (s) => s.company.types.map(typeName).join(', '), (v) => v, ''],
      ['Serves your area', (s) => n && s.company.areas.includes(n.governorate) ? 'Yes' : 'No', (v) => v, ''],
      ['Verified', (s) => s.company.verified ? 'Yes' : 'No', (v) => v, ''],
    ];
    const body = rows.map(([label, get, show, best]) => {
      const vals = list.map(get);
      const target = best === 'max' ? Math.max(...vals) : best === 'min' ? Math.min(...vals.filter(Boolean)) : null;
      return `<tr><th>${label}</th>${vals.map((v) => `<td class="${best && v === target ? 'best' : ''}">${show(v)}</td>`).join('')}</tr>`;
    }).join('');
    openModal(`<h2>Compare sellers</h2><p class="muted small">Best value in each row is highlighted.</p>
      <div class="table-wrap"><table><thead><tr><th></th>${list.map((s) => `<th>${esc(s.company.name)}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>
      <button class="btn btn-green" style="margin-top:1.2rem" id="cmp-rq">Request quotes from all ${list.length}</button>`,
    (m, close) => { $('#cmp-rq', m).onclick = () => { close(); requestQuoteModal(ids); }; });
  }

  function productsModal(sellerId) {
    const s = DB.find('users', sellerId);
    const prods = DB.get('products').filter((p) => p.sellerId === sellerId);
    openModal(`<h2>${esc(s.company.name)}</h2><p class="muted small">Products and prices listed by the seller.</p>
      ${prods.length ? `<div class="table-wrap"><table><thead><tr><th>Product</th><th>Specs</th><th>Price</th></tr></thead><tbody>
        ${prods.map((p) => `<tr><td><b>${esc(p.name)}</b><br><span class="small muted">${esc(p.category)} · ${esc(p.brand)} · ${p.warranty} yr warranty</span></td><td class="small">${esc(specText(p))}</td><td><b>${egp(p.price)}</b></td></tr>`).join('')}
      </tbody></table></div>` : emptyState('📦', 'This seller has not listed products yet.')}
      <h3 style="margin-top:1.5rem">Customer reviews</h3>
      ${(() => {
        const rv = DB.get('reviews').filter((r) => r.sellerId === sellerId).sort((a, b) => b.createdAt - a.createdAt);
        return rv.length ? rv.map((r) => `<div style="padding:.7rem 0;border-bottom:1px solid var(--line)"><span class="stars">${stars(r.stars)}</span> <span class="small muted">${timeAgo(r.createdAt)}</span>${r.text ? `<p style="margin:.3rem 0 0">${esc(r.text)}</p>` : ''}</div>`).join('')
          : '<p class="muted small">No reviews yet. Buyers can rate a seller after their installation is completed.</p>';
      })()}`);
  }

  function requestQuoteModal(sellerIds) {
    const n = needs();
    if (!n) { toast('Please enter your energy needs first'); dash.go('needs'); return; }
    const names = sellerIds.map(userName);
    openModal(`<h2>Request a quotation</h2>
      <p class="muted">${sellerIds.length ? 'Sent to: <b>' + names.map(esc).join(', ') + '</b>' : 'Sent to <b>all sellers who serve ' + esc(n.governorate) + '</b>.'}</p>
      <div class="card" style="box-shadow:none;background:var(--cream);margin-bottom:1rem">
        <div class="kv" style="margin:0"><span>Bill <b>${egp(n.bill)}</b></span><span>≈ <b>${fmt(n.kwh)} kWh</b>/mo</span><span><b>${esc(n.property)}</b>, ${esc(n.governorate)}</span><span>Budget <b>${egp(n.budget)}</b></span><span><b>${typeName(n.type)}</b></span></div>
      </div>
      <label for="rq-note">Anything sellers should know? (optional)</label>
      <textarea id="rq-note" placeholder="e.g. roof type, number of floors, when you'd like to install…"></textarea>
      <button class="btn btn-green btn-block" style="margin-top:1rem" id="rq-send">Send request</button>`,
    (m, close) => {
      $('#rq-send', m).onclick = async () => {
        const r = await act($('#rq-send', m), 'createRequest', { sellerIds, note: $('#rq-note', m).value.trim() }, 'Request sent! Quotations will appear under “Quotations”.');
        if (!r) return;
        close();
        dash.go('quotes');
      };
    });
  }

  /* ---------- Quotations ---------- */
  function quotesSection(main) {
    const reqs = myRequests();
    main.innerHTML = `
      <div class="dash-head"><div><h2>My quotations</h2><p class="muted">Compare the offers you received and accept the one you like.</p></div>
        <button class="btn btn-green btn-sm" id="new-rq">New request</button></div>
      <div id="q-list" class="list"></div>`;
    $('#new-rq').onclick = () => requestQuoteModal([]);
    if (!reqs.length) { $('#q-list').innerHTML = emptyState('📄', 'You have not requested any quotations yet.', '<a href="#sellers" class="btn btn-green">Find sellers</a>'); return; }
    $('#q-list').innerHTML = reqs.map((r) => {
      const qs = DB.get('quotes').filter((q) => q.requestId === r.id).sort((a, b) => a.price - b.price);
      const minPrice = Math.min(...qs.map((q) => q.price)), maxW = Math.max(...qs.map((q) => q.warranty)), minDays = Math.min(...qs.map((q) => q.installDays));
      return `<div class="card">
        <div class="row-card" style="margin-bottom:1rem">
          <div class="grow"><h3 style="margin:0">Request · ${typeName(r.needs.type)} for ${esc(r.needs.property)}</h3>
            <div class="kv"><span>${timeAgo(r.createdAt)}</span><span>To: <b>${r.sellerIds.length ? r.sellerIds.map(userName).map(esc).join(', ') : 'All sellers in ' + esc(r.needs.governorate)}</b></span><span>${pill(r.status)}</span></div></div>
        </div>
        ${qs.length ? `<div class="table-wrap"><table class="q-table">
          <thead><tr><th>Seller</th><th>System</th><th>Price</th><th>Install</th><th>Warranty</th><th>Status</th><th></th></tr></thead>
          <tbody>${qs.map((q) => `<tr>
            <td><b>${esc(userName(q.sellerId))}</b><br><span class="small muted">${esc(q.notes || '')}</span></td>
            <td>${fmt(q.systemKw, 2)} kW · ${q.panels} panels<br><span class="small muted">${typeName(q.type)}</span></td>
            <td class="${qs.length > 1 && q.price === minPrice ? 'best' : ''}">${egp(q.price)}</td>
            <td class="${qs.length > 1 && q.installDays === minDays ? 'best' : ''}">${q.installDays} days</td>
            <td class="${qs.length > 1 && q.warranty === maxW ? 'best' : ''}">${q.warranty} yrs</td>
            <td>${pill(q.status)}</td>
            <td><div class="actions">${q.status === 'pending' && r.status !== 'closed'
              ? `<button class="btn btn-green btn-sm" data-accept="${q.id}">Accept</button><button class="btn btn-danger btn-sm" data-decline="${q.id}">Decline</button>` : ''}
              <button class="btn btn-ghost btn-sm" data-msg="${q.sellerId}">Message</button></div></td>
          </tr>`).join('')}</tbody></table></div>`
          : '<p class="muted">⏳ Waiting for sellers to reply. Offers appear here automatically, so check back later.</p>'}
      </div>`;
    }).join('');
    $('#q-list').onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.msg) { sessionStorage.setItem('sm_chat_with', b.dataset.msg); dash.go('messages'); }
      if (b.dataset.decline) { act(b, 'declineQuote', { id: b.dataset.decline }, 'Quotation declined').then((r) => r && dash.refresh()); }
      if (b.dataset.accept) {
        const q = DB.find('quotes', b.dataset.accept);
        openModal(`<h2>Accept this offer?</h2><p>You're accepting <b>${esc(userName(q.sellerId))}</b>'s quotation of <b>${egp(q.price)}</b> for a ${fmt(q.systemKw, 2)} kW system. Other offers on this request will be declined.</p>
          <div class="actions"><button class="btn btn-green" id="yes">Yes, accept</button><button class="btn btn-ghost" id="no">Cancel</button></div>`,
        (m, close) => {
          $('#no', m).onclick = close;
          $('#yes', m).onclick = async () => {
            const r = await act($('#yes', m), 'acceptQuote', { id: q.id }, 'Offer accepted — your order has been created 🎉');
            if (!r) return;
            close(); dash.go('orders');
          };
        });
      }
    };
  }

  /* ---------- Orders ---------- */
  const STEPS = ['New', 'Site survey', 'Installing', 'Completed'];
  function orderCard(o) {
    const idx = STEPS.indexOf(o.status);
    return `<div class="card">
      <div class="row-card"><div class="grow"><h3 style="margin:0">${fmt(o.systemKw, 2)} kW ${typeName(o.type)} system</h3>
        <div class="kv"><span>Seller <b>${esc(userName(o.sellerId))}</b></span><span>Total <b>${egp(o.price)}</b></span><span>Ordered ${timeAgo(o.createdAt)}</span><span>${pill(o.status)}</span></div></div>
        <div class="actions">${o.status === 'Completed' && !o.reviewed ? `<button class="btn btn-sun btn-sm" data-review="${o.id}">Rate this seller</button>` : ''}
        ${o.reviewed ? '<span class="pill green">Reviewed ✓</span>' : ''}<button class="btn btn-ghost btn-sm" data-msg="${o.sellerId}">Message seller</button></div></div>
      ${o.status === 'Cancelled' ? '' : `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:.4rem;margin-top:1.2rem">
        ${STEPS.map((s, i) => `<div><div style="height:8px;border-radius:99px;background:${i <= idx ? 'var(--green)' : 'var(--line)'}"></div><div class="small ${i <= idx ? '' : 'muted'}" style="margin-top:.3rem">${s}</div></div>`).join('')}
      </div>`}
    </div>`;
  }
  function ordersSection(main) {
    const os = myOrders();
    main.innerHTML = `<div class="dash-head"><div><h2>My orders</h2><p class="muted">Track your installation. The seller updates the status as work moves along.</p></div></div>
      <div class="list" id="o-list">${os.length ? os.map(orderCard).join('') : emptyState('📦', 'No orders yet. Accept a quotation to create one.', '<a href="#quotes" class="btn btn-green">See my quotations</a>')}</div>`;
    $('#o-list').onclick = (e) => {
      const b = e.target.closest('[data-msg]'); if (b) { sessionStorage.setItem('sm_chat_with', b.dataset.msg); dash.go('messages'); }
      const rv = e.target.closest('[data-review]'); if (rv) reviewModal(DB.find('orders', rv.dataset.review));
    };
  }

  function reviewModal(o) {
    let starsVal = 5;
    openModal(`<h2>Rate ${esc(userName(o.sellerId))}</h2><p class="muted">How was your installation? Your rating appears on the seller's profile.</p>
      <div class="star-pick" id="star-pick">${[1, 2, 3, 4, 5].map((i) => `<button type="button" data-s="${i}" class="on" aria-label="${i} star${i > 1 ? 's' : ''}">★</button>`).join('')}</div>
      <label for="rv-text" style="margin-top:1rem">Your review (optional)</label>
      <textarea id="rv-text" maxlength="1000" placeholder="Quality of work, punctuality, after-sales…"></textarea>
      <button class="btn btn-green btn-block" style="margin-top:1rem" id="rv-send">Submit review</button>`, (m, close) => {
      $('#star-pick', m).onclick = (e) => {
        const b = e.target.closest('[data-s]'); if (!b) return;
        starsVal = Number(b.dataset.s);
        $$('[data-s]', m).forEach((x) => x.classList.toggle('on', Number(x.dataset.s) <= starsVal));
      };
      $('#rv-send', m).onclick = async () => {
        const r = await act($('#rv-send', m), 'review', { orderId: o.id, stars: starsVal, text: $('#rv-text', m).value.trim() }, 'Thanks for your review!');
        if (r) { close(); dash.refresh(); }
      };
    });
  }

  /* ---------- Financing ---------- */
  const FINANCE = [
    { id: 'cash', icon: '💵', name: 'Pay in cash', rate: 0, months: 1, down: 100, desc: 'Pay the full amount on installation. Many sellers give a cash discount — ask for it in your request.' },
    { id: 'seller', icon: '🤝', name: 'Seller installments', rate: 0, months: 12, down: 30, desc: 'Some sellers offer 6–12 month installments with no interest after a down payment.' },
    { id: 'bank', icon: '🏦', name: 'Bank personal / solar loan', rate: 22, months: 60, down: 10, desc: 'Personal or green-energy loans from Egyptian banks, usually up to 5 years. Rates vary by bank.' },
    { id: 'green', icon: '🌱', name: 'Green-energy financing programs', rate: 8, months: 84, down: 0, desc: 'Subsidised programs for renewable energy appear from time to time, often with lower rates for homes and SMEs. Ask your bank.' },
    { id: 'bnpl', icon: '📱', name: 'Consumer finance (buy now, pay later)', rate: 28, months: 36, down: 0, desc: 'Quick approval through consumer-finance companies, usually at a higher rate.' },
  ];
  function financing(main) {
    const n = needs(), s = sizing();
    const bestQ = myQuotes().filter((q) => q.status !== 'declined').sort((a, b) => a.price - b.price)[0];
    const amount = bestQ ? bestQ.price : s ? Math.round(s.cost) : 150000;
    main.innerHTML = `
      <div class="dash-head"><div><h2>Financing options</h2><p class="muted">Compare ways to pay and see what the monthly installment looks like next to your savings.</p></div></div>
      <div class="grid grid-3" id="fin-cards">${FINANCE.map((f) => `<div class="card" style="cursor:pointer" data-fin="${f.id}">
        <div class="icon-bubble">${f.icon}</div><h3>${f.name}</h3><p class="muted small">${f.desc}</p>
        <div class="kv"><span>Rate <b>${f.rate ? '≈ ' + f.rate + '%' : '0%'}</b></span><span>Up to <b>${f.months > 1 ? f.months / 12 + (f.months > 12 ? ' yrs' : ' yr') : '—'}</b></span></div></div>`).join('')}</div>

      <div class="card" style="margin-top:1.4rem">
        <h3>Installment calculator</h3>
        <div class="form-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
          <div><label for="f-amt">System price</label><div class="input-group"><input id="f-amt" type="number" min="0" step="1000" value="${Math.round(amount)}"><span class="suffix">EGP</span></div>
            <div class="hint">${bestQ ? 'Your best quotation' : 'Your estimated system cost'}</div></div>
          <div><label for="f-down">Down payment</label><div class="input-group"><input id="f-down" type="number" min="0" max="100" value="20"><span class="suffix">%</span></div></div>
          <div><label for="f-rate">Annual interest</label><div class="input-group"><input id="f-rate" type="number" min="0" step="0.5" value="22"><span class="suffix">%</span></div></div>
          <div><label for="f-months">Duration</label><select id="f-months">${[6, 12, 24, 36, 48, 60, 84].map((m) => `<option value="${m}" ${m === 60 ? 'selected' : ''}>${m} months</option>`).join('')}</select></div>
        </div>
        <div class="grid grid-4" style="margin-top:1.2rem">
          <div class="stat accent"><b id="f-inst">–</b><span>Monthly installment</span></div>
          <div class="stat"><b id="f-save">–</b><span>Monthly bill savings</span></div>
          <div class="stat"><b id="f-net">–</b><span>Net per month while paying</span></div>
          <div class="stat"><b id="f-total">–</b><span>Total you'll pay</span></div>
        </div>
        <p class="hint" style="margin-top:1rem">Illustrative figures only — actual rates and terms are set by each bank or seller. Check the latest offers before you decide.</p>
      </div>`;
    const calc = () => {
      const amt = Number($('#f-amt').value) || 0, down = amt * (Number($('#f-down').value) || 0) / 100, months = Number($('#f-months').value);
      const inst = installment(amt - down, Number($('#f-rate').value) || 0, months);
      const save = s ? s.monthlySaving : 0;
      $('#f-inst').textContent = egp(inst);
      $('#f-save').textContent = s ? egp(save) : '–';
      const net = save - inst;
      $('#f-net').textContent = s ? (net >= 0 ? '+' : '−') + egp(Math.abs(net)).replace('EGP ', 'EGP ') : '–';
      $('#f-net').style.color = s ? (net >= 0 ? 'var(--green)' : 'var(--danger)') : '';
      $('#f-total').textContent = egp(down + inst * months);
    };
    $$('#f-amt,#f-down,#f-rate,#f-months').forEach((el) => el.addEventListener('input', calc));
    $('#fin-cards').onclick = (e) => {
      const c = e.target.closest('[data-fin]'); if (!c) return;
      const f = FINANCE.find((x) => x.id === c.dataset.fin);
      $('#f-rate').value = f.rate; $('#f-down').value = f.down;
      const opts = [...$('#f-months').options].map((o) => Number(o.value));
      $('#f-months').value = f.months === 1 ? 6 : opts.reduce((a, b) => Math.abs(b - f.months) < Math.abs(a - f.months) ? b : a);
      $$('#fin-cards .card').forEach((x) => x.style.outline = x === c ? '2px solid var(--green)' : '');
      calc();
    };
    calc();
  }

  const dash = Dashboard({
    user: me,
    accent: '',
    sections: [
      { id: 'overview', label: 'Overview', icon: '🏠', render: overview },
      { id: 'needs', label: 'My energy needs', icon: '⚡', render: needsForm },
      { id: 'solutions', label: 'Solar solutions', icon: '☀️', render: solutions },
      { id: 'sellers', label: 'Find sellers', icon: '🔍', render: sellersSection },
      { id: 'quotes', label: 'Quotations', icon: '📄', render: quotesSection, count: pendingQuotes },
      { id: 'orders', label: 'My orders', icon: '📦', render: ordersSection },
      { id: 'financing', label: 'Financing', icon: '💳', render: financing },
      { id: 'messages', label: 'Messages', icon: '💬', render: (m) => renderChat(m, fresh()) },
      { id: 'profile', label: 'Profile', icon: '👤', render: profile },
    ],
  });
});
