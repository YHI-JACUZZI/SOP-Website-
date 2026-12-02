-- The new zoomable company map: detailed sub-charts inside steps, a short
-- description on each step, and product-line versions of steps.
-- Paste this whole file into Supabase, SQL Editor, New query, then click Run.
-- If a pop-up offers to enable RLS for you, choose "Run without RLS" (this
-- file turns it on itself). Run 0004 and 0005 first. Safe to run more than once.

-- ---------------------------------------------------------------------------
-- Product lines
-- ---------------------------------------------------------------------------
create table if not exists public.product_lines (
  key    text primary key,          -- short code, e.g. roof
  name   text not null,
  sort   int  not null default 0,
  active boolean not null default true
);

alter table public.product_lines enable row level security;

drop policy if exists "Everyone reads product lines" on public.product_lines;
create policy "Everyone reads product lines" on public.product_lines
  for select to authenticated using (true);

drop policy if exists "Admins manage product lines" on public.product_lines;
create policy "Admins manage product lines" on public.product_lines
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

insert into public.product_lines (key, name, sort) values
  ('jac',  'Jacuzzi',        1),
  ('bath', 'Full Bath',      2),
  ('roof', 'Roofing',        3),
  ('win',  'Windows',        4),
  ('kit',  'Kitchen Reface', 5)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- New step fields
--   description: one or two sentences shown when someone clicks the step
--   lines:       null = used on every product line, otherwise only these lines
--   versions:    a different name, SOP or detailed chart for some lines, e.g.
--                {"roof": {"label": "Order roofing materials", "sop_id": "SOP-ROF-002"}}
-- ---------------------------------------------------------------------------
alter table public.workflow_steps add column if not exists description text;
alter table public.workflow_steps add column if not exists lines text[];
alter table public.workflow_steps add column if not exists versions jsonb not null default '{}';

-- Saving a chart now keeps the new fields too. Same as 0005 otherwise.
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
         as s (key text, label text, type text, lane text, col int, "row" int, sop_id text, drill_id text,
               note text, description text, lines text[], versions jsonb)
  left join lateral (
    select e from jsonb_array_elements(new_lanes) e where e->>'key' = s.lane limit 1
  ) as ln (l) on true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Detailed charts for three Production steps, taken out of their SOPs.
-- Admins can change them on the site like any other chart.
-- ---------------------------------------------------------------------------
insert into public.workflows (id, name, summary, department_id, parent_id, parent_step, sort, lanes, edges)
select v.id, v.name, v.summary, (select id from public.departments where name = 'Production'),
       v.parent_id, v.parent_step, v.sort, v.lanes::jsonb, v.edges::jsonb
from (values
  ('job-start', 'Job Start Steps', 'Setting the job up in JobTread once the contract lands.', 'production', 'start', 2,
   '[{"key":"pc","label":"Project Coordinator","color":"pc","rows":2}]',
   '[{"from":"j1","to":"j2"},{"from":"j2","to":"j3"},{"from":"j3","to":"j4"},{"from":"j4","to":"jd"},
     {"from":"jd","to":"j6","label":"Yes"},{"from":"jd","to":"j5","label":"No"},{"from":"j5","to":"j6"},{"from":"j6","to":"j7"}]'),
  ('presite', 'PreSite', 'Checking the job can be built as sold, then setting the install.', 'production', 'p1', 3,
   '[{"key":"fm","label":"Field Manager","color":"fm","rows":2},{"key":"wh","label":"Warehouse","color":"wh"}]',
   '[{"from":"q1","to":"qd"},{"from":"qd","to":"q2","label":"Yes"},{"from":"qd","to":"q3","label":"No"},{"from":"q2","to":"q3"},
     {"from":"q3","to":"q4"},{"from":"q4","to":"q5"},{"from":"q5","to":"q6"},{"from":"q6","to":"q7"}]'),
  ('material-ordering', 'Material Ordering / PO', 'Ordering the Jacuzzi materials and raising the PO.', 'production', 'p2', 4,
   '[{"key":"pc","label":"Project Coordinator","color":"pc","rows":2}]',
   '[{"from":"m1","to":"m2"},{"from":"m2","to":"m3"},{"from":"m3","to":"m4"},{"from":"m4","to":"m5"},
     {"from":"m5","to":"m6"},{"from":"m6","to":"m7"}]'),
  ('quick-order-upload', 'Upload to Jacuzzi Quick Order', 'Getting the order file onto the Jacuzzi ordering site.', 'material-ordering', 'm4', 5,
   '[{"key":"pc","label":"Project Coordinator","color":"pc","rows":2}]',
   '[{"from":"u1","to":"u2"},{"from":"u2","to":"u3"},{"from":"u3","to":"u4"},{"from":"u4","to":"u5"},{"from":"u5","to":"u6"}]')
) as v (id, name, summary, parent_id, parent_step, sort, lanes, edges)
on conflict (id) do nothing;

-- Each lane belongs to a role, so its steps do too.
update public.workflows w
set lanes = (
  select jsonb_agg(l || jsonb_build_object('role_id', (select r.id from public.roles r where r.name = l->>'label')) order by ord)
  from jsonb_array_elements(w.lanes) with ordinality as t (l, ord)
)
where w.id in ('job-start', 'presite', 'material-ordering', 'quick-order-upload')
  and not (w.lanes->0 ? 'role_id');

insert into public.workflow_steps (workflow_id, key, label, type, lane, col, "row", drill_id, owner_role_id, description)
select v.wf, v.key, v.label, v.type, v.lane, v.col, v.rw, v.drill,
       (select r.id from public.roles r where r.name = v.role), v.descr
from (values
  ('job-start', 'j1', 'Open the job in JobTread', 'step', 'pc', 0, 0, null, 'Project Coordinator',
   'Sign in to JobTread and pick the job on Active Jobs to open its dashboard.'),
  ('job-start', 'j2', 'Note contract price and down payment', 'step', 'pc', 1, 0, null, 'Project Coordinator',
   'Open the newly uploaded contract and note the contract price and the down payment amount.'),
  ('job-start', 'j3', 'Enter price on the Budget tab', 'step', 'pc', 2, 0, null, 'Project Coordinator',
   'On the Budget tab, enter the contract price as the Extended price on the Jacuzzi Project line, then save.'),
  ('job-start', 'j4', 'Create internal customer order', 'step', 'pc', 3, 0, null, 'Project Coordinator',
   'Select the contract line, choose New Document with Selected, pick Customer Order (Internal) and click Create.'),
  ('job-start', 'jd', 'Standard down payment?', 'decision', 'pc', 4, 0, null, 'Project Coordinator',
   'Is the down payment the standard amount? If not, change the payment schedule first.'),
  ('job-start', 'j5', 'Adjust the payment schedule', 'step', 'pc', 4, 1, null, 'Project Coordinator',
   'On the Payment Schedule tab, change the down payment to match the contract and save.'),
  ('job-start', 'j6', 'Approve the order (notify off)', 'step', 'pc', 5, 0, null, 'Project Coordinator',
   'Click Approve, untick Notify so the customer does not see this internal document, then click Update.'),
  ('job-start', 'j7', 'Check invoices and dashboard', 'step', 'pc', 6, 0, null, 'Project Coordinator',
   'The Documents tab now shows invoices that match the contract, and the budget snapshot on the dashboard is updated.'),

  ('presite', 'q1', 'Review contract for buildability', 'step', 'fm', 0, 0, null, 'Field Manager',
   'Open the contract and check the job can be built as sold.'),
  ('presite', 'qd', 'Missing in pricing?', 'decision', 'fm', 1, 0, null, 'Field Manager',
   'Is anything sold on the contract that is not in the pricing?'),
  ('presite', 'q2', 'Add it in the After Presite column', 'step', 'fm', 1, 1, null, 'Field Manager',
   'Anything sold but not priced goes in the After Presite column of the par sheet.'),
  ('presite', 'q3', 'Check materials are in stock', 'step', 'wh', 2, 0, null, 'Warehouse',
   'Check with the warehouse that all materials for the job are in stock.'),
  ('presite', 'q4', 'Pre-order survey call', 'step', 'fm', 3, 0, null, 'Field Manager',
   'The Field Manager calls the customer to talk through the details of the project.'),
  ('presite', 'q5', 'Update the par sheet', 'step', 'fm', 4, 0, null, 'Field Manager',
   'Anything missed on the call is noted and the par sheet is adjusted.'),
  ('presite', 'q6', 'Confirm the install date', 'step', 'fm', 5, 0, null, 'Field Manager',
   'Confirm the scheduled install date. If materials are in stock, move the install as soon as possible after the rescission period.'),
  ('presite', 'q7', 'Assign the installer', 'step', 'fm', 6, 0, null, 'Field Manager',
   'Click the installer task on the schedule and assign the installer in the task details.'),

  ('material-ordering', 'm1', 'Open the contract', 'step', 'pc', 0, 0, null, 'Project Coordinator',
   'On the schedule page switch the view to PC Task Schedule, then open the contract on the Files tab.'),
  ('material-ordering', 'm2', 'Build the order in the Order Tool', 'step', 'pc', 1, 0, null, 'Project Coordinator',
   'On a second screen, open the Jacuzzi Order Tool and adjust any quantities that need it.'),
  ('material-ordering', 'm3', 'Export the .CSV', 'step', 'pc', 2, 0, null, 'Project Coordinator',
   'Export the .CSV. It saves to your Downloads folder, named with the last name of the customer.'),
  ('material-ordering', 'm4', 'Upload to Jacuzzi Quick Order', 'step', 'pc', 3, 0, 'quick-order-upload', 'Project Coordinator',
   'Upload the .CSV on the Jacuzzi ordering site so the items land in your cart.'),
  ('material-ordering', 'm5', 'Check out to Review', 'step', 'pc', 3, 1, null, 'Project Coordinator',
   'Go to the cart, click Check Out, then Continue to Review. Stop here and switch to JobTread.'),
  ('material-ordering', 'm6', 'Create the PO in JobTread', 'step', 'pc', 2, 1, null, 'Project Coordinator',
   'Under Vendor Orders select PO (Jacuzzi Mats), pick Jacuzzi on the vendor list and click Create.'),
  ('material-ordering', 'm7', 'Enter PO budget and tax', 'step', 'pc', 1, 1, null, 'Project Coordinator',
   'Copy the Jacuzzi PO budget on the par sheet (in Dropbox) to the PO detail, then enter the tax shown on the Jacuzzi review screen.'),

  ('quick-order-upload', 'u1', 'Log in to the Jacuzzi site', 'step', 'pc', 0, 0, null, 'Project Coordinator',
   'Sign in at myaccount.jacuzzi.com with your own login.'),
  ('quick-order-upload', 'u2', 'Open Quick Order', 'step', 'pc', 1, 0, null, 'Project Coordinator',
   'Go to the Quick Order tab at the top right of the page.'),
  ('quick-order-upload', 'u3', 'File Upload, then Browse', 'step', 'pc', 2, 0, null, 'Project Coordinator',
   'Choose File Upload and click Browse File.'),
  ('quick-order-upload', 'u4', 'Pick the .CSV for the customer', 'step', 'pc', 2, 1, null, 'Project Coordinator',
   'In Downloads, pick the .csv named with the last name of the customer.'),
  ('quick-order-upload', 'u5', 'Check the column format', 'step', 'pc', 1, 1, null, 'Project Coordinator',
   'Make sure the columns are set up as shown in the SOP. You only do this the first time.'),
  ('quick-order-upload', 'u6', 'Items added to cart', 'step', 'pc', 0, 1, null, 'Project Coordinator',
   'The site confirms the items were added to your cart.')
) as v (wf, key, label, type, lane, col, rw, drill, role, descr)
on conflict (workflow_id, key) do nothing;

-- Point the Production steps at their detailed charts (only if nothing is set yet).
update public.workflow_steps set drill_id = 'job-start'
  where workflow_id = 'production' and key = 'start' and drill_id is null;
update public.workflow_steps set drill_id = 'presite'
  where workflow_id = 'production' and key = 'p1' and drill_id is null;
update public.workflow_steps set drill_id = 'material-ordering'
  where workflow_id = 'production' and key = 'p2' and drill_id is null;

notify pgrst, 'reload schema';
