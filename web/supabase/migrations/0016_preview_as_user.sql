-- Preview as a user: lets an admin look at the site exactly as a role or a
-- person sees it. Previews are look only: the database refuses every change.
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run
-- ("Run without RLS" if it asks). Safe to run more than once.
-- To switch previews off again:
--   alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';

-- The role whose rules apply: the previewed role during a role preview,
-- otherwise the signed-in person's own role. Only preview_as() below sets
-- app.preview_role, and only for admins.
create or replace function public.my_role_id()
returns int
language sql stable security definer set search_path = public
as $$
  select coalesce(
    nullif(current_setting('app.preview_role', true), '')::int,
    (select role_id from profiles where id = auth.uid() and active)
  );
$$;

-- Same answers as before, now all based on my_role_id() so previews apply to them.
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from roles r where r.id = public.my_role_id() and r.is_admin);
$$;

create or replace function public.managed_department_id()
returns int
language sql stable security definer set search_path = public
as $$
  select r.department_id from roles r where r.id = public.my_role_id() and r.is_manager;
$$;

create or replace function public.my_department_id()
returns int
language sql stable security definer set search_path = public
as $$
  select r.department_id from roles r where r.id = public.my_role_id();
$$;

-- Runs before every website request. Does nothing unless the site asks for a
-- preview by sending "x-preview-as: person:<id>" or "x-preview-as: role:<id>".
create or replace function public.preview_as()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target text := nullif(current_setting('request.headers', true), '')::json ->> 'x-preview-as';
  who uuid := '00000000-0000-0000-0000-000000000000'; -- a role preview is nobody in particular
  claims jsonb;
begin
  if target is null or target = '' then
    return;
  end if;
  if not public.is_admin() then
    raise insufficient_privilege using message = 'Only admins can preview the site as someone else.';
  end if;

  if target ~ '^role:[0-9]{1,9}$' then
    if not exists (select 1 from public.roles r where r.id = substr(target, 6)::int and not r.is_admin) then
      raise insufficient_privilege using message = 'That role cannot be previewed.';
    end if;
    perform set_config('app.preview_role', substr(target, 6), true);
  elsif target ~ '^person:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
    who := substr(target, 8)::uuid;
    if not exists (
      select 1 from public.profiles p left join public.roles r on r.id = p.role_id
      where p.id = who and p.active and not coalesce(r.is_admin, false)
    ) then
      raise insufficient_privilege using message = 'That person cannot be previewed.';
    end if;
  else
    raise insufficient_privilege using message = 'Unknown preview.';
  end if;

  -- For the rest of this one request: be that person, and refuse all changes.
  claims := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb);
  perform set_config('request.jwt.claims', (claims || jsonb_build_object('sub', who))::text, true);
  perform set_config('request.jwt.claim.sub', who::text, true);
  perform set_config('transaction_read_only', 'on', true);
end;
$$;

grant execute on function public.preview_as() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.preview_as';

notify pgrst, 'reload config';
notify pgrst, 'reload schema';
