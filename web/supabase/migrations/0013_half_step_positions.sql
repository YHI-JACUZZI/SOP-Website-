-- 0013: steps can sit on half steps.
-- Chart editor: a step can now be dropped halfway between two columns
-- or two rows of a lane, so step columns and rows hold numbers like 2.5.
--
-- How to run: Supabase SQL Editor, paste all of this file, press Run,
-- choose "Run without RLS" if asked. Safe to run more than once.

alter table public.workflow_steps alter column col type numeric using col::numeric;
alter table public.workflow_steps alter column "row" type numeric using "row"::numeric;

-- Saving a chart keeps half steps. Same as 0012 otherwise.
create or replace function public.save_workflow(w text, new_lanes jsonb, new_edges jsonb, new_steps jsonb)
returns void
language plpgsql security invoker set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can edit charts';
  end if;

  insert into workflow_versions (workflow_id, lanes, edges, steps)
  select x.id, x.lanes, x.edges,
         coalesce((select jsonb_agg(to_jsonb(s) - 'workflow_id') from workflow_steps s where s.workflow_id = w), '[]')
  from workflows x where x.id = w;
  if not found then
    raise exception 'Chart % not found', w;
  end if;

  update workflows set lanes = new_lanes, edges = new_edges, updated_at = now() where id = w;

  delete from workflow_steps where workflow_id = w;
  insert into workflow_steps (workflow_id, key, label, type, lane, col, "row", sop_id, drill_id,
                              owner_role_id, owner_department_id, note, description, lines, versions)
  select w, s.key, s.label, coalesce(s.type, 'step'), s.lane, coalesce(s.col, 0), coalesce(s."row", 0),
         nullif(trim(s.sop_id), ''), nullif(s.drill_id, ''),
         (l->>'role_id')::int, (l->>'department_id')::int, nullif(trim(s.note), ''),
         nullif(trim(s.description), ''),
         case when s.lines is null or cardinality(s.lines) = 0 then null else s.lines end,
         coalesce(s.versions, '{}')
  from jsonb_to_recordset(new_steps)
         as s (key text, label text, type text, lane text, col numeric, "row" numeric, sop_id text, drill_id text,
               note text, description text, lines text[], versions jsonb)
  left join lateral (
    select e from jsonb_array_elements(new_lanes) e where e->>'key' = s.lane limit 1
  ) as ln (l) on true;
end;
$$;

notify pgrst, 'reload schema';
