/* Catalogue interactif TB Concept Alu — aucune donnée fournisseur/prix d'achat n'est chargée ici. */
(() => {
  const CFG = window.TB_SUPABASE || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const embedded = JSON.parse($('#catalog-data')?.textContent || '{"categories":[],"products":[]}');
  let categories = embedded.categories;
  let products = embedded.products;
  const state = { cat: 'all', q: '', material: '', type: '', avail: '' };

  const grid = $('#cat-grid'), count = $('#cat-count'), pills = $('#cat-pills');
  const catName = (slug) => categories.find((c) => c.slug === slug)?.name || '';
  const keySpecs = (p) => (p.tech_specs || []).slice(0, 3).map((s) => `${s.label} : ${s.value}`);

  function swatches(p) {
    const cols = (p.colors || []).filter((c) => c.hex);
    if (!cols.length) return (p.colors || []).length ? '<small>Nuancier sur rendez-vous</small>' : '';
    return cols.slice(0, 6).map((c) => `<i title="${esc(c.name)}" style="background:${esc(c.hex)}"></i>`).join('') + (cols.length > 6 ? `<small>+${cols.length - 6}</small>` : '');
  }
  function card(p) {
    const im = (p.images || [])[0] || {};
    const href = `?ref=${encodeURIComponent(p.internal_ref)}`;
    return `<article class="pcard" data-ref="${esc(p.internal_ref)}">
      <a class="pcard-stage" href="${href}" data-open="${esc(p.internal_ref)}" tabindex="-1" aria-hidden="true"><img src="${esc(im.thumb || im.url)}" srcset="${esc(im.thumb || im.url)} 480w, ${esc(im.url)} 1000w" sizes="(min-width:1040px) 380px, (min-width:640px) 45vw, 48vw" alt="${esc(im.alt)}" loading="lazy" decoding="async" width="480" height="360"></a>
      <div class="pcard-body">
        <div class="pcard-top"><span class="pcard-ref">${esc(p.internal_ref)}</span><span class="pcard-status${p.is_available ? '' : ' study'}">${p.is_available ? 'Disponible' : 'Sur étude'}</span></div>
        <span class="pcard-cat">${esc(catName(p.category))}</span>
        <h3><a href="${href}" data-open="${esc(p.internal_ref)}">${esc(p.name)}</a></h3>
        <ul class="pcard-specs">${(p.tech_specs || []).slice(0, 3).map((t) => `<li><span>${esc(t.label)}</span>${esc(t.value)}</li>`).join('')}</ul>
        <div class="swatches" aria-label="Coloris">${swatches(p)}</div>
        <a class="btn btn-sm pcard-cta" href="${href}" data-open="${esc(p.internal_ref)}">Configurer &amp; Devis</a>
      </div></article>`;
  }
  function filtered() {
    const q = state.q.trim().toLowerCase();
    return products.filter((p) => (state.cat === 'all' || p.category === state.cat)
      && (!state.material || (p.material || '').toLowerCase().includes(state.material))
      && (!state.type || (p.product_type || '').toLowerCase().includes(state.type))
      && (!state.avail || (state.avail === 'oui' ? p.is_available : !p.is_available))
      && (!q || [p.name, p.short_description, p.internal_ref, catName(p.category), p.material, p.product_type, ...(p.seo_keywords || [])].join(' ').toLowerCase().includes(q)));
  }
  function renderPills() {
    const n = (slug) => products.filter((p) => slug === 'all' || p.category === slug).length;
    pills.innerHTML = [{ slug: 'all', name: 'Tous' }, ...categories].map((c) =>
      `<button type="button" class="cat-pill" data-cat="${esc(c.slug)}" aria-pressed="${state.cat === c.slug}">${esc(c.name)}<span class="n">${n(c.slug)}</span></button>`).join('');
  }
  function renderFilters() {
    const uniq = (k) => [...new Set(products.map((p) => p[k]).filter(Boolean))].sort();
    const fill = (sel, vals, label) => { const cur = sel.value; sel.innerHTML = `<option value="">${label}</option>` + vals.map((v) => `<option value="${esc(v.toLowerCase())}">${esc(v)}</option>`).join(''); sel.value = cur; };
    fill($('#f-material'), uniq('material'), 'Tous matériaux');
    fill($('#f-type'), uniq('product_type'), 'Tous types / gammes');
  }
  function render() {
    const list = filtered();
    grid.innerHTML = list.length ? list.map(card).join('') : '<div class="cat-empty">Aucune référence ne correspond. Appelez-nous au 06 98 11 38 75 : nous trouvons la solution adaptée.</div>';
    count.textContent = `${list.length} référence${list.length > 1 ? 's' : ''} affichée${list.length > 1 ? 's' : ''}`;
    $$('.cat-pill', pills).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cat === state.cat)));
  }

  pills.addEventListener('click', (e) => { const b = e.target.closest('.cat-pill'); if (!b) return; state.cat = b.dataset.cat; const u = new URL(location); state.cat === 'all' ? u.searchParams.delete('cat') : u.searchParams.set('cat', state.cat); u.searchParams.delete('ref'); history.replaceState(null, '', u); render(); });
  $('#f-search').addEventListener('input', (e) => { state.q = e.target.value; render(); });
  $('#f-material').addEventListener('change', (e) => { state.material = e.target.value; render(); });
  $('#f-type').addEventListener('change', (e) => { state.type = e.target.value; render(); });
  $('#f-avail').addEventListener('change', (e) => { state.avail = e.target.value; render(); });
  grid.addEventListener('click', (e) => { const a = e.target.closest('[data-open]'); if (!a) return; e.preventDefault(); openProduct(a.dataset.open, true); });

  /* ---------- Fiche produit ---------- */
  const drawer = $('#pdrawer'), body = $('#pdrawer-body');
  let lastFocus = null;
  function highlights(p) {
    const hs = (p.tech_specs || []).filter((t) => String(t.value).length <= 16).slice(0, 3);
    return hs.length ? `<ul class="pd-highlights">${hs.map((t) => `<li><b>${esc(t.value)}</b><span>${esc(t.label)}</span></li>`).join('')}</ul>` : '';
  }
  function openProduct(ref, push) {
    const p = products.find((x) => x.internal_ref === ref);
    if (!p) return;
    lastFocus = document.activeElement;
    const imgs = p.images || [];
    const dc = p.dimensions_config || {};
    const dimInput = (k, label) => {
      const min = dc[`${k}_min`], max = dc[`${k}_max`];
      return `<div><label for="q-${k}">${label} (mm)</label><input id="q-${k}" name="${k}_mm" type="number" inputmode="numeric" ${min ? `min="${min}"` : 'min="100"'} ${max ? `max="${max}"` : 'max="20000"'} step="1" placeholder="${min && max ? `${min} – ${max}` : 'Cote en mm'}"><span class="hint">${min || max ? `Fabrication : ${min ? 'mini ' + min : ''}${min && max ? ' / ' : ''}${max ? 'maxi ' + max : ''} mm` : 'Sur mesure'}</span></div>`;
    };
    const hasDims = dc.width_min || dc.width_max || dc.height_min || dc.height_max || p.category !== 'vitrages-accessoires';
    body.innerHTML = `
      <div class="pd-grid">
        <div class="pd-gallery">
          <div class="pd-stage" id="pd-stage"><img id="pd-main" src="${esc(imgs[0]?.url)}" alt="${esc(imgs[0]?.alt)}" width="1000" height="750"></div>
          <p class="pd-colorline" id="pd-colorline" ${(p.colors || []).length ? '' : 'hidden'}><i id="pd-colordot"></i><span>Coloris sélectionné : <b id="pd-colorname">${esc((p.colors || [])[0]?.name || '')}</b></span></p>
          ${imgs.length > 1 ? `<div class="pd-thumbs">${imgs.map((im, i) => `<button type="button" data-i="${i}" aria-current="${i === 0}" aria-label="Visuel ${i + 1}"><img src="${esc(im.thumb || im.url)}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
          ${highlights(p)}
          <p class="pd-meta">Visuel produit non contractuel (rendu 3D studio) — finitions, profils et quincaillerie selon configuration retenue au devis.</p>
        </div>
        <div class="pd-info">
          <span class="pcard-ref">Réf. ${esc(p.internal_ref)} · ${esc(catName(p.category))}</span>
          <h2 id="pd-title">${esc(p.name)}</h2>
          <span class="pcard-status${p.is_available ? '' : ' study'}">${p.is_available ? 'Approvisionnement vérifié' : 'Sur étude — disponibilité confirmée au devis'}</span>
          <p class="pd-lead">${esc(p.commercial_description)}</p>
          <div class="pd-section"><h3>Caractéristiques techniques</h3>
            <table class="pd-specs"><tbody>${(p.tech_specs || []).map((s) => `<tr><th scope="row">${esc(s.label)}</th><td>${esc(s.value)}</td></tr>`).join('')}</tbody></table>
            <p class="hint" style="font-size:.8rem;color:var(--muted)">Valeurs annoncées par le fabricant, variables selon dimensions et configuration. Confirmées sur le devis.</p></div>
        </div>
      </div>
      <form class="pd-quote pd-form" id="pd-form" novalidate>
        <h3>Configurer &amp; demander un devis gratuit</h3>
        <p class="hint">Réponse sous 48 h ouvrées. Prix et faisabilité confirmés après métré. Intervention à Sète, Frontignan, Gigean, Villeveyrac, Clermont-l’Hérault et dans tout l’Hérault (34).</p>
        <input type="hidden" name="internal_ref" value="${esc(p.internal_ref)}">
        ${(p.colors || []).length ? `<div class="pd-section"><h3>Couleur / finition</h3><div class="color-picker">${p.colors.map((c, i) => `<label><input type="radio" name="color" value="${esc(c.name)}" data-hex="${esc(c.hex || '')}" ${i === 0 ? 'checked' : ''}><i ${c.hex ? `style="background:${esc(c.hex)}"` : ''}></i>${esc(c.name)}</label>`).join('')}</div></div>` : ''}
        ${hasDims ? `<div class="pd-section"><h3>Dimensions</h3><div class="dims">${dimInput('width', 'Largeur')}${dimInput('height', p.category === 'stores-bannes' ? 'Avancée' : p.category === 'pergolas' ? 'Profondeur' : 'Hauteur')}</div>${dc.note ? `<p class="hint">${esc(dc.note)}</p>` : ''}</div>` : ''}
        ${(p.options || []).length ? `<div class="pd-section"><h3>Options</h3><div class="opt-list">${p.options.map((o) => `<label><input type="checkbox" name="options" value="${esc(o.label)}">${esc(o.label)}</label>`).join('')}</div></div>` : ''}
        <div class="pd-section"><h3>Vos coordonnées</h3>
          <div class="row2"><div class="field"><label for="q-name">Nom *</label><input id="q-name" name="name" required autocomplete="name" maxlength="120"></div>
          <div class="field"><label for="q-city">Commune *</label><input id="q-city" name="city" required autocomplete="address-level2" maxlength="100" placeholder="Sète, Frontignan…"></div></div>
          <div class="row2"><div class="field"><label for="q-phone">Téléphone</label><input id="q-phone" name="phone" type="tel" autocomplete="tel" maxlength="30"></div>
          <div class="field"><label for="q-email">E-mail</label><input id="q-email" name="email" type="email" autocomplete="email" maxlength="200"></div></div>
          <p class="hint">Téléphone ou e-mail obligatoire.</p>
          <div class="field"><label for="q-msg">Votre projet</label><textarea id="q-msg" name="message" rows="3" maxlength="3000" placeholder="Quantité, étage, remplacement ou neuf, contraintes…"></textarea></div>
          <div class="field"><label for="q-photo">Photo de l’installation existante (facultatif)</label><input id="q-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" capture="environment"><span class="hint">JPG, PNG, WebP ou HEIC, 5 Mo maximum. Visible uniquement par TB Concep’T Alu.</span></div>
          <input type="text" name="website" class="visually-hidden" tabindex="-1" autocomplete="off" aria-hidden="true">
          <label class="opt-list" style="display:flex;gap:.5rem;font-weight:400"><input type="checkbox" name="consent" required style="width:auto;margin-top:.25rem"> J’accepte que TB Concep’T Alu utilise ces informations pour me recontacter au sujet de ma demande (voir <a href="/confidentialite/">confidentialité</a>).</label>
        </div>
        <button class="btn" type="submit" style="width:100%;margin-top:.6rem">Envoyer ma demande de devis</button>
        <div id="pd-msg" role="status" aria-live="polite"></div>
      </form>`;
    $$('.pd-thumbs button', body).forEach((b) => b.addEventListener('click', () => {
      const im = imgs[+b.dataset.i]; $('#pd-main').src = im.url; $('#pd-main').alt = im.alt;
      $$('.pd-thumbs button', body).forEach((x) => x.setAttribute('aria-current', String(x === b)));
    }));
    $('#pd-form').addEventListener('submit', (e) => submitQuote(e, p));
    const setColor = (inp) => {
      if (!inp) return; const hex = inp.dataset.hex;
      $('#pd-colorname').textContent = inp.value;
      $('#pd-colordot').style.background = hex || 'repeating-linear-gradient(45deg,#ddd 0 3px,#fff 3px 6px)';
      $('#pd-stage').style.setProperty('--tint', hex || 'transparent');
      $('#pd-stage').classList.toggle('tinted', !!hex);
    };
    $$('input[name="color"]', body).forEach((r) => r.addEventListener('change', () => setColor(r)));
    setColor($('input[name="color"]:checked', body));
    $('#pdrawer-title').textContent = p.internal_ref;
    drawer.classList.add('is-open'); drawer.setAttribute('aria-hidden', 'false'); document.body.classList.add('no-scroll');
    $('.pdrawer-panel', drawer).scrollTop = 0; $('.pdrawer-close', drawer).focus();
    if (push) { const u = new URL(location); u.searchParams.set('ref', ref); history.pushState({ ref }, '', u); }
    document.title = `${p.name} (${p.internal_ref}) | Catalogue TB Concept Alu`;
  }
  function closeProduct(push = true) {
    drawer.classList.remove('is-open'); drawer.setAttribute('aria-hidden', 'true'); document.body.classList.remove('no-scroll');
    if (push) { const u = new URL(location); if (u.searchParams.has('ref')) { u.searchParams.delete('ref'); history.pushState({}, '', u); } }
    document.title = 'Catalogue menuiseries Hérault : volets, fenêtres, portes | TB Concept Alu';
    lastFocus?.focus?.();
  }
  $$('[data-close]', drawer).forEach((el) => el.addEventListener('click', () => closeProduct()));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drawer.classList.contains('is-open')) closeProduct(); });
  window.addEventListener('popstate', () => { const r = new URL(location).searchParams.get('ref'); r ? openProduct(r, false) : closeProduct(false); });

  /* ---------- Envoi de la demande ---------- */
  const H = () => ({ apikey: CFG.key, Authorization: `Bearer ${CFG.key}` });
  async function uploadPhoto(file) {
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
    const path = `incoming/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${ext}`;
    const r = await fetch(`${CFG.url}/storage/v1/object/quote-photos/${path}`, { method: 'POST', headers: { ...H(), 'Content-Type': file.type || 'image/jpeg', 'x-upsert': 'false' }, body: file });
    if (!r.ok) throw new Error('upload ' + r.status);
    return path;
  }
  async function submitQuote(e, p) {
    e.preventDefault();
    const f = e.target, fd = new FormData(f), msg = $('#pd-msg'), btn = f.querySelector('button[type=submit]');
    const show = (t, ok) => { msg.className = `form-msg ${ok ? 'ok' : 'err'}`; msg.textContent = t; };
    if (fd.get('website')) return;
    const name = (fd.get('name') || '').trim(), phone = (fd.get('phone') || '').trim(), email = (fd.get('email') || '').trim(), city = (fd.get('city') || '').trim();
    if (name.length < 2 || !city) return show('Merci d’indiquer votre nom et votre commune.', false);
    if (!phone && !email) return show('Merci d’indiquer un téléphone ou un e-mail.', false);
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return show('Adresse e-mail invalide.', false);
    if (!fd.get('consent')) return show('Merci de cocher la case d’accord pour être recontacté.', false);
    const w = fd.get('width_mm') ? parseInt(fd.get('width_mm'), 10) : null, h = fd.get('height_mm') ? parseInt(fd.get('height_mm'), 10) : null;
    const file = fd.get('photo');
    if (file && file.size) {
      if (file.size > 5 * 1024 * 1024) return show('La photo dépasse 5 Mo. Merci d’en choisir une plus légère.', false);
      if (!/^image\//.test(file.type || 'image/')) return show('Le fichier doit être une image.', false);
    }
    btn.disabled = true; btn.textContent = 'Envoi en cours…';
    let photo_path = null, saved = false, notified = false;
    try { if (file && file.size) photo_path = await uploadPhoto(file); } catch (err) { console.warn(err); }
    const live = products.find((x) => x.internal_ref === p.internal_ref) || p;
    const row = { product_id: live.id || null, internal_ref: p.internal_ref, customer_name: name, customer_email: email || null, customer_phone: phone || null, city,
      selected_color: fd.get('color') || null, width_mm: Number.isFinite(w) ? w : null, height_mm: Number.isFinite(h) ? h : null,
      selected_options: fd.getAll('options'), message: (fd.get('message') || '').trim() || null, photo_path, consent: true };
    try {
      const r = await fetch(`${CFG.url}/rest/v1/quote_requests`, { method: 'POST', headers: { ...H(), 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify(row) });
      saved = r.ok; if (!r.ok) console.warn('quote_requests', r.status, await r.text());
    } catch (err) { console.warn(err); }
    try {
      const nf = new URLSearchParams({ 'form-name': 'demande-catalogue', reference: p.internal_ref, produit: p.name, nom: name, telephone: phone, email, commune: city,
        couleur: row.selected_color || '', largeur_mm: row.width_mm ?? '', hauteur_mm: row.height_mm ?? '', options: row.selected_options.join(' | '), message: row.message || '', photo: photo_path ? 'oui (espace admin)' : 'non' });
      const r2 = await fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: nf.toString() });
      notified = r2.ok;
    } catch (err) { console.warn(err); }
    btn.disabled = false; btn.textContent = 'Envoyer ma demande de devis';
    if (saved || notified) {
      f.reset(); show(`Merci ${name} ! Votre demande pour ${p.internal_ref} est bien reçue${photo_path ? ' avec votre photo' : ''}. Nous vous recontactons sous 48 h ouvrées.`, true);
      window.gtag?.('event', 'generate_lead', { item_id: p.internal_ref });
    } else show('L’envoi a échoué. Appelez-nous au 06 98 11 38 75 ou écrivez à contact@conceptalu34.fr.', false);
  }

  /* ---------- Données à jour depuis Supabase (lecture publique, produits publiés) ---------- */
  async function refresh() {
    if (!CFG.url) return;
    try {
      const h = H();
      const [rc, rp] = await Promise.all([
        fetch(`${CFG.url}/rest/v1/catalog_categories?select=id,slug,name,description,sort_order&order=sort_order`, { headers: h }),
        fetch(`${CFG.url}/rest/v1/catalog_products?select=id,internal_ref,category_id,slug,name,short_description,commercial_description,material,product_type,tech_specs,colors,dimensions_config,options,images,is_available,seo_keywords,sort_order&is_published=eq.true&order=sort_order`, { headers: h })]);
      if (!rc.ok || !rp.ok) return;
      const cats = await rc.json(), prods = await rp.json();
      if (!cats.length || !prods.length) return;
      const slugById = Object.fromEntries(cats.map((c) => [c.id, c.slug]));
      categories = cats; products = prods.map((p) => ({ ...p, category: slugById[p.category_id] }));
      renderPills(); renderFilters(); render();
    } catch (err) { console.warn('Catalogue hors ligne, données intégrées utilisées', err); }
  }

  const params = new URL(location).searchParams;
  if (params.get('cat') && categories.some((c) => c.slug === params.get('cat'))) state.cat = params.get('cat');
  renderPills(); renderFilters(); render();
  if (params.get('ref')) openProduct(params.get('ref'), false);
  refresh();
})();
