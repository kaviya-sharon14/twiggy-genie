-- Fix spice_level constraint to match official dishes.json values (0..5)
alter table public.dishes drop constraint if exists dishes_spice_level_check;
alter table public.dishes add constraint dishes_spice_level_check check (spice_level between 0 and 5);
