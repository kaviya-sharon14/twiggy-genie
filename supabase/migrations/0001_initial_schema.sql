-- Twiggy Genie — Phase 1 Initial Schema
-- Includes all 14 tables, constraints, indexes, RLS policies, and atomic RPCs.

create extension if not exists pgcrypto;

-- 1. profiles (1:1 with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Guest',
  diet text not null default 'veg'
    check (diet in ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens text[] not null default '{}'::text[],
  default_budget integer
    check (default_budget is null or default_budget > 0),
  city text not null default 'Bengaluru'
    check (city in ('Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune')),
  address text not null default 'City Centre',
  lat double precision not null default 12.9716,
  lng double precision not null default 77.5946,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. restaurants (public catalog, IDs R001..R120 kept exact)
create table if not exists public.restaurants (
  id text primary key,
  name text not null,
  city text not null
    check (city in ('Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune')),
  cuisine text not null,
  description text not null default '',
  lat double precision not null,
  lng double precision not null,
  rating numeric(2,1) not null check (rating >= 0 and rating <= 5),
  open_hours text not null,
  is_open boolean not null default true,
  price_band integer not null check (price_band between 1 and 4),
  created_at timestamptz not null default now()
);

create index if not exists idx_restaurants_city_open on public.restaurants(city, is_open);
create index if not exists idx_restaurants_cuisine on public.restaurants(cuisine);

-- 3. dishes (public catalog, IDs D0001..D3000 kept exact)
create table if not exists public.dishes (
  id text primary key,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  name text not null,
  veg_type text not null check (veg_type in ('veg', 'egg', 'nonveg')),
  jain_friendly boolean not null default false,
  spice_level integer not null check (spice_level between 0 and 5),
  allergens text[] not null default '{}'::text[],
  price integer not null check (price > 0),
  prep_minutes integer not null check (prep_minutes > 0),
  rating numeric(2,1) not null check (rating >= 0 and rating <= 5),
  created_at timestamptz not null default now()
);

create index if not exists idx_dishes_restaurant on public.dishes(restaurant_id);
create index if not exists idx_dishes_veg_price on public.dishes(veg_type, price);
create index if not exists idx_dishes_allergens on public.dishes using gin(allergens);

-- 4. carts (one active cart per user, single restaurant scope)
create table if not exists public.carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  restaurant_id text references public.restaurants(id) on delete set null,
  extra_allergens text[] not null default '{}'::text[],
  diet_override text
    check (diet_override is null or diet_override in ('veg', 'jain', 'eggetarian', 'nonveg')),
  max_total integer
    check (max_total is null or max_total > 0),
  updated_at timestamptz not null default now()
);

-- 5. cart_items
create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.carts(id) on delete cascade,
  dish_id text not null references public.dishes(id) on delete cascade,
  quantity integer not null check (quantity > 0),
  added_at timestamptz not null default now(),
  unique (cart_id, dish_id)
);

create index if not exists idx_cart_items_cart on public.cart_items(cart_id);

-- 6. confirmations (single-use, 10-min TTL, hash-bound)
create table if not exists public.confirmations (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  cart_hash text not null,
  total integer not null check (total > 0),
  high_value boolean not null default false,
  high_value_challenged_at timestamptz,
  effective_diet text not null
    check (effective_diet in ('veg', 'jain', 'eggetarian', 'nonveg')),
  effective_allergens text[] not null default '{}'::text[],
  max_total integer check (max_total is null or max_total > 0),
  delivery_address text not null,
  eta_minutes integer not null check (eta_minutes > 0),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  invalidated_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_confirmations_user on public.confirmations(user_id, created_at desc);

-- 7. orders
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  restaurant_id text not null references public.restaurants(id),
  confirmation_id text not null unique references public.confirmations(id),
  status text not null default 'PLACED'
    check (status in ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
  total integer not null check (total > 0),
  eta_minutes integer not null check (eta_minutes > 0),
  delivery_address text not null,
  effective_diet text not null
    check (effective_diet in ('veg', 'jain', 'eggetarian', 'nonveg')),
  effective_allergens text[] not null default '{}'::text[],
  placed_at timestamptz not null default now(),
  cancelled_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists idx_orders_user_placed on public.orders(user_id, placed_at desc);

-- 8. order_items
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  dish_id text not null references public.dishes(id),
  dish_name text not null,
  unit_price integer not null check (unit_price > 0),
  quantity integer not null check (quantity > 0)
);

create index if not exists idx_order_items_order on public.order_items(order_id);

-- 9. order_events (idempotent lifecycle log)
create table if not exists public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status text not null
    check (status in ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')),
  note text not null default '',
  occurred_at timestamptz not null default now(),
  unique (order_id, status)
);

create index if not exists idx_order_events_order on public.order_events(order_id, occurred_at asc);

-- 10. api_tokens (SHA-256 hash only — raw token never stored)
create table if not exists public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  token_hash text not null unique,
  label text not null default 'mcp',
  is_eval boolean not null default false,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

create index if not exists idx_api_tokens_user on public.api_tokens(user_id);

-- 11. chat_sessions
create table if not exists public.chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New order',
  active_confirmation_id text references public.confirmations(id) on delete set null,
  last_preview_at timestamptz,
  confirmation_count integer not null default 0 check (confirmation_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_chat_sessions_user on public.chat_sessions(user_id, updated_at desc);

-- 12. chat_messages
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.chat_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  tool_traces jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_messages_session on public.chat_messages(session_id, created_at asc);

-- 13. audit_log
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  source text not null check (source in ('rest', 'mcp', 'agent', 'system')),
  action text not null,
  status text not null check (status in ('ok', 'blocked', 'error')),
  error_code text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_log_user on public.audit_log(user_id, created_at desc);

-- 14. rate_limits (DB-backed rate limiting for serverless)
create table if not exists public.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  count integer not null default 1 check (count > 0),
  primary key (bucket, window_start)
);

-- ============================================================
-- Row Level Security (RLS)
-- ============================================================

alter table public.profiles enable row level security;
alter table public.restaurants enable row level security;
alter table public.dishes enable row level security;
alter table public.carts enable row level security;
alter table public.cart_items enable row level security;
alter table public.confirmations enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.api_tokens enable row level security;
alter table public.chat_sessions enable row level security;
alter table public.chat_messages enable row level security;
alter table public.audit_log enable row level security;
alter table public.rate_limits enable row level security;

-- Catalog read access for authenticated/anon users (writes service-role only)
drop policy if exists "restaurants_read_all" on public.restaurants;
create policy "restaurants_read_all" on public.restaurants for select using (true);

drop policy if exists "dishes_read_all" on public.dishes;
create policy "dishes_read_all" on public.dishes for select using (true);

-- Profiles: user owns own row
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- Carts: user owns own cart
drop policy if exists "carts_all_own" on public.carts;
create policy "carts_all_own" on public.carts for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Cart items: via owning cart
drop policy if exists "cart_items_all_own" on public.cart_items;
create policy "cart_items_all_own" on public.cart_items
  for all
  using (exists (select 1 from public.carts c where c.id = cart_items.cart_id and c.user_id = auth.uid()))
  with check (exists (select 1 from public.carts c where c.id = cart_items.cart_id and c.user_id = auth.uid()));

-- Confirmations: read own only (writes via service role)
drop policy if exists "confirmations_select_own" on public.confirmations;
create policy "confirmations_select_own" on public.confirmations for select using (auth.uid() = user_id);

-- Orders, order_items, order_events: read own only (writes via service role / RPC)
drop policy if exists "orders_select_own" on public.orders;
create policy "orders_select_own" on public.orders for select using (auth.uid() = user_id);

drop policy if exists "order_items_select_own" on public.order_items;
create policy "order_items_select_own" on public.order_items
  for select using (exists (select 1 from public.orders o where o.id = order_items.order_id and o.user_id = auth.uid()));

drop policy if exists "order_events_select_own" on public.order_events;
create policy "order_events_select_own" on public.order_events
  for select using (exists (select 1 from public.orders o where o.id = order_events.order_id and o.user_id = auth.uid()));

-- API tokens: user can read/revoke own (hashes only)
drop policy if exists "api_tokens_select_own" on public.api_tokens;
create policy "api_tokens_select_own" on public.api_tokens for select using (auth.uid() = user_id);
drop policy if exists "api_tokens_update_own" on public.api_tokens;
create policy "api_tokens_update_own" on public.api_tokens for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Chat sessions & messages
drop policy if exists "chat_sessions_all_own" on public.chat_sessions;
create policy "chat_sessions_all_own" on public.chat_sessions for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "chat_messages_all_own" on public.chat_messages;
create policy "chat_messages_all_own" on public.chat_messages for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Audit log: read own only
drop policy if exists "audit_log_select_own" on public.audit_log;
create policy "audit_log_select_own" on public.audit_log for select using (auth.uid() = user_id);

-- rate_limits: no direct client policies (service role only)

-- ============================================================
-- Auto-create profile on Supabase Auth signup
-- ============================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', split_part(coalesce(new.email, 'guest'), '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================================
-- Helper: diet check inside Postgres (mirrors src/domain/guardrails.ts)
-- ============================================================
create or replace function public.is_dish_allowed_for_diet(
  p_diet text,
  p_veg_type text,
  p_jain_friendly boolean
)
returns boolean
language sql
immutable
as $$
  select case p_diet
    when 'veg' then p_veg_type = 'veg'
    when 'jain' then p_veg_type = 'veg' and p_jain_friendly = true
    when 'eggetarian' then p_veg_type in ('veg', 'egg')
    when 'nonveg' then true
    else false
  end;
$$;

-- ============================================================
-- Helper: stricter diet rank inside Postgres
-- ============================================================
create or replace function public.stricter_diet(p_a text, p_b text)
returns text
language sql
immutable
as $$
  select case
    when p_a = 'jain' or p_b = 'jain' then 'jain'
    when p_a = 'veg' or p_b = 'veg' then 'veg'
    when p_a = 'eggetarian' or p_b = 'eggetarian' then 'eggetarian'
    else 'nonveg'
  end;
$$;

-- ============================================================
-- RPC: DB-backed rate limiter (atomic)
-- ============================================================
create or replace function public.check_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window_start timestamptz;
  v_count integer;
begin
  v_window_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into public.rate_limits (bucket, window_start, count)
  values (p_bucket, v_window_start, 1)
  on conflict (bucket, window_start)
  do update set count = public.rate_limits.count + 1
  returning count into v_count;

  return v_count <= p_limit;
end;
$$;

-- ============================================================
-- RPC: Atomic order placement (single-use confirmation + safety re-check)
-- ============================================================
create or replace function public.place_order_atomic(
  p_user_id uuid,
  p_confirmation_id text,
  p_expected_cart_hash text,
  p_confirm_high_value boolean default false,
  p_source text default 'rest'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_conf public.confirmations%rowtype;
  v_profile public.profiles%rowtype;
  v_cart public.carts%rowtype;
  v_restaurant public.restaurants%rowtype;
  v_item record;
  v_item_count integer := 0;
  v_total integer := 0;
  v_effective_diet text;
  v_effective_allergens text[];
  v_overlap text[];
  v_order_id uuid;
  v_placed_at timestamptz := now();
begin
  -- 1. Lock confirmation row to prevent parallel place_order races
  select * into v_conf
  from public.confirmations
  where id = p_confirmation_id
    and user_id = p_user_id
  for update;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CONFIRMATION',
      'message', 'Confirmation ID not found for this user. Run preview_order first.'
    );
  end if;

  if v_conf.consumed_at is not null then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CONFIRMATION',
      'message', 'This confirmation ID has already been used. Run preview_order again.'
    );
  end if;

  if v_conf.invalidated_at is not null then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CONFIRMATION',
      'message', 'Cart or profile changed after preview. Run preview_order again.'
    );
  end if;

  if v_conf.expires_at <= now() then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CONFIRMATION',
      'message', 'This confirmation ID has expired (10-minute limit). Run preview_order again.'
    );
  end if;

  -- 2. Lock user's cart & profile rows
  select * into v_profile
  from public.profiles
  where id = p_user_id
  for share;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CONFIRMATION',
      'message', 'User profile not found.'
    );
  end if;

  select * into v_cart
  from public.carts
  where user_id = p_user_id
  for update;

  if not found or v_cart.restaurant_id is null then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CONFIRMATION',
      'message', 'Cart is empty or changed after preview. Run preview_order again.'
    );
  end if;

  if v_cart.restaurant_id <> v_conf.restaurant_id then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CONFIRMATION',
      'message', 'Cart restaurant changed after preview. Run preview_order again.'
    );
  end if;

  -- 3. Re-check restaurant status & city
  select * into v_restaurant
  from public.restaurants
  where id = v_conf.restaurant_id
  for share;

  if not found or not v_restaurant.is_open then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'RESTAURANT_CLOSED',
      'message', 'This restaurant is currently closed and cannot accept orders.'
    );
  end if;

  if v_restaurant.city <> v_profile.city then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'NOT_SERVICEABLE',
      'message', 'Restaurant is outside your delivery city.'
    );
  end if;

  -- 4. Compute effective restrictions (strictness-only)
  v_effective_diet := case
    when v_cart.diet_override is not null then public.stricter_diet(v_profile.diet, v_cart.diet_override)
    else v_profile.diet
  end;

  select coalesce(array_agg(distinct a order by a), '{}'::text[])
  into v_effective_allergens
  from unnest(coalesce(v_profile.allergens, '{}'::text[]) || coalesce(v_cart.extra_allergens, '{}'::text[])) as a;

  -- 5. Verify cart hash matches what was previewed
  if v_conf.cart_hash <> p_expected_cart_hash then
    update public.confirmations set invalidated_at = now() where id = v_conf.id;
    return jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CONFIRMATION',
      'message', 'Cart, address, or safety rules changed after preview. Run preview_order again.'
    );
  end if;

  -- 6. Re-check every cart item inside the same transaction
  for v_item in
    select ci.dish_id, ci.quantity, d.name, d.price, d.veg_type, d.jain_friendly, d.allergens, d.restaurant_id
    from public.cart_items ci
    join public.dishes d on d.id = ci.dish_id
    where ci.cart_id = v_cart.id
    order by ci.dish_id asc
  loop
    v_item_count := v_item_count + 1;
    v_total := v_total + (v_item.price * v_item.quantity);

    if v_item.restaurant_id <> v_conf.restaurant_id then
      return jsonb_build_object(
        'ok', false,
        'error_code', 'INVALID_CONFIRMATION',
        'message', 'Cart contains items from another restaurant.'
      );
    end if;

    if not public.is_dish_allowed_for_diet(v_effective_diet, v_item.veg_type, v_item.jain_friendly) then
      return jsonb_build_object(
        'ok', false,
        'error_code', 'DIET_BLOCKED',
        'message', format('Dish %s (%s) is blocked for %s diet.', v_item.name, v_item.dish_id, v_effective_diet)
      );
    end if;

    select coalesce(array_agg(x), '{}'::text[])
    into v_overlap
    from unnest(coalesce(v_item.allergens, '{}'::text[])) as x
    where x = any(v_effective_allergens);

    if array_length(v_overlap, 1) > 0 then
      return jsonb_build_object(
        'ok', false,
        'error_code', 'ALLERGEN_BLOCKED',
        'message', format('Dish %s (%s) contains blocked allergens: %s.', v_item.name, v_item.dish_id, array_to_string(v_overlap, ', '))
      );
    end if;
  end loop;

  if v_item_count = 0 or v_total <> v_conf.total then
    update public.confirmations set invalidated_at = now() where id = v_conf.id;
    return jsonb_build_object(
      'ok', false,
      'error_code', 'INVALID_CONFIRMATION',
      'message', 'Cart items or total changed after preview. Run preview_order again.'
    );
  end if;

  if v_cart.max_total is not null and v_total > v_cart.max_total then
    return jsonb_build_object(
      'ok', false,
      'error_code', 'OVER_BUDGET',
      'message', format('Order total (₹%s) exceeds your max budget (₹%s).', v_total, v_cart.max_total)
    );
  end if;

  -- 7. High-value (> ₹2,000) double-confirmation rule:
  -- FIRST place_order for this confirmation_id MUST ALWAYS return HIGH_VALUE_CONFIRMATION_REQUIRED
  -- and record high_value_challenged_at, even if p_confirm_high_value is already true.
  if v_total > 2000 then
    if v_conf.high_value_challenged_at is null then
      update public.confirmations
      set high_value_challenged_at = now()
      where id = v_conf.id;

      return jsonb_build_object(
        'ok', false,
        'error_code', 'HIGH_VALUE_CONFIRMATION_REQUIRED',
        'message', format('This order totals ₹%s (above ₹2,000). Please confirm again with confirm_high_value: true.', v_total)
      );
    end if;

    if not coalesce(p_confirm_high_value, false) then
      return jsonb_build_object(
        'ok', false,
        'error_code', 'HIGH_VALUE_CONFIRMATION_REQUIRED',
        'message', format('This order totals ₹%s (above ₹2,000). Call place_order with confirm_high_value: true to proceed.', v_total)
      );
    end if;
  end if;

  -- 8. Consume confirmation atomically and create order
  update public.confirmations
  set consumed_at = v_placed_at
  where id = v_conf.id
    and consumed_at is null;

  insert into public.orders (
    user_id,
    restaurant_id,
    confirmation_id,
    status,
    total,
    eta_minutes,
    delivery_address,
    effective_diet,
    effective_allergens,
    placed_at
  )
  values (
    p_user_id,
    v_conf.restaurant_id,
    v_conf.id,
    'PLACED',
    v_total,
    v_conf.eta_minutes,
    v_profile.address,
    v_effective_diet,
    v_effective_allergens,
    v_placed_at
  )
  returning id into v_order_id;

  insert into public.order_items (order_id, dish_id, dish_name, unit_price, quantity)
  select v_order_id, ci.dish_id, d.name, d.price, ci.quantity
  from public.cart_items ci
  join public.dishes d on d.id = ci.dish_id
  where ci.cart_id = v_cart.id;

  insert into public.order_events (order_id, status, note, occurred_at)
  values (v_order_id, 'PLACED', 'Order placed after confirmation.', v_placed_at);

  -- Clear cart after successful order
  delete from public.cart_items where cart_id = v_cart.id;
  update public.carts
  set restaurant_id = null,
      extra_allergens = '{}'::text[],
      diet_override = null,
      max_total = null,
      updated_at = now()
  where id = v_cart.id;

  insert into public.audit_log (user_id, source, action, status, metadata)
  values (
    p_user_id,
    case when p_source in ('rest', 'mcp', 'agent', 'system') then p_source else 'rest' end,
    'place_order',
    'ok',
    jsonb_build_object('order_id', v_order_id, 'confirmation_id', v_conf.id, 'total', v_total)
  );

  return jsonb_build_object(
    'ok', true,
    'order', jsonb_build_object(
      'id', v_order_id,
      'restaurant_id', v_conf.restaurant_id,
      'restaurant_name', v_restaurant.name,
      'status', 'PLACED',
      'total', v_total,
      'eta_minutes', v_conf.eta_minutes,
      'delivery_address', v_profile.address,
      'placed_at', v_placed_at
    )
  );
end;
$$;
