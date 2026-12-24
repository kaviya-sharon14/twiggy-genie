-- Explicit schema & table grants for Supabase roles (RLS still enforces per-user ownership for authenticated)
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

grant select on public.restaurants, public.dishes to anon, authenticated;
grant select, insert, update, delete on
  public.profiles,
  public.carts,
  public.cart_items,
  public.confirmations,
  public.orders,
  public.order_items,
  public.order_events,
  public.api_tokens,
  public.chat_sessions,
  public.chat_messages,
  public.audit_log
to authenticated;
