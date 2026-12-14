-- Sub-types under a product line, e.g. Jacuzzi: Sam's Club, Home Depot,
-- YHI Jacuzzi. They show as a dropdown under each product line tab on the
-- Processes map, and admins can tag chart steps with them.
-- Paste this whole file into Supabase, SQL Editor, New query, then click Run.
-- Run 0012 first. Safe to run more than once.

alter table public.product_lines
  add column if not exists parent_key text references public.product_lines(key) on delete cascade;

insert into public.product_lines (key, name, sort, parent_key) values
  ('jac-sams', 'Sam''s Club',  1, 'jac'),
  ('jac-hd',   'Home Depot',   2, 'jac'),
  ('jac-yhi',  'YHI Jacuzzi',  3, 'jac')
on conflict (key) do nothing;

-- Check: should list the three Jacuzzi sub-types.
select key, name, parent_key from public.product_lines where parent_key is not null order by parent_key, sort;
