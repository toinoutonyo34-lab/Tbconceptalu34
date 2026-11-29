-- TB Concept Alu — Phase 1 : catalogue public + espace admin privé + devis
-- Principe : aucune donnée fournisseur / coût / marge dans les tables lisibles par anon.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ---------- Admins ----------
create table public.admin_users (
  email text primary key check (email = lower(email)),
  role text not null default 'owner',
  created_at timestamptz not null default now()
);
-- L'e-mail administrateur est inséré séparément (hors dépôt public) :
-- insert into public.admin_users(email, role) values ('<email-admin>','owner');

-- Admin = utilisateur connecté dont l'e-mail CONFIRMÉ figure dans admin_users.
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from auth.users u
    join public.admin_users a on a.email = lower(u.email)
    where u.id = (select auth.uid())
      and u.email_confirmed_at is not null
      and coalesce(u.is_anonymous, false) = false
  );
$$;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

create or replace function private.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;

-- ---------- Catalogue public ----------
create table public.catalog_categories (
  id smallint generated always as identity primary key,
  slug text not null unique,
  name text not null,
  description text,
  sort_order smallint not null default 0,
  seo_title text,
  seo_description text
);

create table public.catalog_products (
  id uuid primary key default gen_random_uuid(),
  internal_ref text not null unique check (internal_ref ~ '^TB-[A-Z]{2,4}-[0-9]{3}$'),
  category_id smallint not null references public.catalog_categories(id),
  slug text not null unique,
  name text not null,
  short_description text,
  commercial_description text,
  material text,
  product_type text,
  tech_specs jsonb not null default '[]'::jsonb,
  colors jsonb not null default '[]'::jsonb,
  dimensions_config jsonb not null default '{}'::jsonb,
  options jsonb not null default '[]'::jsonb,
  images jsonb not null default '[]'::jsonb,
  is_available boolean not null default false,
  is_published boolean not null default false,
  seo_keywords text[] not null default '{}',
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index catalog_products_category_idx on public.catalog_products(category_id);
create index catalog_products_published_idx on public.catalog_products(is_published) where is_published;
create trigger catalog_products_updated before update on public.catalog_products
  for each row execute function private.set_updated_at();

-- ---------- Demandes de devis (anon INSERT uniquement) ----------
create table public.quote_requests (
  id uuid primary key default gen_random_uuid(),
  product_id uuid references public.catalog_products(id) on delete set null,
  internal_ref text check (char_length(internal_ref) <= 20),
  customer_name text not null check (char_length(customer_name) between 2 and 120),
  customer_email text check (customer_email is null or (char_length(customer_email) <= 200 and customer_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  customer_phone text check (customer_phone is null or char_length(customer_phone) <= 30),
  city text check (city is null or char_length(city) <= 100),
  selected_color text check (selected_color is null or char_length(selected_color) <= 100),
  width_mm integer check (width_mm is null or width_mm between 100 and 20000),
  height_mm integer check (height_mm is null or height_mm between 100 and 20000),
  selected_options jsonb not null default '[]'::jsonb check (jsonb_typeof(selected_options) = 'array' and pg_column_size(selected_options) < 4000),
  message text check (message is null or char_length(message) <= 3000),
  photo_path text check (photo_path is null or (photo_path like 'incoming/%' and char_length(photo_path) <= 200)),
  consent boolean not null default false,
  status text not null default 'nouveau' check (status in ('nouveau','en_cours','devis_envoye','gagne','perdu','archive')),
  created_at timestamptz not null default now(),
  check (customer_email is not null or customer_phone is not null)
);
create index quote_requests_product_idx on public.quote_requests(product_id);
create index quote_requests_created_idx on public.quote_requests(created_at desc);

-- ---------- Données privées (admin uniquement) ----------
create table public.supplier_offers (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.catalog_products(id) on delete cascade,
  is_primary boolean not null default false,
  supplier_name text not null,
  supplier_country text not null,
  product_url text not null,
  manufacturer_ref text,
  alternative_suppliers jsonb not null default '[]'::jsonb,
  purchase_price_eur numeric(10,2),
  price_status text not null default 'to_confirm' check (price_status in ('verified','to_confirm')),
  price_basis text,
  shipping_cost_eur numeric(10,2),
  lead_time_days text,
  warranty text,
  certifications text[] not null default '{}',
  verified_specs jsonb not null default '{}'::jsonb,
  photo_license_notes text,
  sourcing_notes text,
  last_verified_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (price_status = 'to_confirm' or purchase_price_eur is not null)
);
create index supplier_offers_product_idx on public.supplier_offers(product_id);
create unique index supplier_offers_one_primary on public.supplier_offers(product_id) where is_primary;

create table public.supplier_search_cache (
  id uuid primary key default gen_random_uuid(),
  query_key text not null unique,
  supplier_country text,
  source_url text,
  raw_summary jsonb not null default '{}'::jsonb,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days'
);

create table public.pricing_settings (
  id smallint primary key default 1 check (id = 1),
  default_consumables_eur numeric(10,2) not null default 25,
  hourly_rate_eur numeric(10,2) not null default 45,
  default_install_hours numeric(6,2) not null default 3,
  travel_cost_eur numeric(10,2) not null default 30,
  overhead_rate_pct numeric(5,2) not null default 25,
  margin_rate_pct numeric(5,2) not null default 30,
  deposit_cover_purchases boolean not null default true,
  extra_deposit_pct numeric(5,2) not null default 0,
  quote_validity_days integer not null default 30,
  company_info jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create trigger pricing_settings_updated before update on public.pricing_settings
  for each row execute function private.set_updated_at();
insert into public.pricing_settings(id, company_info) values (1, jsonb_build_object(
  'name','TB Concep''T Alu',
  'legal_form','Micro-entreprise',
  'activity','Fourniture, pose et dépannage de menuiseries',
  'city','Sète — Hérault (34)',
  'phone','06 98 11 38 75',
  'email','contact@conceptalu34.fr',
  'website','conceptalu34.fr',
  'siret','10902038800012',
  'vat_mention','TVA non applicable, art. 293 B du CGI',
  'payment_terms','Acompte à la commande, solde à la fin de la pose.'
));

create sequence public.admin_quote_seq;
create table public.admin_quotes (
  id uuid primary key default gen_random_uuid(),
  quote_number text not null unique default ('TB-' || to_char(now(),'YYYY') || '-' || lpad(nextval('public.admin_quote_seq')::text, 4, '0')),
  quote_request_id uuid references public.quote_requests(id) on delete set null,
  customer_info jsonb not null default '{}'::jsonb,
  items jsonb not null default '[]'::jsonb,
  calc_breakdown jsonb not null default '{}'::jsonb,
  total_sale_eur numeric(10,2),
  deposit_eur numeric(10,2),
  notes text,
  status text not null default 'brouillon' check (status in ('brouillon','envoye','accepte','refuse','archive')),
  created_at timestamptz not null default now()
);
create index admin_quotes_request_idx on public.admin_quotes(quote_request_id);

-- ---------- RLS ----------
alter table public.admin_users enable row level security;
alter table public.catalog_categories enable row level security;
alter table public.catalog_products enable row level security;
alter table public.quote_requests enable row level security;
alter table public.supplier_offers enable row level security;
alter table public.supplier_search_cache enable row level security;
alter table public.pricing_settings enable row level security;
alter table public.admin_quotes enable row level security;

-- Privilèges de table (défense en profondeur)
revoke all on public.admin_users, public.supplier_offers, public.supplier_search_cache,
  public.pricing_settings, public.admin_quotes, public.quote_requests,
  public.catalog_categories, public.catalog_products from anon, authenticated;
revoke all on sequence public.admin_quote_seq from anon;

grant select on public.catalog_categories, public.catalog_products to anon, authenticated;
grant insert on public.quote_requests to anon, authenticated;
grant select, update, delete on public.quote_requests to authenticated;
grant insert, update, delete on public.catalog_categories, public.catalog_products to authenticated;
grant select, insert, update, delete on public.supplier_offers, public.supplier_search_cache, public.admin_quotes to authenticated;
grant select, update on public.pricing_settings to authenticated;
grant select on public.admin_users to authenticated;
grant usage on sequence public.admin_quote_seq to authenticated;

-- Catalogue : lecture publique des produits publiés, écriture admin
create policy categories_read on public.catalog_categories for select to anon, authenticated using (true);
create policy categories_admin_ins on public.catalog_categories for insert to authenticated with check ((select private.is_admin()));
create policy categories_admin_upd on public.catalog_categories for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy categories_admin_del on public.catalog_categories for delete to authenticated using ((select private.is_admin()));

create policy products_read_published on public.catalog_products for select to anon using (is_published);
create policy products_read_auth on public.catalog_products for select to authenticated using (is_published or (select private.is_admin()));
create policy products_admin_ins on public.catalog_products for insert to authenticated with check ((select private.is_admin()));
create policy products_admin_upd on public.catalog_products for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy products_admin_del on public.catalog_products for delete to authenticated using ((select private.is_admin()));

-- Demandes de devis : insertion publique contrôlée, lecture admin
create policy quote_requests_public_insert on public.quote_requests for insert to anon, authenticated
  with check (status = 'nouveau' and consent);
create policy quote_requests_admin_sel on public.quote_requests for select to authenticated using ((select private.is_admin()));
create policy quote_requests_admin_upd on public.quote_requests for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy quote_requests_admin_del on public.quote_requests for delete to authenticated using ((select private.is_admin()));

-- Tables privées : admin uniquement
create policy admin_users_self on public.admin_users for select to authenticated using ((select private.is_admin()));

create policy offers_admin_all on public.supplier_offers for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy cache_admin_all on public.supplier_search_cache for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy quotes_admin_all on public.admin_quotes for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy pricing_admin_sel on public.pricing_settings for select to authenticated using ((select private.is_admin()));
create policy pricing_admin_upd on public.pricing_settings for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------- Storage : photos d'installation existante ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('quote-photos','quote-photos', false, 5242880, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "quote-photos public upload" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'quote-photos' and (storage.foldername(name))[1] = 'incoming');
create policy "quote-photos admin read" on storage.objects for select to authenticated
  using (bucket_id = 'quote-photos' and (select private.is_admin()));
create policy "quote-photos admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'quote-photos' and (select private.is_admin()));
