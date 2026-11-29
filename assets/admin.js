/* Espace administrateur TB Concept Alu — données protégées par Supabase Auth + RLS (admin uniquement). */
(() => {
  const CFG = window.TB_SUPABASE;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const eur = (n) => (n == null || isNaN(n)) ? '—' : Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
  const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
  const numOrNull = (v) => { if (v === '' || v == null) return null; const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
  const fmtDate = (d) => d ? new Date(d).toLocaleDateString('fr-FR') : '—';
  const sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
  const ADMIN_DEFAULT = (function(){ try { return localStorage.getItem('tb-admin-email') || ''; } catch (e) { return ''; } })();
  let products = [], requests = [], settings = null, currentQuote = null;

  const views = { login: $('#v-login'), denied: $('#v-denied'), app: $('#v-app') };
  const show = (k) => Object.entries(views).forEach(([n, el]) => { el.hidden = n !== k; });
  const toast = (t, ok = true) => { const el = $('#toast'); el.textContent = t; el.className = `toast ${ok ? 'ok' : 'err'} show`; clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 4200); };

  /* ---------- Authentification ---------- */
  $('#l-email').value = ADMIN_DEFAULT;
  const redirectTo = `${location.origin}/admin/`;
  $('#btn-magic').addEventListener('click', async () => {
    const email = $('#l-email').value.trim().toLowerCase();
    if (!email) return;
    try { localStorage.setItem('tb-admin-email', email); } catch (e) {}
    $('#btn-magic').disabled = true;
    const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo, shouldCreateUser: true } });
    $('#btn-magic').disabled = false;
    $('#l-msg').textContent = error ? `Erreur : ${error.message}` : `Lien de connexion envoyé à ${email}. Ouvrez l’e-mail sur cet appareil et cliquez sur le lien (ou saisissez le code s’il y en a un).`;
  });
  $('#btn-otp').addEventListener('click', async () => {
    const email = $('#l-email').value.trim().toLowerCase(), token = $('#l-otp').value.trim();
    if (!token) return;
    const { error } = await sb.auth.verifyOtp({ email, token, type: 'email' });
    if (error) $('#l-msg').textContent = `Code refusé : ${error.message}`;
  });
  $('#btn-pass').addEventListener('click', async () => {
    const email = $('#l-email').value.trim().toLowerCase(), password = $('#l-pass').value;
    if (!password) { $('#l-msg').textContent = 'Saisissez votre mot de passe (à définir après une première connexion par lien).'; return; }
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) $('#l-msg').textContent = `Connexion refusée : ${error.message}`;
  });
  $$('[data-logout]').forEach((b) => b.addEventListener('click', async () => { await sb.auth.signOut(); location.replace('/admin/'); }));
  $('#btn-setpass').addEventListener('click', async () => {
    const p = prompt('Nouveau mot de passe (12 caractères minimum) :');
    if (!p) return;
    if (p.length < 12) return toast('Mot de passe trop court (12 caractères minimum).', false);
    const { error } = await sb.auth.updateUser({ password: p });
    toast(error ? `Erreur : ${error.message}` : 'Mot de passe enregistré. Vous pourrez vous connecter par lien ou par mot de passe.', !error);
  });

  async function checkAdmin(session) {
    if (!session) return show('login');
    const { data, error } = await sb.from('admin_users').select('email,role').limit(1);
    if (error || !data || !data.length) { show('denied'); $('#denied-email').textContent = session.user.email; return; }
    $('#who').textContent = session.user.email;
    show('app');
    if (location.hash.includes('access_token')) history.replaceState(null, '', '/admin/');
    await Promise.all([loadSettings(), loadProducts(), loadRequests(), loadQuotes()]);
    if (!$('#lines').children.length) addLine();
  }
  sb.auth.onAuthStateChange((evt, session) => { if (evt === 'SIGNED_IN' || evt === 'SIGNED_OUT' || evt === 'INITIAL_SESSION') checkAdmin(session); });

  /* ---------- Onglets ---------- */
  $$('.tab').forEach((t) => t.addEventListener('click', () => openTab(t.dataset.tab)));
  function openTab(id) { $$('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === id))); $$('.tabpanel').forEach((p) => { p.hidden = p.id !== id; }); }

  /* ---------- Catalogue & fournisseurs ---------- */
  const primary = (p) => (p.supplier_offers || []).find((o) => o.is_primary) || (p.supplier_offers || [])[0];
  async function loadProducts() {
    const { data, error } = await sb.from('catalog_products').select('*, catalog_categories(id,name,slug), supplier_offers(*)').order('sort_order');
    if (error) return toast(`Chargement catalogue : ${error.message}`, false);
    products = data; renderProducts(); fillProductSelects();
  }
  function renderProducts() {
    const q = ($('#p-search').value || '').toLowerCase();
    const rows = products.filter((p) => !q || JSON.stringify([p.internal_ref, p.name, p.catalog_categories?.name, (p.supplier_offers || []).map((o) => o.supplier_name)]).toLowerCase().includes(q));
    const verified = products.filter((p) => primary(p)?.price_status === 'verified').length;
    $('#p-stats').textContent = `${products.length} références · ${verified} prix vérifiés · ${products.length - verified} « Prix à confirmer » · ${products.filter((p) => p.is_available).length} approvisionnements vérifiés`;
    $('#p-table tbody').innerHTML = rows.map((p) => {
      const o = primary(p) || {};
      return `<tr>
        <td><strong>${esc(p.internal_ref)}</strong><br><small>${esc(p.catalog_categories?.name)}</small></td>
        <td>${esc(p.name)}<br><small>${p.is_published ? 'Publié' : 'Non publié'} · ${p.is_available ? '<b class="ok">Dispo vérifiée</b>' : 'Sur étude'}</small></td>
        <td>${esc(o.supplier_name || '—')}<br><small>${esc(o.supplier_country || '')}</small>${o.product_url ? `<br><a href="${esc(o.product_url)}" target="_blank" rel="noopener noreferrer">Lien produit ↗</a>` : ''}</td>
        <td><small>${esc(o.manufacturer_ref || '—')}</small></td>
        <td>${o.price_status === 'verified' ? `<b>${eur(o.purchase_price_eur)}</b>` : '<span class="tbc">Prix à confirmer</span>'}<br><small>${esc(o.price_basis || '')}</small></td>
        <td>${o.shipping_cost_eur == null ? 'À confirmer' : eur(o.shipping_cost_eur)}<br><small>${esc(o.lead_time_days || '')}</small></td>
        <td><small>${esc(o.warranty || '—')}</small><br><small>${esc((o.certifications || []).join(', '))}</small></td>
        <td><small>${fmtDate(o.last_verified_at)}</small><br><small>${(p.supplier_offers || []).length} offre(s)</small></td>
        <td class="actions-cell"><button class="mini" data-edit="${p.id}">Modifier</button><button class="mini ghost" data-compare="${p.id}">Comparer</button><button class="mini ghost" data-calc="${p.id}">Calculer</button></td></tr>`;
    }).join('');
  }
  $('#p-search').addEventListener('input', renderProducts);
  $('#p-table').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.edit) editProduct(b.dataset.edit);
    if (b.dataset.compare) compareOffers(b.dataset.compare);
    if (b.dataset.calc) { openTab('t-calc'); const p = products.find((x) => x.id === b.dataset.calc); addLine({ productId: p.id }); }
  });

  const dlg = $('#dlg'), dlgBody = $('#dlg-body');
  const openDlg = (title, html) => { $('#dlg-title').textContent = title; dlgBody.innerHTML = html; dlg.showModal(); };
  $('#dlg-close').addEventListener('click', () => dlg.close());

  const offerFields = (o = {}, i = 0) => `
    <fieldset class="offer" data-offer-id="${esc(o.id || '')}"><legend>${o.is_primary ? 'Fournisseur principal' : 'Offre alternative'} ${i ? '#' + (i + 1) : ''}</legend>
      <div class="g3">
        <label>Fournisseur réel<input name="supplier_name" value="${esc(o.supplier_name)}" required></label>
        <label>Pays<input name="supplier_country" value="${esc(o.supplier_country)}" required></label>
        <label>Principal ?<select name="is_primary"><option value="true" ${o.is_primary ? 'selected' : ''}>Oui</option><option value="false" ${o.is_primary ? '' : 'selected'}>Non</option></select></label>
      </div>
      <label>Lien exact vers le produit<input name="product_url" type="url" value="${esc(o.product_url)}" required></label>
      <div class="g3">
        <label>Référence fabricant<input name="manufacturer_ref" value="${esc(o.manufacturer_ref)}"></label>
        <label>Prix d’achat (€)<input name="purchase_price_eur" inputmode="decimal" value="${o.purchase_price_eur ?? ''}" placeholder="Prix à confirmer"></label>
        <label>Statut prix<select name="price_status"><option value="to_confirm" ${o.price_status !== 'verified' ? 'selected' : ''}>À confirmer</option><option value="verified" ${o.price_status === 'verified' ? 'selected' : ''}>Vérifié</option></select></label>
      </div>
      <label>Base du prix (dimensions, configuration, TTC/HT, date)<textarea name="price_basis" rows="2">${esc(o.price_basis)}</textarea></label>
      <div class="g3">
        <label>Frais de livraison (€)<input name="shipping_cost_eur" inputmode="decimal" value="${o.shipping_cost_eur ?? ''}" placeholder="À confirmer"></label>
        <label>Délai de fabrication<input name="lead_time_days" value="${esc(o.lead_time_days)}"></label>
        <label>Garantie<input name="warranty" value="${esc(o.warranty)}"></label>
      </div>
      <label>Certifications (séparées par ;)<input name="certifications" value="${esc((o.certifications || []).join('; '))}"></label>
      <label>Caractéristiques vérifiées (JSON)<textarea name="verified_specs" rows="3">${esc(JSON.stringify(o.verified_specs || {}, null, 1))}</textarea></label>
      <label>Fournisseurs alternatifs (JSON)<textarea name="alternative_suppliers" rows="3">${esc(JSON.stringify(o.alternative_suppliers || [], null, 1))}</textarea></label>
      <label>Autorisations photos<textarea name="photo_license_notes" rows="2">${esc(o.photo_license_notes)}</textarea></label>
      <label class="inline"><input type="checkbox" name="reverify"> Je viens de revérifier cette offre (date = aujourd’hui)</label>
      <small>Dernière vérification : ${fmtDate(o.last_verified_at)}</small>
      ${o.id ? `<button type="button" class="mini danger" data-del-offer="${o.id}">Supprimer cette offre</button>` : ''}
    </fieldset>`;
  function editProduct(id) {
    const p = products.find((x) => x.id === id);
    const offers = (p.supplier_offers || []).slice().sort((a, b) => b.is_primary - a.is_primary);
    openDlg(`${p.internal_ref} — ${p.name}`, `<form id="f-edit">
      <fieldset><legend>Fiche publique</legend>
        <label>Nom<input name="name" value="${esc(p.name)}" required></label>
        <label>Résumé<textarea name="short_description" rows="2">${esc(p.short_description)}</textarea></label>
        <label>Description commerciale<textarea name="commercial_description" rows="3">${esc(p.commercial_description)}</textarea></label>
        <div class="g3"><label class="inline"><input type="checkbox" name="is_published" ${p.is_published ? 'checked' : ''}> Publié</label>
        <label class="inline"><input type="checkbox" name="is_available" ${p.is_available ? 'checked' : ''}> Approvisionnement vérifié</label></div>
        <label>Caractéristiques techniques publiques (JSON)<textarea name="tech_specs" rows="5">${esc(JSON.stringify(p.tech_specs, null, 1))}</textarea></label>
      </fieldset>
      <div id="offers">${offers.map(offerFields).join('')}</div>
      <button type="button" class="mini ghost" id="add-offer">+ Ajouter une offre fournisseur</button>
      <div class="dlg-actions"><button class="btn" type="submit">Enregistrer</button></div></form>`);
    $('#add-offer').addEventListener('click', () => $('#offers').insertAdjacentHTML('beforeend', offerFields({ is_primary: !offers.length }, $$('#offers fieldset').length)));
    $('#offers').addEventListener('click', async (e) => {
      const b = e.target.closest('[data-del-offer]'); if (!b || !confirm('Supprimer définitivement cette offre ?')) return;
      const { error } = await sb.from('supplier_offers').delete().eq('id', b.dataset.delOffer);
      if (error) return toast(error.message, false);
      b.closest('fieldset').remove(); toast('Offre supprimée.'); loadProducts();
    });
    $('#f-edit').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      let tech; try { tech = JSON.parse(f.tech_specs.value || '[]'); } catch { return toast('JSON des caractéristiques invalide.', false); }
      const { error } = await sb.from('catalog_products').update({ name: f.name.value, short_description: f.short_description.value, commercial_description: f.commercial_description.value, is_published: f.is_published.checked, is_available: f.is_available.checked, tech_specs: tech }).eq('id', p.id);
      if (error) return toast(error.message, false);
      const sets = $$('#offers fieldset.offer', f);
      if (sets.filter((fs) => fs.querySelector('[name=is_primary]').value === 'true').length > 1) return toast('Un seul fournisseur principal par produit.', false);
      // les non-principaux d'abord pour respecter l'index unique
      sets.sort((a, b) => (a.querySelector('[name=is_primary]').value === 'true') - (b.querySelector('[name=is_primary]').value === 'true'));
      for (const fs of sets) {
        const g = (n) => fs.querySelector(`[name=${n}]`);
        let specs, alts; try { specs = JSON.parse(g('verified_specs').value || '{}'); alts = JSON.parse(g('alternative_suppliers').value || '[]'); } catch { return toast('JSON invalide dans une offre.', false); }
        const price = numOrNull(g('purchase_price_eur').value);
        const row = { product_id: p.id, supplier_name: g('supplier_name').value.trim(), supplier_country: g('supplier_country').value.trim(), product_url: g('product_url').value.trim(), is_primary: g('is_primary').value === 'true',
          manufacturer_ref: g('manufacturer_ref').value.trim() || null, purchase_price_eur: price, price_status: price == null ? 'to_confirm' : g('price_status').value,
          price_basis: g('price_basis').value.trim() || null, shipping_cost_eur: numOrNull(g('shipping_cost_eur').value), lead_time_days: g('lead_time_days').value.trim() || null,
          warranty: g('warranty').value.trim() || null, certifications: g('certifications').value.split(';').map((s) => s.trim()).filter(Boolean), verified_specs: specs, alternative_suppliers: alts,
          photo_license_notes: g('photo_license_notes').value.trim() || null };
        if (!row.supplier_name || !row.product_url) continue;
        if (g('reverify').checked || !fs.dataset.offerId) row.last_verified_at = new Date().toISOString();
        const res = fs.dataset.offerId ? await sb.from('supplier_offers').update(row).eq('id', fs.dataset.offerId) : await sb.from('supplier_offers').insert(row);
        if (res.error) return toast(`Offre ${row.supplier_name} : ${res.error.message}`, false);
      }
      toast('Référence enregistrée.'); dlg.close(); loadProducts();
    });
  }
  function compareOffers(id) {
    const p = products.find((x) => x.id === id), offers = p.supplier_offers || [];
    if (!offers.length) return toast('Aucune offre enregistrée.', false);
    const rows = [['Fournisseur', (o) => `${esc(o.supplier_name)}${o.is_primary ? ' ★' : ''}`], ['Pays', (o) => esc(o.supplier_country)], ['Réf. fabricant', (o) => esc(o.manufacturer_ref || '—')],
      ['Prix d’achat', (o) => o.price_status === 'verified' ? eur(o.purchase_price_eur) : 'Prix à confirmer'], ['Base du prix', (o) => `<small>${esc(o.price_basis || '—')}</small>`],
      ['Livraison', (o) => o.shipping_cost_eur == null ? 'À confirmer' : eur(o.shipping_cost_eur)],
      ['Total rendu chantier', (o) => o.price_status === 'verified' && o.shipping_cost_eur != null ? `<b>${eur(num(o.purchase_price_eur) + num(o.shipping_cost_eur))}</b>` : 'À confirmer'],
      ['Délai', (o) => esc(o.lead_time_days || '—')], ['Garantie', (o) => `<small>${esc(o.warranty || '—')}</small>`], ['Certifications', (o) => esc((o.certifications || []).join(', ') || '—')],
      ['Vérifié le', (o) => fmtDate(o.last_verified_at)], ['Lien', (o) => `<a href="${esc(o.product_url)}" target="_blank" rel="noopener noreferrer">Ouvrir ↗</a>`]];
    const alts = offers.flatMap((o) => o.alternative_suppliers || []);
    openDlg(`Comparatif — ${p.internal_ref}`, `<div class="scroll-x"><table class="cmp"><tbody>${rows.map(([l, fn]) => `<tr><th>${l}</th>${offers.map((o) => `<td>${fn(o)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <h4>Pistes alternatives (non chiffrées)</h4><ul>${alts.map((a) => `<li>${esc(a.name)} (${esc(a.country)}) ${a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">↗</a>` : ''}</li>`).join('') || '<li>—</li>'}</ul>
      <p class="hint">Comparer à dimensions, matériaux, équipements et garanties équivalents, livraison comprise. Les prix publics TTC ne sont pas des tarifs professionnels.</p>`);
  }
  $('#btn-new-product').addEventListener('click', () => {
    const cats = [...new Map(products.map((p) => [p.catalog_categories?.id, p.catalog_categories])).values()].filter(Boolean);
    openDlg('Nouvelle référence', `<form id="f-new"><div class="g3"><label>Réf. interne<input name="ref" placeholder="TB-FE-004" pattern="TB-[A-Z]{2,4}-[0-9]{3}" required></label>
      <label>Catégorie<select name="cat">${cats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></label>
      <label>Nom<input name="name" required></label></div><p class="hint">La référence est créée non publiée et « sur étude ». Ajoutez ensuite l’offre fournisseur vérifiée, puis publiez.</p>
      <div class="dlg-actions"><button class="btn" type="submit">Créer</button></div></form>`);
    $('#f-new').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target;
      const slug = f.name.value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + f.ref.value.toLowerCase();
      const { error } = await sb.from('catalog_products').insert({ internal_ref: f.ref.value.toUpperCase(), category_id: +f.cat.value, slug, name: f.name.value, is_published: false, is_available: false, sort_order: products.length + 1 });
      if (error) return toast(error.message, false);
      dlg.close(); toast('Référence créée.'); await loadProducts(); const p = products.find((x) => x.internal_ref === f.ref.value.toUpperCase()); if (p) editProduct(p.id);
    });
  });

  /* ---------- Demandes de devis ---------- */
  const STATUS = { nouveau: 'Nouveau', en_cours: 'En cours', devis_envoye: 'Devis envoyé', gagne: 'Gagné', perdu: 'Perdu', archive: 'Archivé' };
  async function loadRequests() {
    const { data, error } = await sb.from('quote_requests').select('*, catalog_products(id,name,internal_ref)').order('created_at', { ascending: false }).limit(300);
    if (error) return toast(`Demandes : ${error.message}`, false);
    requests = data; renderRequests();
  }
  function renderRequests() {
    const st = $('#r-status').value;
    const list = requests.filter((r) => !st || r.status === st);
    $('#r-count').textContent = `${requests.filter((r) => r.status === 'nouveau').length} nouvelle(s) · ${requests.length} au total`;
    $('#tab-req-badge').textContent = requests.filter((r) => r.status === 'nouveau').length || '';
    $('#r-list').innerHTML = list.map((r) => `<article class="req">
      <header><strong>${esc(r.customer_name)}</strong> · ${esc(r.city || '')}<span>${new Date(r.created_at).toLocaleString('fr-FR')}</span></header>
      <p><b>${esc(r.internal_ref || '—')}</b> ${esc(r.catalog_products?.name || '')}</p>
      <p>${r.selected_color ? `Couleur : ${esc(r.selected_color)} · ` : ''}${r.width_mm ? `L ${r.width_mm} mm` : ''}${r.height_mm ? ` × H ${r.height_mm} mm` : ''}</p>
      ${(r.selected_options || []).length ? `<p>Options : ${esc(r.selected_options.join(', '))}</p>` : ''}
      ${r.message ? `<p class="msg">${esc(r.message)}</p>` : ''}
      <p>${r.customer_phone ? `<a href="tel:${esc(r.customer_phone)}">${esc(r.customer_phone)}</a>` : ''} ${r.customer_email ? `· <a href="mailto:${esc(r.customer_email)}">${esc(r.customer_email)}</a>` : ''}</p>
      <div class="req-actions">${r.photo_path ? `<button class="mini ghost" data-photo="${esc(r.photo_path)}">Voir la photo</button>` : '<small>Pas de photo</small>'}
        <select data-status="${r.id}">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${r.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <button class="mini" data-req-calc="${r.id}">Ouvrir dans le calculateur</button></div></article>`).join('') || '<p class="hint">Aucune demande pour le moment.</p>';
  }
  $('#r-status').addEventListener('change', renderRequests);
  $('#r-refresh').addEventListener('click', loadRequests);
  $('#r-list').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.photo) {
      const w = window.open('', '_blank');
      const { data, error } = await sb.storage.from('quote-photos').createSignedUrl(b.dataset.photo, 600);
      if (error) { w?.close(); return toast(error.message, false); }
      if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
    }
    if (b.dataset.reqCalc) { const r = requests.find((x) => x.id === b.dataset.reqCalc); loadRequestInCalc(r); }
  });
  $('#r-list').addEventListener('change', async (e) => {
    const s = e.target.closest('[data-status]'); if (!s) return;
    const { error } = await sb.from('quote_requests').update({ status: s.value }).eq('id', s.dataset.status);
    if (error) return toast(error.message, false);
    const r = requests.find((x) => x.id === s.dataset.status); r.status = s.value; renderRequests(); toast('Statut mis à jour.');
  });

  /* ---------- Paramètres & calculateur ---------- */
  async function loadSettings() {
    const { data, error } = await sb.from('pricing_settings').select('*').eq('id', 1).single();
    if (error) return toast(`Paramètres : ${error.message}`, false);
    settings = data;
    const s = settings, ci = s.company_info || {};
    $('#c-rate').value = s.hourly_rate_eur; $('#c-travel').value = s.travel_cost_eur; $('#c-overhead').value = s.overhead_rate_pct;
    $('#c-margin').value = s.margin_rate_pct; $('#c-deposit-cover').checked = s.deposit_cover_purchases; $('#c-deposit-extra').value = s.extra_deposit_pct;
    $('#q-validity').value = s.quote_validity_days; $('#q-terms').value = ci.payment_terms || '';
    ['name', 'siret', 'address', 'city', 'phone', 'email', 'website', 'insurance'].forEach((k) => { const el = $(`#co-${k}`); if (el) el.value = ci[k] || ''; });
    calc();
  }
  $('#btn-save-settings').addEventListener('click', async () => {
    const ci = { ...(settings.company_info || {}) };
    ['name', 'siret', 'address', 'city', 'phone', 'email', 'website', 'insurance'].forEach((k) => { const el = $(`#co-${k}`); if (el) ci[k] = el.value.trim(); });
    ci.payment_terms = $('#q-terms').value.trim();
    const row = { hourly_rate_eur: num($('#c-rate').value), travel_cost_eur: num($('#c-travel').value), overhead_rate_pct: num($('#c-overhead').value), margin_rate_pct: num($('#c-margin').value),
      deposit_cover_purchases: $('#c-deposit-cover').checked, extra_deposit_pct: num($('#c-deposit-extra').value), quote_validity_days: parseInt($('#q-validity').value, 10) || 30,
      default_consumables_eur: settings.default_consumables_eur, default_install_hours: settings.default_install_hours, company_info: ci };
    const { data, error } = await sb.from('pricing_settings').update(row).eq('id', 1).select().single();
    if (error) return toast(error.message, false);
    settings = data; toast('Paramètres enregistrés par défaut.');
  });

  function fillProductSelects() {
    const opts = '<option value="">— Ligne libre —</option>' + products.map((p) => `<option value="${p.id}">${esc(p.internal_ref)} · ${esc(p.name)}</option>`).join('');
    $$('#lines select[name=product]').forEach((s) => { const v = s.value; s.innerHTML = opts; s.value = v; });
  }
  function addLine(pre = {}) {
    const tr = document.createElement('div'); tr.className = 'line';
    tr.innerHTML = `<div class="g-line">
      <label class="wide">Produit<select name="product"></select></label>
      <label class="wide">Désignation (sur le devis)<input name="label" placeholder="Ex. Volet roulant électrique 1200 × 1400"></label>
      <label>Réf.<input name="ref"></label><label>Dimensions / finition<input name="detail" placeholder="L × H, couleur, options"></label>
      <label>Qté<input name="qty" type="number" min="1" step="1" value="1"></label>
      <label>Achat unitaire €<input name="purchase" inputmode="decimal" placeholder="Prix à confirmer"></label>
      <label>Transport €<input name="shipping" inputmode="decimal" value="0"></label>
      <label>Consommables €<input name="consumables" inputmode="decimal" value="${settings?.default_consumables_eur ?? 25}"></label>
      <label>Pose (h)<input name="hours" inputmode="decimal" value="${settings?.default_install_hours ?? 3}"></label>
      <button type="button" class="mini danger" data-rm>Retirer</button></div><p class="line-note hint"></p>`;
    $('#lines').appendChild(tr); fillProductSelects();
    const sel = tr.querySelector('select[name=product]');
    sel.addEventListener('change', () => applyProduct(tr, sel.value));
    tr.querySelector('[data-rm]').addEventListener('click', () => { tr.remove(); calc(); });
    tr.addEventListener('input', calc);
    if (pre.productId) { sel.value = pre.productId; applyProduct(tr, pre.productId); }
    if (pre.detail) tr.querySelector('[name=detail]').value = pre.detail;
    calc(); return tr;
  }
  function applyProduct(tr, id) {
    const p = products.find((x) => x.id === id), note = tr.querySelector('.line-note');
    if (!p) { note.textContent = ''; return calc(); }
    const o = primary(p) || {};
    tr.querySelector('[name=label]').value = p.name; tr.querySelector('[name=ref]').value = p.internal_ref;
    tr.querySelector('[name=purchase]').value = o.price_status === 'verified' ? o.purchase_price_eur : '';
    tr.querySelector('[name=shipping]').value = o.shipping_cost_eur ?? 0;
    note.innerHTML = o.price_status === 'verified' ? `Prix fournisseur vérifié (${esc(o.supplier_name)}) : ${esc(o.price_basis || '')}` : `<b class="tbc">Prix à confirmer</b> — saisissez le prix confirmé par le fournisseur (${esc(o.supplier_name || '—')}). ${esc(o.price_basis || '')}`;
    calc();
  }
  function readLines() {
    return $$('#lines .line').map((tr) => {
      const g = (n) => tr.querySelector(`[name=${n}]`).value;
      return { product_id: g('product') || null, label: g('label').trim(), ref: g('ref').trim(), detail: g('detail').trim(), qty: Math.max(1, parseInt(g('qty'), 10) || 1),
        purchase: num(g('purchase')), purchase_missing: g('purchase').trim() === '', shipping: num(g('shipping')), consumables: num(g('consumables')), hours: num(g('hours')) };
    });
  }
  function compute() {
    const lines = readLines(), rate = num($('#c-rate').value), travel = num($('#c-travel').value);
    const c = num($('#c-overhead').value) / 100, mMode = $('#c-margin-mode').value, mVal = num($('#c-margin').value);
    let A = 0, T = 0, Cn = 0, Hh = 0;
    const lc = lines.map((l) => { const a = l.purchase * l.qty, t = l.shipping, cn = l.consumables * l.qty, h = l.hours * l.qty; A += a; T += t; Cn += cn; Hh += h; return a + t + cn + h * rate; });
    const pose = Hh * rate, CD = A + T + Cn + pose + travel;
    let P;
    if (mMode === 'pct') { const den = 1 - c - mVal / 100; P = den > 0.05 ? CD / den : NaN; } else { P = (c < 0.95) ? (CD + mVal) / (1 - c) : NaN; }
    const sumLc = lc.reduce((s, x) => s + x, 0) || 1;
    const linesOut = lines.map((l, i) => { const share = (lc[i] + travel * (lc[i] / sumLc)) / (CD || 1); const total = Math.round(P * share * 100) / 100; return { ...l, total, unit: Math.round((total / l.qty) * 100) / 100 }; });
    const Psum = Math.round(linesOut.reduce((s, l) => s + l.total, 0) * 100) / 100;
    const charges = Psum * c, margin = Psum - CD - charges;
    const purchases = A + T, extra = num($('#c-deposit-extra').value) / 100 * Psum;
    let deposit = ($('#c-deposit-cover').checked ? purchases : 0) + extra;
    deposit = Math.min(Psum, Math.ceil(deposit / 10) * 10);
    return { lines: linesOut, A, T, Cn, Hh, rate, pose, travel, CD, chargesPct: c * 100, charges, margin, marginMode: mMode, marginVal: mVal, P: Psum, purchases, deposit, depositPct: Psum ? deposit / Psum * 100 : 0, missing: lines.some((l) => l.purchase_missing) };
  }
  function calc() {
    const r = compute();
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    set('#r-A', eur(r.A)); set('#r-T', eur(r.T)); set('#r-Cn', eur(r.Cn)); set('#r-pose', `${eur(r.pose)} (${r.Hh.toLocaleString('fr-FR')} h × ${eur(r.rate)})`);
    set('#r-travel', eur(r.travel)); set('#r-CD', eur(r.CD)); set('#r-charges', `${eur(r.charges)} (${r.chargesPct.toLocaleString('fr-FR')} %)`);
    set('#r-margin', `${eur(r.margin)}${r.P ? ` (${(r.margin / r.P * 100).toFixed(1)} % du prix)` : ''}`); set('#r-P', isNaN(r.P) ? 'Paramètres incohérents' : eur(r.P));
    set('#r-deposit', `${eur(r.deposit)} (${r.depositPct.toFixed(0)} % — couvre achats + transport : ${eur(r.purchases)})`);
    $('#r-warn').hidden = !r.missing;
    return r;
  }
  ['#c-rate', '#c-travel', '#c-overhead', '#c-margin', '#c-margin-mode', '#c-deposit-cover', '#c-deposit-extra'].forEach((s) => $(s).addEventListener('input', calc));
  $('#c-margin-mode').addEventListener('change', () => { $('#c-margin-label').textContent = $('#c-margin-mode').value === 'pct' ? 'Marge commerciale (% du prix)' : 'Marge commerciale (€)'; calc(); });
  $('#btn-add-line').addEventListener('click', () => addLine());
  function loadRequestInCalc(r) {
    openTab('t-calc'); currentQuote = { request_id: r.id };
    $('#cl-name').value = r.customer_name || ''; $('#cl-phone').value = r.customer_phone || ''; $('#cl-email').value = r.customer_email || ''; $('#cl-city').value = r.city || ''; $('#cl-address').value = '';
    $('#lines').innerHTML = '';
    const detail = [r.width_mm && r.height_mm ? `${r.width_mm} × ${r.height_mm} mm` : '', r.selected_color, (r.selected_options || []).join(', ')].filter(Boolean).join(' · ');
    addLine({ productId: r.product_id || products.find((p) => p.internal_ref === r.internal_ref)?.id, detail });
    $('#q-notes').value = r.message ? `Demande client : ${r.message}` : '';
    toast('Demande chargée dans le calculateur.');
  }
  const client = () => ({ name: $('#cl-name').value.trim(), address: $('#cl-address').value.trim(), city: $('#cl-city').value.trim(), phone: $('#cl-phone').value.trim(), email: $('#cl-email').value.trim() });
  async function saveQuote() {
    const r = calc();
    if (!client().name) { toast('Nom du client requis.', false); return null; }
    if (!r.lines.length || isNaN(r.P)) { toast('Ajoutez au moins une ligne valide.', false); return null; }
    if (r.missing && !confirm('Au moins un prix d’achat est « à confirmer » (compté 0 €). Enregistrer quand même ?')) return null;
    const row = { quote_request_id: currentQuote?.request_id || null, customer_info: client(),
      items: r.lines.map(({ product_id, label, ref, detail, qty, unit, total }) => ({ product_id, label, ref, detail, qty, unit_price_eur: unit, total_eur: total })),
      calc_breakdown: { purchases_eur: r.A, shipping_eur: r.T, consumables_eur: r.Cn, install_hours: r.Hh, hourly_rate_eur: r.rate, install_eur: r.pose, travel_eur: r.travel, direct_cost_eur: r.CD, charges_pct: r.chargesPct, charges_eur: r.charges, margin_mode: r.marginMode, margin_value: r.marginVal, net_margin_eur: r.margin, lines_cost: r.lines.map(({ purchase, shipping, consumables, hours, qty }) => ({ purchase, shipping, consumables, hours, qty })), validity_days: parseInt($('#q-validity').value, 10) || 30, terms: $('#q-terms').value },
      total_sale_eur: r.P, deposit_eur: r.deposit, notes: $('#q-notes').value.trim() || null, status: 'brouillon' };
    const res = currentQuote?.id ? await sb.from('admin_quotes').update(row).eq('id', currentQuote.id).select().single() : await sb.from('admin_quotes').insert(row).select().single();
    if (res.error) { toast(res.error.message, false); return null; }
    currentQuote = { ...currentQuote, id: res.data.id, number: res.data.quote_number, created_at: res.data.created_at };
    $('#q-number').textContent = res.data.quote_number; toast(`Devis ${res.data.quote_number} enregistré.`); loadQuotes();
    return { row: res.data, r };
  }
  $('#btn-save-quote').addEventListener('click', saveQuote);
  $('#btn-new-quote').addEventListener('click', () => { currentQuote = null; $('#q-number').textContent = 'nouveau'; $('#lines').innerHTML = ''; ['#cl-name', '#cl-address', '#cl-city', '#cl-phone', '#cl-email', '#q-notes'].forEach((s) => { $(s).value = ''; }); addLine(); });
  $('#btn-pdf').addEventListener('click', async () => { const s = await saveQuote(); if (s) pdf(s.row, s.r); });

  async function loadQuotes() {
    const { data, error } = await sb.from('admin_quotes').select('id,quote_number,customer_info,total_sale_eur,deposit_eur,status,created_at').order('created_at', { ascending: false }).limit(50);
    if (error) return;
    $('#quotes-list').innerHTML = data.map((q) => `<li><b>${esc(q.quote_number)}</b> · ${esc(q.customer_info?.name)} · ${eur(q.total_sale_eur)} · ${fmtDate(q.created_at)} <button class="mini ghost" data-reopen="${q.id}">Rouvrir</button></li>`).join('') || '<li class="hint">Aucun devis enregistré.</li>';
  }
  $('#quotes-list').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-reopen]'); if (!b) return;
    const { data, error } = await sb.from('admin_quotes').select('*').eq('id', b.dataset.reopen).single();
    if (error) return toast(error.message, false);
    currentQuote = { id: data.id, number: data.quote_number, request_id: data.quote_request_id, created_at: data.created_at };
    $('#q-number').textContent = data.quote_number; const ci = data.customer_info || {};
    $('#cl-name').value = ci.name || ''; $('#cl-address').value = ci.address || ''; $('#cl-city').value = ci.city || ''; $('#cl-phone').value = ci.phone || ''; $('#cl-email').value = ci.email || '';
    $('#q-notes').value = data.notes || ''; $('#lines').innerHTML = '';
    const cb = data.calc_breakdown || {};
    (data.items || []).forEach((it, i) => { const tr = addLine({ productId: it.product_id, detail: it.detail }); const lc = (cb.lines_cost || [])[i] || {};
      tr.querySelector('[name=label]').value = it.label; tr.querySelector('[name=ref]').value = it.ref || ''; tr.querySelector('[name=qty]').value = it.qty;
      if (lc.purchase != null) tr.querySelector('[name=purchase]').value = lc.purchase; if (lc.shipping != null) tr.querySelector('[name=shipping]').value = lc.shipping;
      if (lc.consumables != null) tr.querySelector('[name=consumables]').value = lc.consumables; if (lc.hours != null) tr.querySelector('[name=hours]').value = lc.hours; });
    if (cb.travel_eur != null) $('#c-travel').value = cb.travel_eur; if (cb.hourly_rate_eur != null) $('#c-rate').value = cb.hourly_rate_eur;
    if (cb.charges_pct != null) $('#c-overhead').value = cb.charges_pct; if (cb.margin_mode) { $('#c-margin-mode').value = cb.margin_mode; $('#c-margin').value = cb.margin_value; }
    calc(); openTab('t-calc'); toast(`Devis ${data.quote_number} rouvert.`);
  });

  /* ---------- PDF ---------- */
  function pdf(q, r) {
    const { jsPDF } = window.jspdf; const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const ci = settings.company_info || {}, cl = q.customer_info || {}, W = 210, M = 14;
    const money = (n) => Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/\u202f|\u00a0/g, ' ') + ' EUR';
    doc.setFillColor(13, 13, 13); doc.rect(0, 0, W, 30, 'F'); doc.setFillColor(245, 196, 0); doc.rect(0, 30, W, 2, 'F');
    doc.setTextColor(245, 196, 0); doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.text("TB CONCEP'T ALU", M, 15);
    doc.setTextColor(255, 255, 255); doc.setFontSize(9); doc.setFont('helvetica', 'normal'); doc.text('Menuiserie aluminium, PVC et bois - Fourniture, pose et depannage - Herault (34)', M, 22);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16); doc.text('DEVIS', W - M, 15, { align: 'right' }); doc.setFontSize(10); doc.text(`N° ${q.quote_number}`, W - M, 22, { align: 'right' });
    doc.setTextColor(17, 17, 17); doc.setFontSize(9); doc.setFont('helvetica', 'normal');
    const date = new Date(q.created_at || Date.now()), days = q.calc_breakdown?.validity_days || 30, until = new Date(date.getTime() + days * 864e5);
    const left = [ci.name || "TB Concep'T Alu", ci.legal_form || 'Micro-entreprise', ci.address, ci.city, `Tel. ${ci.phone || ''}`, ci.email, ci.website, ci.siret ? `SIRET ${ci.siret}` : null].filter(Boolean);
    doc.text(left, M, 42);
    doc.setFont('helvetica', 'bold'); doc.text('Client', 120, 42); doc.setFont('helvetica', 'normal');
    doc.text([cl.name, cl.address, cl.city, cl.phone, cl.email].filter(Boolean), 120, 47);
    doc.text([`Date : ${date.toLocaleDateString('fr-FR')}`, `Validite : ${days} jours (jusqu'au ${until.toLocaleDateString('fr-FR')})`], 120, 75);
    doc.autoTable({ startY: 88, margin: { left: M, right: M }, head: [['Designation', 'Qte', 'PU net', 'Total net']],
      body: q.items.map((it) => [[it.label, it.ref ? `Ref. ${it.ref}` : '', it.detail].filter(Boolean).join('\n'), String(it.qty), money(it.unit_price_eur), money(it.total_eur)]),
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 2.5, lineColor: [216, 216, 216], lineWidth: 0.1 }, headStyles: { fillColor: [13, 13, 13], textColor: [245, 196, 0] },
      columnStyles: { 1: { halign: 'center', cellWidth: 14 }, 2: { halign: 'right', cellWidth: 30 }, 3: { halign: 'right', cellWidth: 32 } } });
    let y = doc.lastAutoTable.finalY + 6;
    doc.setFillColor(243, 243, 243); doc.rect(110, y, W - M - 110, 24, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Total net a payer', 114, y + 7); doc.text(money(q.total_sale_eur), W - M - 3, y + 7, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text('TVA non applicable, art. 293 B du CGI', 114, y + 12);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('Acompte a la commande', 114, y + 19); doc.text(money(q.deposit_eur), W - M - 3, y + 19, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text(`Solde a la fin des travaux : ${money(q.total_sale_eur - q.deposit_eur)}`, M, y + 7);
    y += 32;
    const terms = [q.calc_breakdown?.terms || ci.payment_terms, q.notes, ci.insurance ? `Assurance professionnelle : ${ci.insurance}` : null,
      'Devis gratuit. Prix etablis apres metre ; toute modification de dimensions ou d\'options fera l\'objet d\'un avenant.',
      'Photos et illustrations du site non contractuelles.'].filter(Boolean);
    doc.setFontSize(8.5); doc.text(doc.splitTextToSize(terms.join('\n'), W - 2 * M), M, y);
    y += 6 + doc.splitTextToSize(terms.join('\n'), W - 2 * M).length * 3.8;
    if (y > 245) { doc.addPage(); y = 20; }
    doc.setDrawColor(17, 17, 17); doc.rect(M, y, 85, 32); doc.rect(W - M - 85, y, 85, 32);
    doc.setFont('helvetica', 'bold'); doc.text("TB Concep'T Alu", M + 3, y + 6); doc.text('Bon pour accord - Client', W - M - 82, y + 6);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.text(['Date, signature et mention manuscrite', '« Devis recu avant l\'execution des travaux, bon pour accord »'], W - M - 82, y + 11);
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) { doc.setPage(i); doc.setFontSize(7); doc.setTextColor(90); doc.text(`${ci.name || "TB Concep'T Alu"} - ${ci.siret ? 'SIRET ' + ci.siret + ' - ' : ''}TVA non applicable, art. 293 B du CGI - ${ci.website || ''} - page ${i}/${pages}`, W / 2, 290, { align: 'center' }); }
    doc.save(`Devis-${q.quote_number}-${(cl.name || 'client').replace(/[^a-z0-9]+/gi, '-')}.pdf`);
  }
})();
