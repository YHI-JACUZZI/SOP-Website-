-- The SOPs tab: department tiles that admins can edit, an HR department,
-- and a "General" mark for SOPs everyone in a department should know.
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run.
-- Safe to run more than once. It doesn't change any SOP, chart or permission.

-- How each department looks on the SOPs tab.
alter table public.departments add column if not exists icon    text;
alter table public.departments add column if not exists color   text;
alter table public.departments add column if not exists summary text;
alter table public.departments add column if not exists sort    int not null default 0;
alter table public.departments add column if not exists active  boolean not null default true;

insert into public.departments (name) values ('HR') on conflict (name) do nothing;

update public.departments d set
  icon    = coalesce(d.icon, v.icon),
  color   = coalesce(d.color, v.color),
  summary = coalesce(d.summary, v.summary),
  sort    = case when d.sort = 0 then v.sort else d.sort end
from (values
  ('Admin',      'building',  'admin', 'Contracts, financing, scheduling and closing out jobs.', 1),
  ('Marketing',  'megaphone', 'sales', 'Leads, campaigns and setting appointments.',             2),
  ('Sales',      'trend',     'sm',    'In-home appointments through to a signed contract.',     3),
  ('Production', 'hammer',    'wh',    'Everything from job start to install and closing.',      4),
  ('HR',         'bookOpen',  'prod',  'Hiring, onboarding, time off and people paperwork.',     5)
) as v(name, icon, color, summary, sort)
where d.name = v.name;

-- General: the basics everyone in the department should know, whatever their role.
alter table public.sops add column if not exists general boolean not null default false;
