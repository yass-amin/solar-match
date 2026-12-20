/* Solar Match — Seller dashboard */
document.addEventListener('DOMContentLoaded', async () => {
  dashLoading();
  const me = await Auth.require('seller');
  if (!me) return;
  const fresh = () => Auth.user();
  const company = () => fresh().company;

  const myProducts = () => DB.get('products').filter((p) => p.sellerId === me.id).sort((a, b) => b.createdAt - a.createdAt);
  const myQuotes = () => DB.get('quotes').filter((q) => q.sellerId === me.id).sort((a, b) => b.createdAt - a.createdAt);
  const myOrders = () => DB.get('orders').filter((o) => o.sellerId === me.id).sort((a, b) => b.createdAt - a.createdAt);
  const quotedRequestIds = () => new Set(myQuotes().map((q) => q.requestId));
  /** Requests sent to me directly, or open requests in an area I serve, that I haven't quoted yet */
  const incoming = () => {
    const done = quotedRequestIds(), areas = company().areas;
    return DB.get('requests').filter((r) => r.status !== 'closed' && !done.has(r.id) &&
      (r.sellerIds.includes(me.id) || (!r.sellerIds.length && areas.includes(r.needs.governorate))))
      .sort((a, b) => b.createdAt - a.createdAt);
  };
  /** Buyers in my areas who filled in their needs but haven't sent me a request */
  const leads = () => {
    const areas = company().areas;
    const asked = new Set(DB.get('requests').filter((r) => r.sellerIds.includes(me.id) || (!r.sellerIds.length && areas.includes(r.needs.governorate))).map((r) => r.buyerId));
    const talked = new Set(DB.get('messages').map((m) => (m.from === me.id ? m.to : m.from)));
    return DB.get('users').filter((u) => u.role === 'buyer' && u.needs && areas.includes(u.needs.governorate) && !asked.has(u.id) && !talked.has(u.id));
  };
  const activeOrders = () => myOrders().filter((o) => !['Completed', 'Cancelled'].includes(o.status)).length;
  const goChat = (id) => { sessionStorage.setItem('sm_chat_with', id); dash.go('messages'); };
  const needsLine = (n) => `<div class="kv">
      <span>📍 <b>${esc(n.governorate)}</b></span><span>🏠 <b>${esc(n.property)}</b></span>
      <span>Bill <b>${egp(n.bill)}</b> (≈ ${fmt(n.kwh)} kWh/mo)</span><span>Budget <b>${egp(n.budget)}</b></span>
      <span>Wants <b>${typeName(n.type)}</b></span>${n.roof ? `<span>Roof <b>${n.roof} m²</b></span>` : ''}</div>`;

  /* ---------------- Overview ---------------- */
  function overview(main) {
    const c = company(), orders = myOrders();
    const revenue = orders.filter((o) => o.status !== 'Cancelled').reduce((s, o) => s + o.price, 0);
    const qs = myQuotes(), accepted = qs.filter((q) => q.status === 'accepted').length;
    const profileGaps = [!c.about && 'company description', !myProducts().length && 'products'].filter(Boolean);
    main.innerHTML = `
      <div class="dash-head"><div><h2>${esc(c.name)}</h2><p class="muted">Welcome back, ${esc(fresh().name.split(' ')[0])}. Here's your business at a glance.</p></div>
        <a href="#requests" class="btn btn-sun">View requests</a></div>
      ${profileGaps.length ? `<div class="card" style="border-left:5px solid var(--sun);margin-bottom:1.4rem"><h3>Complete your profile</h3>
        <p class="muted">Buyers are more likely to request quotes from complete profiles. Missing: <b>${profileGaps.join(', ')}</b>.</p>
        <div class="actions"><a href="#company" class="btn btn-outline btn-sm">Edit company</a><a href="#products" class="btn btn-outline btn-sm">Add products</a></div></div>` : ''}
      <div class="grid grid-4" style="margin-bottom:1.4rem">
        <div class="stat accent"><b>${incoming().length}</b><span>New requests</span></div>
        <div class="stat"><b>${leads().length}</b><span>Potential leads</span></div>
        <div class="stat"><b>${qs.length}</b><span>Quotations sent · ${qs.length ? Math.round(accepted / qs.length * 100) : 0}% won</span></div>
        <div class="stat"><b>${egp(revenue)}</b><span>Order value</span></div>
      </div>
      <h3>Latest requests</h3>
      <div class="list">${incoming().slice(0, 3).map(requestCard).join('') || emptyState('📭', 'No new requests right now. Make sure your service areas are up to date.')}</div>`;
    bindRequestButtons(main);
  }

  /* ---------------- Company profile ---------------- */
  function companySection(main) {
    const u = fresh(), c = u.company;
    main.innerHTML = `
      <div class="dash-head"><div><h2>Company profile</h2><p class="muted">This is what buyers see when they compare sellers.</p></div></div>
      <div class="card" style="max-width:900px">
        <form class="form-grid" id="c-form">
          <div><label for="c-name">Company name</label><input id="c-name" value="${esc(c.name)}"></div>
          <div><label for="c-contact">Contact person</label><input id="c-contact" value="${esc(u.name)}"></div>
          <div><label for="c-phone">Phone</label><input id="c-phone" value="${esc(u.phone)}"></div>
          <div><label for="c-city">Head office</label><select id="c-city">${GOVERNORATES.map((g) => `<option ${g === u.city ? 'selected' : ''}>${g}</option>`).join('')}</select></div>
          <div class="full"><label for="c-about">About the company</label><textarea id="c-about" placeholder="Experience, certifications, brands you install, after-sales service…">${esc(c.about)}</textarea></div>
          <div><label for="c-price">Typical price per kW (installed, on-grid)</label><div class="input-group"><input id="c-price" type="number" min="0" step="500" value="${c.pricePerKw}"><span class="suffix">EGP</span></div>
            <div class="hint">Used to show buyers an estimate before they request a quote.</div></div>
          <div><label for="c-warranty">Panel warranty</label><div class="input-group"><input id="c-warranty" type="number" min="0" value="${c.warranty}"><span class="suffix">years</span></div></div>
          <div><label for="c-years">Years in business</label><input id="c-years" type="number" min="0" value="${c.years}"></div>
          <div><label for="c-installs">Completed installations</label><input id="c-installs" type="number" min="0" value="${c.installs}"></div>
          <div class="full"><label>System types you install</label>
            <div class="actions">${Object.entries(SYSTEM_TYPES).map(([k, v]) => `<label class="chip" style="display:flex;gap:.4rem;align-items:center;margin:0"><input type="checkbox" name="types" value="${k}" ${c.types.includes(k) ? 'checked' : ''} style="width:auto"> ${v.name}</label>`).join('')}</div></div>
          <div class="full"><label>Governorates you serve</label>
            <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:.3rem .8rem">${GOVERNORATES.map((g) => `<label style="font-weight:400;display:flex;gap:.4rem;align-items:center;margin:0;color:var(--ink)"><input type="checkbox" name="areas" value="${g}" ${c.areas.includes(g) ? 'checked' : ''} style="width:auto"> ${g}</label>`).join('')}</div></div>
          <div class="full"><button class="btn btn-primary">Save profile</button></div>
        </form>
      </div>`;
    $('#c-form').onsubmit = async (e) => {
      e.preventDefault();
      const types = $$('input[name=types]:checked').map((x) => x.value), areas = $$('input[name=areas]:checked').map((x) => x.value);
      if (!$('#c-name').value.trim()) return toast('Company name is required');
      if (!types.length || !areas.length) return toast('Pick at least one system type and one governorate');
      const r = await act($('#c-form button.btn-primary'), 'updateMe', { patch: { name: $('#c-contact').value.trim() || u.name, phone: $('#c-phone').value.trim(), city: $('#c-city').value,
        company: { name: $('#c-name').value.trim(), about: $('#c-about').value.trim(), pricePerKw: Number($('#c-price').value) || c.pricePerKw,
          warranty: Number($('#c-warranty').value) || 0, years: Number($('#c-years').value) || 0, installs: Number($('#c-installs').value) || 0, types, areas } } }, 'Company profile saved');
      if (r) dash.refresh();
    };
  }

  /* ---------------- Products ---------------- */
  const CATS = ['Panel', 'Inverter', 'Battery', 'Full system', 'Pump', 'Accessory'];
  function productsSection(main) {
    const ps = myProducts();
    main.innerHTML = `
      <div class="dash-head"><div><h2>Products &amp; prices</h2><p class="muted">Add your panels, inverters, batteries and packages with prices and specifications.</p></div>
        <button class="btn btn-green" id="add-p">+ Add product</button></div>
      ${ps.length ? `<div class="table-wrap"><table>
        <thead><tr><th>Product</th><th>Category</th><th>Specifications</th><th>Price</th><th>Warranty</th><th>Stock</th><th></th></tr></thead>
        <tbody>${ps.map((p) => `<tr>
          <td><b>${esc(p.name)}</b><br><span class="small muted">${esc(p.brand)}</span></td>
          <td><span class="pill blue">${esc(p.category)}</span></td>
          <td class="small">${esc(specText(p))}</td>
          <td><b>${egp(p.price)}</b></td><td>${p.warranty} yrs</td>
          <td>${p.stock > 0 ? p.stock : '<span class="pill red">Out</span>'}</td>
          <td><div class="actions"><button class="btn btn-ghost btn-sm" data-edit="${p.id}">Edit</button><button class="btn btn-danger btn-sm" data-del="${p.id}">Delete</button></div></td>
        </tr>`).join('')}</tbody></table></div>`
      : emptyState('📦', 'No products yet. Add your first panel or package.')}`;
    $('#add-p').onclick = () => productModal();
    main.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.edit) productModal(DB.find('products', b.dataset.edit));
      if (b.dataset.del) openModal(`<h2>Delete product?</h2><p>“${esc(DB.find('products', b.dataset.del).name)}” will be removed from your listing.</p>
        <div class="actions"><button class="btn btn-danger" id="yes">Delete</button><button class="btn btn-ghost" id="no">Cancel</button></div>`,
      (m, close) => { $('#no', m).onclick = close; $('#yes', m).onclick = async () => { const r = await act($('#yes', m), 'deleteProduct', { id: b.dataset.del }, 'Product deleted'); if (r) { close(); dash.refresh(); } }; });
    };
  }
  function productModal(p) {
    const s = (p && p.spec) || {};
    openModal(`<h2>${p ? 'Edit product' : 'Add product'}</h2>
      <form class="form-grid" id="p-form">
        <div><label for="pf-cat">Category</label><select id="pf-cat">${CATS.map((c) => `<option ${p && p.category === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
        <div><label for="pf-brand">Brand</label><input id="pf-brand" value="${esc(p ? p.brand : '')}" placeholder="e.g. Jinko"></div>
        <div class="full"><label for="pf-name">Product name</label><input id="pf-name" value="${esc(p ? p.name : '')}" placeholder="e.g. Mono PERC 550W"></div>
        <div><label for="pf-price">Price</label><div class="input-group"><input id="pf-price" type="number" min="0" step="50" value="${p ? p.price : ''}"><span class="suffix">EGP</span></div></div>
        <div><label for="pf-warranty">Warranty</label><div class="input-group"><input id="pf-warranty" type="number" min="0" value="${p ? p.warranty : 25}"><span class="suffix">years</span></div></div>
        <div data-for="Panel"><label for="pf-watt">Panel power</label><div class="input-group"><input id="pf-watt" type="number" min="0" value="${s.watt || ''}"><span class="suffix">W</span></div></div>
        <div data-for="Panel"><label for="pf-eff">Efficiency</label><div class="input-group"><input id="pf-eff" type="number" min="0" max="30" step="0.1" value="${s.efficiency || ''}"><span class="suffix">%</span></div></div>
        <div data-for="Inverter Full system Pump"><label for="pf-kw">Power rating</label><div class="input-group"><input id="pf-kw" type="number" min="0" step="0.5" value="${s.kw || ''}"><span class="suffix">kW</span></div></div>
        <div data-for="Full system"><label for="pf-panels">Number of panels</label><input id="pf-panels" type="number" min="0" value="${s.panels || ''}"></div>
        <div data-for="Battery Full system"><label for="pf-kwh">Battery capacity</label><div class="input-group"><input id="pf-kwh" type="number" min="0" step="0.1" value="${s.kwh || s.batteryKwh || ''}"><span class="suffix">kWh</span></div></div>
        <div><label for="pf-stock">In stock</label><input id="pf-stock" type="number" min="0" value="${p ? p.stock : 10}"></div>
        <div class="full"><label for="pf-details">Other specifications</label><input id="pf-details" value="${esc(s.details || '')}" placeholder="e.g. IP68, half-cut cells, includes mounting"></div>
        <div class="full"><button class="btn btn-green btn-block">${p ? 'Save changes' : 'Add product'}</button></div>
      </form>`, (m, close) => {
      const toggle = () => { const c = $('#pf-cat', m).value; $$('[data-for]', m).forEach((el) => el.classList.toggle('hidden', !el.dataset.for.split(' ').includes(c) && !(c === 'Full system' && el.dataset.for.includes('Full')))); };
      $('#pf-cat', m).onchange = toggle; toggle();
      $('#p-form', m).onsubmit = async (e) => {
        e.preventDefault();
        const name = $('#pf-name', m).value.trim(), price = Number($('#pf-price', m).value);
        if (!name || !(price > 0)) return toast('Please enter a name and a price');
        const cat = $('#pf-cat', m).value, num = (id) => Number($(id, m).value) || undefined;
        const spec = { details: $('#pf-details', m).value.trim() || undefined };
        if (cat === 'Panel') Object.assign(spec, { watt: num('#pf-watt'), efficiency: num('#pf-eff') });
        if (['Inverter', 'Full system', 'Pump'].includes(cat)) spec.kw = num('#pf-kw');
        if (cat === 'Full system') spec.panels = num('#pf-panels');
        if (['Battery', 'Full system'].includes(cat)) spec.kwh = num('#pf-kwh');
        const row = { id: p ? p.id : undefined, category: cat, brand: $('#pf-brand', m).value.trim() || '—', name, price, warranty: Number($('#pf-warranty', m).value) || 0, stock: Number($('#pf-stock', m).value) || 0, spec: JSON.parse(JSON.stringify(spec)) };
        const r = await act($('#p-form button.btn-green', m), 'saveProduct', { product: row }, p ? 'Product updated' : 'Product added');
        if (r) { close(); dash.refresh(); }
      };
    });
  }

  /* ---------------- Requests & leads ---------------- */
  function requestCard(r) {
    const b = DB.find('users', r.buyerId) || { id: r.buyerId, name: 'Customer' };
    return `<div class="card">
      <div class="row-card">
        <div class="avatar">${esc(initials(b.name))}</div>
        <div class="grow"><h3 style="margin:0">${esc(b.name)} ${r.sellerIds.includes(me.id) ? '<span class="pill sun">Sent to you</span>' : '<span class="pill blue">Open request</span>'}</h3>
          <span class="small muted">${timeAgo(r.createdAt)}</span></div>
        <div class="actions"><button class="btn btn-ghost btn-sm" data-chat="${b.id}">Message</button><button class="btn btn-sun btn-sm" data-quote="${r.id}">Send quotation</button></div>
      </div>
      ${needsLine(r.needs)}
      ${r.note ? `<p style="margin:.8rem 0 0;padding:.7rem 1rem;background:var(--cream);border-radius:10px">“${esc(r.note)}”</p>` : ''}
    </div>`;
  }
  function bindRequestButtons(main) {
    main.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.quote) quoteModal(DB.find('requests', b.dataset.quote));
      if (b.dataset.chat) goChat(b.dataset.chat);
    });
  }
  function requestsSection(main) {
    const list = incoming();
    main.innerHTML = `
      <div class="dash-head"><div><h2>Customer requests</h2><p class="muted">Requests sent to you, and open requests from buyers in the governorates you serve.</p></div></div>
      <div class="list">${list.map(requestCard).join('') || emptyState('📭', 'No new requests. Requests you have already quoted are under “Quotations”.')}</div>`;
    bindRequestButtons(main);
  }
  function leadsSection(main) {
    const list = leads();
    main.innerHTML = `
      <div class="dash-head"><div><h2>Potential leads</h2><p class="muted">Buyers in your service areas who are planning a solar system but haven't contacted you yet.</p></div></div>
      <div class="list">${list.map((b) => {
        const n = b.needs, s = solarSizing(n.kwh, 1, n.type);
        const est = s.systemKw * company().pricePerKw * (SYSTEM_TYPES[n.type].costPerKw / SYSTEM_TYPES.ongrid.costPerKw);
        const fit = est <= n.budget;
        return `<div class="card"><div class="row-card">
          <div class="avatar">${esc(initials(b.name))}</div>
          <div class="grow"><h3 style="margin:0">${esc(b.name)} ${fit ? '<span class="pill green">Budget fits your prices</span>' : '<span class="pill sun">Budget is tight</span>'}</h3>
            <span class="small muted">Needs ≈ ${fmt(s.systemKw, 1)} kW · your estimate ${egp(est)}</span></div>
          <button class="btn btn-sun btn-sm" data-intro="${b.id}">Send intro message</button></div>
          ${needsLine(n)}</div>`;
      }).join('') || emptyState('🎯', 'No new leads in your areas right now. Buyers you already contacted are in Messages. Adding more governorates to your profile can bring more.')}</div>`;
    main.onclick = async (e) => {
      const b = e.target.closest('[data-intro]'); if (!b) return;
      const buyer = DB.find('users', b.dataset.intro);
      const text = `Hello ${buyer.name.split(' ')[0]}, this is ${company().name}. We install ${company().types.map(typeName).join(' and ')} systems in ${buyer.needs.governorate}. Would you like a free quotation for your ${buyer.needs.property.toLowerCase()}?`;
      const r = await act(b, 'sendMessage', { to: buyer.id, text }, 'Intro message sent');
      if (r) goChat(buyer.id);
    };
  }

  function quoteModal(r) {
    const c = company(), n = r.needs;
    const type = c.types.includes(n.type) ? n.type : c.types[0];
    const s = solarSizing(n.kwh, 1, type);
    const price = Math.round(s.systemKw * c.pricePerKw * (SYSTEM_TYPES[type].costPerKw / SYSTEM_TYPES.ongrid.costPerKw) / 500) * 500;
    openModal(`<h2>Send a quotation</h2>
      <p class="muted small">To <b>${esc(userName(r.buyerId))}</b> · ${esc(n.property)} in ${esc(n.governorate)} · ${fmt(n.kwh)} kWh/mo · budget ${egp(n.budget)}</p>
      <p class="hint" style="margin-top:-.5rem">We pre-filled a suggestion based on the buyer's consumption and your price per kW — adjust as needed.</p>
      <form class="form-grid" id="q-form">
        <div><label for="q-type">System type</label><select id="q-type">${c.types.map((t) => `<option value="${t}" ${t === type ? 'selected' : ''}>${typeName(t)}</option>`).join('')}</select></div>
        <div><label for="q-kw">System size</label><div class="input-group"><input id="q-kw" type="number" step="0.05" min="0" value="${s.systemKw}"><span class="suffix">kW</span></div></div>
        <div><label for="q-panels">Number of panels</label><input id="q-panels" type="number" min="0" value="${s.panels}"></div>
        <div><label for="q-price">Total price</label><div class="input-group"><input id="q-price" type="number" min="0" step="500" value="${price}"><span class="suffix">EGP</span></div></div>
        <div><label for="q-days">Installation time</label><div class="input-group"><input id="q-days" type="number" min="1" value="7"><span class="suffix">days</span></div></div>
        <div><label for="q-warranty">Warranty</label><div class="input-group"><input id="q-warranty" type="number" min="0" value="${c.warranty}"><span class="suffix">years</span></div></div>
        <div class="full"><label for="q-notes">What's included</label><textarea id="q-notes">${esc(`${s.panels} × 550 W mono panels, ${typeName(type).toLowerCase()} inverter${s.batteryKwh ? ', ' + s.batteryKwh + ' kWh batteries' : ''}, mounting structure, cabling, installation and free site survey.`)}</textarea></div>
        <div class="full"><button class="btn btn-sun btn-block">Send quotation</button></div>
      </form>`, (m, close) => {
      // changing the system type updates the suggested price
      $('#q-type', m).onchange = () => {
        const t = $('#q-type', m).value, sz = solarSizing(n.kwh, 1, t);
        $('#q-kw', m).value = sz.systemKw; $('#q-panels', m).value = sz.panels;
        $('#q-price', m).value = Math.round(sz.systemKw * c.pricePerKw * (SYSTEM_TYPES[t].costPerKw / SYSTEM_TYPES.ongrid.costPerKw) / 500) * 500;
      };
      $('#q-form', m).onsubmit = async (e) => {
        e.preventDefault();
        const priceV = Number($('#q-price', m).value);
        if (!(priceV > 0)) return toast('Please enter a price');
        const res = await act($('#q-form button.btn-sun', m), 'sendQuote', { quote: { requestId: r.id, type: $('#q-type', m).value, systemKw: Number($('#q-kw', m).value) || 0,
          panels: Number($('#q-panels', m).value) || 0, price: priceV, installDays: Number($('#q-days', m).value) || 7, warranty: Number($('#q-warranty', m).value) || 0,
          notes: $('#q-notes', m).value.trim() } }, 'Quotation sent to ' + userName(r.buyerId));
        if (!res) return;
        close(); dash.go('quotes');
      };
    });
  }

  /* ---------------- Quotations sent ---------------- */
  function quotesSection(main) {
    const qs = myQuotes();
    main.innerHTML = `
      <div class="dash-head"><div><h2>Quotations sent</h2><p class="muted">Track whether customers accepted your offers.</p></div></div>
      ${qs.length ? `<div class="table-wrap"><table><thead><tr><th>Customer</th><th>System</th><th>Price</th><th>Sent</th><th>Status</th><th></th></tr></thead>
        <tbody>${qs.map((q) => `<tr><td><b>${esc(userName(q.buyerId))}</b></td><td>${fmt(q.systemKw, 2)} kW ${typeName(q.type)} · ${q.panels} panels</td>
          <td><b>${egp(q.price)}</b></td><td>${timeAgo(q.createdAt)}</td><td>${pill(q.status)}</td>
          <td><div class="actions">${q.status === 'pending' ? `<button class="btn btn-danger btn-sm" data-withdraw="${q.id}">Withdraw</button>` : ''}<button class="btn btn-ghost btn-sm" data-chat="${q.buyerId}">Message</button></div></td></tr>`).join('')}</tbody></table></div>`
      : emptyState('📄', 'You have not sent any quotations yet.', '<a href="#requests" class="btn btn-sun">See requests</a>')}`;
    main.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.chat) goChat(b.dataset.chat);
      if (b.dataset.withdraw) act(b, 'withdrawQuote', { id: b.dataset.withdraw }, 'Quotation withdrawn').then((r) => r && dash.refresh());
    };
  }

  /* ---------------- Orders ---------------- */
  const ORDER_STATUSES = ['New', 'Site survey', 'Installing', 'Completed', 'Cancelled'];
  function ordersSection(main) {
    const os = myOrders();
    main.innerHTML = `
      <div class="dash-head"><div><h2>Customer orders</h2><p class="muted">Orders are created when a buyer accepts your quotation. Update the status so the customer can follow along.</p></div></div>
      ${os.length ? `<div class="table-wrap"><table><thead><tr><th>Customer</th><th>System</th><th>Value</th><th>Ordered</th><th>Status</th><th></th></tr></thead>
        <tbody>${os.map((o) => { const b = DB.find('users', o.buyerId) || { name: 'Customer', needs: null }; return `<tr>
          <td><b>${esc(b.name)}</b><br><span class="small muted">${b.phone ? '📞 ' + esc(b.phone) + ' · ' : ''}${esc((b.needs || {}).governorate || b.city || '')}</span></td>
          <td>${fmt(o.systemKw, 2)} kW ${typeName(o.type)}</td><td><b>${egp(o.price)}</b></td><td>${timeAgo(o.createdAt)}</td>
          <td><select data-status="${o.id}" style="min-width:150px">${ORDER_STATUSES.map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
          <td><button class="btn btn-ghost btn-sm" data-chat="${o.buyerId}">Message</button></td></tr>`; }).join('')}</tbody></table></div>`
      : emptyState('🧾', 'No orders yet. When a buyer accepts one of your quotations it will appear here.')}`;
    main.onchange = async (e) => {
      const id = e.target.dataset.status; if (!id) return;
      const sel = e.target, prev = DB.find('orders', id).status;
      sel.disabled = true;
      const r = await act(null, 'setOrderStatus', { id, status: sel.value }, 'Order status updated to “' + sel.value + '”');
      sel.disabled = false;
      if (!r) sel.value = prev;
      dash.nav();
    };
    main.onclick = (e) => { const b = e.target.closest('[data-chat]'); if (b) goChat(b.dataset.chat); };
  }

  const dash = Dashboard({
    user: me,
    accent: 'sun',
    sections: [
      { id: 'overview', label: 'Overview', icon: '📊', render: overview },
      { id: 'requests', label: 'Customer requests', icon: '📥', render: requestsSection, count: () => incoming().length },
      { id: 'leads', label: 'Potential leads', icon: '🎯', render: leadsSection, count: () => leads().length },
      { id: 'quotes', label: 'Quotations sent', icon: '📄', render: quotesSection },
      { id: 'orders', label: 'Orders', icon: '🧾', render: ordersSection, count: activeOrders },
      { id: 'products', label: 'Products & prices', icon: '📦', render: productsSection },
      { id: 'messages', label: 'Messages', icon: '💬', render: (m) => renderChat(m, fresh()) },
      { id: 'company', label: 'Company profile', icon: '🏢', render: companySection },
    ],
  });
});
