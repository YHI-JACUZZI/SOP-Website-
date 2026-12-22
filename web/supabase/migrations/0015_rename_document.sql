-- Lets admins change the ID of a document that is already published, such as
-- SOP-POL-001 to POL-001. Sign-offs, certificates, assignments, quizzes,
-- onboarding tasks and chart links all move to the new ID together.
-- Paste this whole file into Supabase, SQL Editor, New query, then click Run.
-- If a pop-up offers to enable RLS for you, choose "Run without RLS".
-- Run 0001 to 0012 first. Safe to run more than once.

-- Records that point at a document follow it when its ID changes.
alter table public.sop_roles drop constraint if exists sop_roles_sop_id_fkey;
alter table public.sop_roles add constraint sop_roles_sop_id_fkey
  foreign key (sop_id) references public.sops (id) on delete cascade on update cascade;

alter table public.assignments drop constraint if exists assignments_sop_id_fkey;
alter table public.assignments add constraint assignments_sop_id_fkey
  foreign key (sop_id) references public.sops (id) on delete cascade on update cascade;

alter table public.completions drop constraint if exists completions_sop_id_fkey;
alter table public.completions add constraint completions_sop_id_fkey
  foreign key (sop_id) references public.sops (id) on delete cascade on update cascade;

alter table public.sop_views drop constraint if exists sop_views_sop_id_fkey;
alter table public.sop_views add constraint sop_views_sop_id_fkey
  foreign key (sop_id) references public.sops (id) on delete cascade on update cascade;

alter table public.quiz_questions drop constraint if exists quiz_questions_sop_id_fkey;
alter table public.quiz_questions add constraint quiz_questions_sop_id_fkey
  foreign key (sop_id) references public.sops (id) on delete cascade on update cascade;

alter table public.refreshers drop constraint if exists refreshers_sop_id_fkey;
alter table public.refreshers add constraint refreshers_sop_id_fkey
  foreign key (sop_id) references public.sops (id) on delete cascade on update cascade;

alter table public.onboarding_tasks drop constraint if exists onboarding_tasks_sop_id_fkey;
alter table public.onboarding_tasks add constraint onboarding_tasks_sop_id_fkey
  foreign key (sop_id) references public.sops (id) on delete set null on update cascade;

create or replace function public.rename_document(old_id text, new_id text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  was text := '"sop_id": "' || old_id || '"';
  now_is text := '"sop_id": "' || new_id || '"';
begin
  if not public.is_admin() then
    raise exception 'Only admins can change a document ID.';
  end if;
  if new_id !~ '^[A-Z]{2,5}(-[A-Z]{2,5})?-[0-9]{3}$' then
    raise exception '% is not a valid document ID.', new_id;
  end if;
  if exists (select 1 from sops where id = new_id) then
    raise exception '% is already used. Pick another ID.', new_id;
  end if;

  update sops set id = new_id, updated_at = now() where id = old_id;
  if not found then
    raise exception 'Document % was not found.', old_id;
  end if;

  -- Chart steps name their document without a foreign key, both on the step
  -- itself and in its product-line versions. Saved chart history is updated
  -- too, so restoring an older chart keeps working links.
  update workflow_steps set sop_id = new_id where sop_id = old_id;
  update workflow_steps set versions = replace(versions::text, was, now_is)::jsonb
    where strpos(versions::text, was) > 0;
  update workflow_versions set steps = replace(steps::text, was, now_is)::jsonb
    where strpos(steps::text, was) > 0;
end;
$$;

revoke execute on function public.rename_document(text, text) from public, anon;
grant execute on function public.rename_document(text, text) to authenticated;

-- Tell the website about the new function straight away.
notify pgrst, 'reload schema';
