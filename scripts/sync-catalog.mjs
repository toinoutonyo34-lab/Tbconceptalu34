#!/usr/bin/env node
// Synchronise le catalogue TB Concept Alu vers Supabase.
//   node scripts/sync-catalog.mjs --sql out.sql   -> génère un SQL idempotent (à exécuter dans l'éditeur SQL Supabase)
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/sync-catalog.mjs --push
// Aucune clé n'est stockée dans ce fichier. Les données fournisseurs sont lues dans private-data/ (gitignoré).
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJSON = (p, fallback) => fs.existsSync(path.join(root, p)) ? JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')) : fallback;
const pub = readJSON('data/catalog-public.json');
const priv = readJSON('private-data/supplier-offers.json', {offers: []});
const cache = readJSON('docs/supplier-cache.json', {entries: []});
if (!pub) { console.error('data/catalog-public.json manquant'); process.exit(1); }

// Garde-fou : rien de privé dans le JSON public.
const forbidden = ['supplier', 'purchase', 'product_url', 'manufacturer_ref', 'price'];
for (const p of pub.products) for (const k of Object.keys(p)) if (forbidden.some(f => k.includes(f))) throw new Error(`Champ privé ${k} dans ${p.internal_ref}`);
for (const p of pub.products) if (!/^TB-[A-Z]{2,4}-\d{3}$/.test(p.internal_ref)) throw new Error('Réf invalide ' + p.internal_ref);
for (const o of priv.offers) if (o.price_status === 'verified' && o.purchase_price_eur == null) throw new Error('Prix vérifié sans montant ' + o.internal_ref);

const tag = 'tbjson' + Date.now().toString(36);
const lit = v => `$${tag}$${JSON.stringify(v)}$${tag}$::jsonb`;

function buildSQL() {
  return `-- Généré par scripts/sync-catalog.mjs le ${new Date().toISOString()}
begin;
insert into public.catalog_categories (slug, name, description, sort_order, seo_title, seo_description)
select c->>'slug', c->>'name', c->>'description', (c->>'sort_order')::smallint, c->>'seo_title', c->>'seo_description'
from jsonb_array_elements(${lit(pub.categories)}) c
on conflict (slug) do update set name = excluded.name, description = excluded.description, sort_order = excluded.sort_order, seo_title = excluded.seo_title, seo_description = excluded.seo_description;

insert into public.catalog_products (internal_ref, category_id, slug, name, short_description, commercial_description, material, product_type, tech_specs, colors, dimensions_config, options, images, is_available, is_published, seo_keywords, sort_order)
select p->>'internal_ref', cat.id, p->>'slug', p->>'name', p->>'short_description', p->>'commercial_description', p->>'material', p->>'product_type',
  p->'tech_specs', p->'colors', p->'dimensions_config', p->'options', p->'images', (p->>'is_available')::boolean, (p->>'is_published')::boolean,
  array(select jsonb_array_elements_text(p->'seo_keywords')), (ord)::smallint
from jsonb_array_elements(${lit(pub.products)}) with ordinality as t(p, ord)
join public.catalog_categories cat on cat.slug = p->>'category'
on conflict (internal_ref) do update set category_id = excluded.category_id, slug = excluded.slug, name = excluded.name, short_description = excluded.short_description,
  commercial_description = excluded.commercial_description, material = excluded.material, product_type = excluded.product_type, tech_specs = excluded.tech_specs,
  colors = excluded.colors, dimensions_config = excluded.dimensions_config, options = excluded.options, images = excluded.images,
  is_available = excluded.is_available, is_published = excluded.is_published, seo_keywords = excluded.seo_keywords, sort_order = excluded.sort_order;
${priv.offers.length ? `
delete from public.supplier_offers so using public.catalog_products cp
 where so.product_id = cp.id and so.is_primary and cp.internal_ref in (select o->>'internal_ref' from jsonb_array_elements(${lit(priv.offers)}) o);
insert into public.supplier_offers (product_id, is_primary, supplier_name, supplier_country, product_url, manufacturer_ref, alternative_suppliers, purchase_price_eur, price_status, price_basis, shipping_cost_eur, lead_time_days, warranty, certifications, verified_specs, photo_license_notes, last_verified_at)
select cp.id, coalesce((o->>'is_primary')::boolean, true), o->>'supplier_name', o->>'supplier_country', o->>'product_url', o->>'manufacturer_ref', coalesce(o->'alternative_suppliers','[]'::jsonb),
  (o->>'purchase_price_eur')::numeric, o->>'price_status', o->>'price_basis', (o->>'shipping_cost_eur')::numeric, o->>'lead_time_days', o->>'warranty',
  array(select jsonb_array_elements_text(coalesce(o->'certifications','[]'::jsonb))), coalesce(o->'verified_specs','{}'::jsonb), o->>'photo_license_notes', (o->>'last_verified_at')::timestamptz
from jsonb_array_elements(${lit(priv.offers)}) o join public.catalog_products cp on cp.internal_ref = o->>'internal_ref';` : '-- (aucune offre privée trouvée dans private-data/)'}
${cache.entries.length ? `
insert into public.supplier_search_cache (query_key, supplier_country, source_url, raw_summary)
select e->>'query_key', e->>'supplier_country', e->>'source_url', coalesce(e->'raw_summary','{}'::jsonb)
from jsonb_array_elements(${lit(cache.entries)}) e
on conflict (query_key) do update set supplier_country = excluded.supplier_country, source_url = excluded.source_url, raw_summary = excluded.raw_summary, fetched_at = now(), expires_at = now() + interval '90 days';` : ''}
commit;
`;
}

async function push() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) { console.error('SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requis (variables d’environnement).'); process.exit(1); }
  const h = {apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=representation'};
  const up = async (table, rows, onConflict) => {
    const r = await fetch(`${url}/rest/v1/${table}?on_conflict=${onConflict}`, {method: 'POST', headers: h, body: JSON.stringify(rows)});
    if (!r.ok) throw new Error(`${table}: ${r.status} ${await r.text()}`);
    return r.json();
  };
  const cats = await up('catalog_categories', pub.categories, 'slug');
  const catId = Object.fromEntries(cats.map(c => [c.slug, c.id]));
  const prods = await up('catalog_products', pub.products.map(({category, ...p}, i) => ({...p, category_id: catId[category], sort_order: i + 1})), 'internal_ref');
  const pid = Object.fromEntries(prods.map(p => [p.internal_ref, p.id]));
  for (const {internal_ref, ...o} of priv.offers) {
    await fetch(`${url}/rest/v1/supplier_offers?product_id=eq.${pid[internal_ref]}&is_primary=eq.true`, {method: 'DELETE', headers: h});
    await up('supplier_offers', [{...o, product_id: pid[internal_ref]}], 'id');
  }
  if (cache.entries.length) await up('supplier_search_cache', cache.entries, 'query_key');
  console.log(`OK : ${cats.length} catégories, ${prods.length} produits, ${priv.offers.length} offres, ${cache.entries.length} entrées de cache.`);
}

// Vérifie que chaque visuel public (rendu studio /assets/catalogue/<ref>.webp + miniature) existe bien dans le dépôt.
const missing = pub.products.flatMap((p) => (p.images || []).flatMap((im) => [im.url, im.thumb]).filter(Boolean)
  .filter((u) => u.startsWith('/') && !fs.existsSync(path.join(root, u.replace(/^\//, '')))));
if (missing.length) { console.error('Visuels manquants :', missing.join(', ')); process.exit(1); }
const args = process.argv.slice(2);
if (args[0] === '--sql') { const out = args[1] || 'private-data/sync.sql'; fs.writeFileSync(path.join(root, out), buildSQL()); console.log('SQL écrit dans', out); }
else if (args[0] === '--push') await push();
else console.log('Usage : --sql [fichier] | --push');
