-- Lock down all functions in schema public:
-- Only service_role may execute them; revoke from PUBLIC, anon, and authenticated,
-- and alter default privileges so future functions stay locked down too.

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public
  revoke execute on functions from public, anon, authenticated;

alter default privileges in schema public
  grant execute on functions to service_role;
