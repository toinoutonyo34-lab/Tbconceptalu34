#!/usr/bin/env node
// Génère /catalogue/, /admin/ et les redirections à partir du gabarit de la page d'accueil (design C).
// Données publiques : Supabase (lecture anon, produits publiés) sinon data/catalog-public.json.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const wr = (p, s) => { fs.mkdirSync(path.dirname(path.join(root, p)), {recursive: true}); fs.writeFileSync(path.join(root, p), s); };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const V = '20261129b';
const SITE = 'https://conceptalu34.fr';
const cfgSrc = rd('assets/supabase-config.js');
const URL_ = cfgSrc.match(/url:\s*"([^"]+)"/)[1], KEY = cfgSrc.match(/key:\s*"([^"]+)"/)[1];

async function loadData() {
  try {
    const h = {apikey: KEY, Authorization: `Bearer ${KEY}`};
    const [c, p] = await Promise.all([
      fetch(`${URL_}/rest/v1/catalog_categories?select=id,slug,name,description,sort_order&order=sort_order`, {headers: h}).then((r) => r.json()),
      fetch(`${URL_}/rest/v1/catalog_products?select=id,internal_ref,category_id,slug,name,short_description,commercial_description,material,product_type,tech_specs,colors,dimensions_config,options,images,is_available,seo_keywords,sort_order&is_published=eq.true&order=sort_order`, {headers: h}).then((r) => r.json())]);
    if (Array.isArray(c) && Array.isArray(p) && p.length) {
      const slug = Object.fromEntries(c.map((x) => [x.id, x.slug]));
      return {categories: c, products: p.map((x) => ({...x, category: slug[x.category_id]}))};
    }
  } catch (e) { console.warn('Supabase indisponible, JSON local utilisé', e.message); }
  const d = JSON.parse(rd('data/catalog-public.json'));
  return {categories: d.categories, products: d.products.filter((p) => p.is_published)};
}

const home = rd('index.html');
const headerStart = home.indexOf('<a class="skip-link"');
const header = home.slice(headerStart, home.indexOf('<main'));
const footer = home.slice(home.indexOf('</main>') + 7, home.indexOf('<script', home.indexOf('</main>')));
const setActive = (h, href) => h.replace(/ aria-current="page"/g, '').replace(/class="nav-link is-active"/g, 'class="nav-link"')
  .replaceAll(`<a class="nav-link" href="${href}">`, `<a aria-current="page" class="nav-link is-active" href="${href}">`);
const gsv = (home.match(/<meta name="google-site-verification"[^>]*>/) || [''])[0];

function headTags({title, desc, canonical, robots = 'index,follow', css = []}) {
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"/><meta content="width=device-width,initial-scale=1,viewport-fit=cover" name="viewport"/><meta content="#0d0d0d" name="theme-color"/><title>${esc(title)}</title><meta content="${esc(desc)}" name="description"/><meta content="${robots}" name="robots"/>${canonical ? `<link href="${canonical}" rel="canonical"/>` : ''}<link href="/assets/favicon.svg" rel="icon" type="image/svg+xml"/><link href="/favicon.ico" rel="icon" sizes="32x32"/><link href="/apple-touch-icon.png" rel="apple-touch-icon"/><link href="/assets/site.css?v=20261122e" rel="stylesheet"/><link href="/assets/redesign.css?v=20261129a" rel="stylesheet"/>${css.map((c) => `<link href="${c}?v=${V}" rel="stylesheet"/>`).join('')}${robots.startsWith('index') ? gsv : ''}`;
}

const {categories, products} = await loadData();
const catName = (s) => categories.find((c) => c.slug === s)?.name || '';
const sw = (p) => { const cols = (p.colors || []).filter((c) => c.hex); if (!cols.length) return (p.colors || []).length ? '<small>Nuancier sur rendez-vous</small>' : ''; return cols.slice(0, 6).map((c) => `<i title="${esc(c.name)}" style="background:${esc(c.hex)}"></i>`).join('') + (cols.length > 6 ? `<small>+${cols.length - 6}</small>` : ''); };
const card = (p) => { const im = p.images?.[0] || {}; const href = `/catalogue/?ref=${encodeURIComponent(p.internal_ref)}`; const r = esc(p.internal_ref); return `<article class="pcard" data-ref="${r}"><a class="pcard-stage" href="${href}" data-open="${r}" tabindex="-1" aria-hidden="true"><img src="${esc(im.thumb || im.url)}" srcset="${esc(im.thumb || im.url)} 480w, ${esc(im.url)} 1000w" sizes="(min-width:1040px) 380px, (min-width:640px) 45vw, 48vw" alt="${esc(im.alt)}" loading="lazy" decoding="async" width="480" height="360"></a><div class="pcard-body"><div class="pcard-top"><span class="pcard-ref">${r}</span><span class="pcard-status${p.is_available ? '' : ' study'}">${p.is_available ? 'Disponible' : 'Sur étude'}</span></div><span class="pcard-cat">${esc(catName(p.category))}</span><h3><a href="${href}" data-open="${r}">${esc(p.name)}</a></h3><ul class="pcard-specs">${(p.tech_specs || []).slice(0, 3).map((t) => `<li><span>${esc(t.label)}</span>${esc(t.value)}</li>`).join('')}</ul><div class="swatches" aria-label="Coloris">${sw(p)}</div><a class="btn btn-sm pcard-cta" href="${href}" data-open="${r}">Configurer &amp; Devis</a></div></article>`; };

const ld = {
  '@context': 'https://schema.org',
  '@graph': [
    {'@type': 'BreadcrumbList', itemListElement: [{'@type': 'ListItem', position: 1, name: 'Accueil', item: `${SITE}/`}, {'@type': 'ListItem', position: 2, name: 'Catalogue', item: `${SITE}/catalogue/`}]},
    {'@type': 'ItemList', name: 'Catalogue menuiseries TB Concept Alu — Hérault', numberOfItems: products.length,
      itemListElement: products.map((p, i) => ({'@type': 'ListItem', position: i + 1, item: {'@type': 'Product', name: p.name, sku: p.internal_ref, description: p.short_description, category: catName(p.category), material: p.material || undefined,
        image: (p.images || []).map((im) => SITE + im.url), url: `${SITE}/catalogue/?ref=${p.internal_ref}`}}))},
  ],
};
const embedded = JSON.stringify({categories, products}).replace(/</g, '\\u003c');
const netlifyForm = `<form name="demande-catalogue" data-netlify="true" netlify-honeypot="website" hidden>${['reference', 'produit', 'nom', 'telephone', 'email', 'commune', 'couleur', 'largeur_mm', 'hauteur_mm', 'options', 'message', 'photo', 'website'].map((n) => `<input name="${n}">`).join('')}</form>`;
const cityLinks = '<a href="/menuiserie-sete/">Sète</a>, Frontignan, Gigean, Villeveyrac, <a href="/menuiserie-clermont-herault/">Clermont-l’Hérault</a>, <a href="/menuiserie-montpellier/">Montpellier</a>, <a href="/menuiserie-beziers/">Béziers</a>';

const catalogue = `${headTags({title: 'Catalogue menuiseries Hérault : volets, fenêtres, portes | TB Concept Alu', desc: `Catalogue de ${products.length} menuiseries sélectionnées : volets roulants solaires et électriques, fenêtres PVC et alu, portes, baies, moustiquaires, portes de garage, portails, stores, pergolas. Devis gratuit à Sète, Frontignan, Gigean, Villeveyrac, Clermont-l’Hérault.`, canonical: `${SITE}/catalogue/`, css: ['/assets/catalogue.css']})}
<script type="application/ld+json">${JSON.stringify(ld)}</script></head><body>${setActive(header, '/catalogue/')}<main id="contenu">
<section class="cat-hero"><div class="shell"><span class="kicker kicker-light">CATALOGUE · HÉRAULT (34)</span>
<h1>Menuiseries &amp; fermetures<br>sur mesure</h1>
<p>Une sélection de références réelles de fabricants européens, choisies par TB Concep’T Alu : caractéristiques vérifiées, couleurs, dimensions et options. Configurez votre produit et recevez un devis gratuit, pose comprise, à ${cityLinks} et dans tout l’Hérault.</p>
<div class="cat-stats"><span>${products.length} références</span><span>${categories.length} familles</span><span>Devis gratuit sous 48 h</span></div></div></section>
<div class="cat-toolbar"><div class="shell"><div class="cat-pills" id="cat-pills" role="toolbar" aria-label="Familles de produits"></div>
<div class="cat-filters"><label class="visually-hidden" for="f-search">Rechercher</label><input id="f-search" type="search" placeholder="Rechercher : volet solaire, baie, TB-FE-001…" autocomplete="off">
<label class="visually-hidden" for="f-material">Matériau</label><select id="f-material"><option value="">Tous matériaux</option></select>
<label class="visually-hidden" for="f-type">Type</label><select id="f-type"><option value="">Tous types / gammes</option></select>
<label class="visually-hidden" for="f-avail">Disponibilité</label><select id="f-avail"><option value="">Toutes disponibilités</option><option value="oui">Approvisionnement vérifié</option><option value="non">Sur étude</option></select></div></div></div>
<section class="cat-main"><div class="shell"><p class="cat-count" id="cat-count" aria-live="polite">${products.length} références</p>
<div class="cat-grid" id="cat-grid">${products.map(card).join('')}</div></div>
</section><div class="cat-legal"><div class="shell"><p><b>Visuels produits non contractuels</b> : rendus 3D studio réalisés pour TB Concep’T Alu, ils illustrent le type de produit et ne représentent ni un modèle fabricant exact ni un chantier réalisé. Caractéristiques communiquées par les fabricants, confirmées sur devis après métré. Prix sur devis — TVA non applicable, art. 293 B du CGI.</p></div></div>
<section class="section section-gray"><div class="shell"><span class="kicker">POSE PAR UN ARTISAN LOCAL</span><h2>Fourniture, pose et dépannage dans l’Hérault</h2><p>TB Concep’T Alu intervient à Sète, Frontignan, Balaruc, Gigean, Poussan, Villeveyrac, Mèze, Clermont-l’Hérault, Montpellier, Béziers et alentours : prise de cotes, conseil, fourniture, pose soignée et service après-vente.</p><div class="actions"><a class="btn" href="/devis/">Demander un devis</a><a class="btn btn-secondary" href="tel:+33698113875">06 98 11 38 75</a></div></div></section>
</main>
<div class="pdrawer" id="pdrawer" aria-hidden="true" role="dialog" aria-modal="true" aria-labelledby="pdrawer-title"><div class="pdrawer-bg" data-close></div><div class="pdrawer-panel"><div class="pdrawer-head"><strong id="pdrawer-title">Fiche produit</strong><button class="pdrawer-close" type="button" data-close aria-label="Fermer la fiche">×</button></div><div id="pdrawer-body"></div></div></div>
${netlifyForm}
<script type="application/json" id="catalog-data">${embedded}</script>
${footer}<script defer src="/assets/app.js?v=20261122e"></script><script defer src="/assets/consent.js?v=20261122e"></script><script defer src="/assets/supabase-config.js?v=${V}"></script><script defer src="/assets/catalogue.js?v=${V}"></script></body></html>
`;
wr('catalogue/index.html', catalogue);

const admin = `${headTags({title: 'Espace administrateur | TB Concept Alu', desc: 'Espace privé.', canonical: '', robots: 'noindex,nofollow,noarchive', css: ['/assets/admin.css']})}<meta name="referrer" content="no-referrer"/></head><body>${setActive(header, '/admin/')}<main id="contenu" class="adm"><div class="shell">
<section id="v-login" hidden><div class="card"><span class="kicker">ESPACE PRIVÉ</span><h1>Connexion administrateur</h1>
<p class="hint">Accès réservé à TB Concep’T Alu. Aucune donnée n’est chargée avant authentification.</p>
<label for="l-email">E-mail administrateur</label><input id="l-email" type="email" autocomplete="username">
<button class="btn" id="btn-magic" type="button" style="width:100%;margin-top:.7rem">Recevoir un lien de connexion</button>
<label for="l-otp">Code reçu par e-mail (si présent)</label><div style="display:flex;gap:.4rem"><input id="l-otp" inputmode="numeric" autocomplete="one-time-code" maxlength="10"><button class="mini" id="btn-otp" type="button">Valider</button></div>
<div class="or">ou</div>
<label for="l-pass">Mot de passe</label><input id="l-pass" type="password" autocomplete="current-password">
<button class="btn btn-secondary" id="btn-pass" type="button" style="width:100%;margin-top:.7rem">Connexion par mot de passe</button>
<p class="hint" id="l-msg" role="status" aria-live="polite"></p></div></section>
<section id="v-denied" hidden><div class="card"><h1>Accès refusé</h1><p>Le compte <b id="denied-email"></b> n’est pas administrateur.</p><button class="btn" type="button" data-logout>Se déconnecter</button></div></section>
<section id="v-app" hidden>
<div class="adm-bar"><div><span class="kicker">ESPACE PRIVÉ · TB CONCEP’T ALU</span><h1 style="margin:0">Pilotage catalogue &amp; devis</h1></div><div><span class="who" id="who"></span> <button class="mini ghost" id="btn-setpass" type="button">Définir mon mot de passe</button> <button class="mini" type="button" data-logout>Déconnexion</button></div></div>
<div class="tabs" role="tablist"><button class="tab" role="tab" data-tab="t-cat" aria-selected="true">Catalogue &amp; fournisseurs</button><button class="tab" role="tab" data-tab="t-req" aria-selected="false">Demandes de devis<span class="badge" id="tab-req-badge"></span></button><button class="tab" role="tab" data-tab="t-calc" aria-selected="false">Calculateur &amp; devis PDF</button></div>
<div class="tabpanel" id="t-cat"><div class="toolbar"><input id="p-search" type="search" placeholder="Filtrer : réf., produit, fournisseur…"><button class="mini" id="btn-new-product" type="button">+ Nouvelle référence</button><span class="hint" id="p-stats"></span></div>
<div class="scroll-x"><table id="p-table"><thead><tr><th>Réf.</th><th>Produit</th><th>Fournisseur / lien</th><th>Réf. fabricant</th><th>Prix d’achat</th><th>Livraison / délai</th><th>Garantie / certif.</th><th>Vérifié</th><th></th></tr></thead><tbody></tbody></table></div></div>
<div class="tabpanel" id="t-req" hidden><div class="toolbar"><select id="r-status"><option value="">Tous statuts</option><option value="nouveau">Nouveaux</option><option value="en_cours">En cours</option><option value="devis_envoye">Devis envoyé</option><option value="gagne">Gagnés</option><option value="perdu">Perdus</option><option value="archive">Archivés</option></select><button class="mini ghost" id="r-refresh" type="button">Actualiser</button><span class="hint" id="r-count"></span></div><div id="r-list"></div></div>
<div class="tabpanel" id="t-calc" hidden><div class="calc-grid"><div>
<fieldset><legend>Client</legend><div class="g3"><label>Nom<input id="cl-name"></label><label>Téléphone<input id="cl-phone"></label><label>E-mail<input id="cl-email"></label></div><div class="g3"><label style="grid-column:span 2">Adresse du chantier<input id="cl-address"></label><label>Ville<input id="cl-city"></label></div></fieldset>
<fieldset><legend>Lignes du devis</legend><div id="lines"></div><button class="mini" id="btn-add-line" type="button">+ Ajouter une ligne</button></fieldset>
<fieldset><legend>Paramètres de calcul</legend><div class="g3">
<label>Taux horaire pose (€/h)<input id="c-rate" inputmode="decimal"></label><label>Déplacement (€)<input id="c-travel" inputmode="decimal"></label><label>Charges professionnelles (% du prix)<input id="c-overhead" inputmode="decimal"></label>
<label>Mode de marge<select id="c-margin-mode"><option value="pct">% du prix de vente</option><option value="eur">Montant en €</option></select></label><label><span id="c-margin-label">Marge commerciale (% du prix)</span><input id="c-margin" inputmode="decimal"></label><label>Acompte supplémentaire (% du prix)<input id="c-deposit-extra" inputmode="decimal"></label></div>
<label class="inline"><input type="checkbox" id="c-deposit-cover"> L’acompte couvre au minimum les achats + transport</label>
<p class="hint">Charges : cotisations sociales micro-entreprise et frais fixes, à ajuster selon votre taux réel. Prix de vente = coût direct ÷ (1 − charges − marge).</p></fieldset>
<fieldset><legend>Conditions &amp; entreprise</legend><div class="g3"><label>Validité (jours)<input id="q-validity" type="number" min="1"></label><label style="grid-column:span 2">Conditions de paiement<input id="q-terms"></label></div>
<label>Notes sur le devis<textarea id="q-notes" rows="2"></textarea></label>
<div class="g3"><label>Raison sociale<input id="co-name"></label><label>SIRET<input id="co-siret"></label><label>Téléphone<input id="co-phone"></label><label>Adresse<input id="co-address"></label><label>Ville<input id="co-city"></label><label>E-mail<input id="co-email"></label><label>Site<input id="co-website"></label><label style="grid-column:span 2">Assurance décennale (assureur, n° contrat, zone)<input id="co-insurance" placeholder="Obligatoire sur les devis de travaux"></label></div>
<button class="mini ghost" id="btn-save-settings" type="button">Enregistrer ces paramètres par défaut</button></fieldset>
<h3>Devis récents</h3><ul id="quotes-list"></ul></div>
<aside class="results" aria-live="polite"><h3>Devis n° <span id="q-number">nouveau</span></h3><dl>
<dt>Coût d’achat</dt><dd id="r-A">—</dd><dt>Transport / livraison</dt><dd id="r-T">—</dd><dt>Consommables</dt><dd id="r-Cn">—</dd><dt>Temps de pose</dt><dd id="r-pose">—</dd><dt>Déplacement</dt><dd id="r-travel">—</dd>
<dt><b>Coût de revient</b></dt><dd id="r-CD">—</dd><dt>Charges professionnelles</dt><dd id="r-charges">—</dd><dt>Marge nette</dt><dd id="r-margin">—</dd>
<dt><b>Prix de vente final</b><br><small class="hint">TVA non applicable, art. 293 B du CGI</small></dt><dd class="big" id="r-P">—</dd><dt>Acompte nécessaire</dt><dd id="r-deposit">—</dd></dl>
<p class="warn" id="r-warn" hidden>Au moins un prix d’achat est « à confirmer » : il est compté 0 € tant qu’il n’est pas saisi.</p>
<button class="btn" id="btn-save-quote" type="button">Enregistrer le devis</button><button class="btn btn-ghost-light" id="btn-pdf" type="button">Générer le PDF</button><button class="mini ghost" id="btn-new-quote" type="button" style="width:100%;margin-top:.5rem">Nouveau devis</button>
<p class="hint">Le PDF client n’affiche jamais les prix d’achat, fournisseurs ni marges.</p></aside></div></div>
</section></div></main>
<dialog id="dlg"><div class="dlg-head"><h2 id="dlg-title"></h2><button class="mini" id="dlg-close" type="button" aria-label="Fermer">×</button></div><div id="dlg-body"></div></dialog><div class="toast" id="toast" role="status"></div>
${footer}<script defer src="/assets/app.js?v=20261122e"></script><script defer src="/assets/vendor/supabase-js-2.119.2.min.js"></script><script defer src="/assets/vendor/jspdf-4.2.1.umd.min.js"></script><script defer src="/assets/vendor/jspdf-autotable-5.0.9.min.js"></script><script defer src="/assets/supabase-config.js?v=${V}"></script><script defer src="/assets/admin.js?v=${V}"></script></body></html>
`;
wr('admin/index.html', admin);

// Anciennes pages : redirections propres, aucune donnée fournisseur.
const redirectPage = (to, title) => `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="robots" content="noindex,follow"><title>${title}</title><link rel="canonical" href="${SITE}${to}"><meta http-equiv="refresh" content="0;url=${to}"></head><body><p><a href="${to}">${title}</a></p></body></html>\n`;
wr('produits/index.html', redirectPage('/catalogue/', 'Catalogue TB Concept Alu'));
wr('fournisseurs/index.html', redirectPage('/catalogue/', 'Catalogue TB Concept Alu'));
wr('catalogue/fenetres/index.html', redirectPage('/catalogue/?cat=fenetres', 'Fenêtres — catalogue'));
wr('catalogue/portes/index.html', redirectPage('/catalogue/?cat=portes-entree', 'Portes d’entrée — catalogue'));
wr('catalogue/baies-vitrees/index.html', redirectPage('/catalogue/?cat=baies-vitrees', 'Baies vitrées — catalogue'));

// Lien « Catalogue » dans la navigation de toutes les pages.
const pages = fs.readdirSync(root, {withFileTypes: true}).filter((d) => d.isDirectory() && fs.existsSync(path.join(root, d.name, 'index.html'))).map((d) => `${d.name}/index.html`).concat('index.html', '404.html');
const walk = (dir) => fs.readdirSync(path.join(root, dir), {withFileTypes: true}).flatMap((d) => d.isDirectory() ? walk(path.join(dir, d.name)) : d.name === 'index.html' ? [path.join(dir, d.name)] : []);
const all = new Set([...pages, ...['services', 'menuiserie-sete'].flatMap((d) => fs.existsSync(path.join(root, d)) ? walk(d) : [])]);
let n = 0;
for (const p of all) {
  if (!fs.existsSync(path.join(root, p))) continue;
  let s = rd(p);
  if (s.includes('href="/catalogue/">Catalogue</a>') || !s.includes('href="/services/">Services</a>')) continue;
  s = s.replace(/(<a (?:aria-current="page" )?class="nav-link(?: is-active)?" href="\/services\/">Services<\/a>)/g, '$1\n<a class="nav-link" href="/catalogue/">Catalogue</a>');
  wr(p, s); n++;
}
// Sitemap
let sm = rd('sitemap.xml');
if (!sm.includes('/catalogue/')) { sm = sm.replace('</urlset>', `  <url><loc>${SITE}/catalogue/</loc><changefreq>weekly</changefreq><priority>0.8</priority></url>\n</urlset>`); wr('sitemap.xml', sm); }
console.log(`Pages générées : catalogue (${products.length} produits), admin, 5 redirections ; navigation mise à jour sur ${n} pages.`);
