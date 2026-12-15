"use client";

import { useActionState, useState } from "react";
import { addPerson, signInLink, type LinkState } from "@/app/admin/people/actions";

// A ready-written invite in the admin's own email app (Outlook, Gmail…).
// The site itself sends nothing.
function inviteMailto(state: LinkState) {
  const first = state.name?.split(" ")[0];
  const fresh = state.added || state.invite;
  const subject = fresh ? "You're invited to the Yancey SOP site" : "Your sign-in link for the Yancey SOP site";
  const body = [
    `Hi${first ? " " + first : ""},`,
    "",
    fresh
      ? "You've been added to our SOP site, where you'll find the SOPs, policies and training for your role. Click the link below to set your password and sign in:"
      : "Here's a fresh link to sign in to our SOP site and set your password:",
    "",
    state.link,
    "",
    "The link works once and expires soon, so please use it today. After that, sign in with your email and password.",
  ].join("\n");
  return `mailto:${encodeURIComponent(state.email ?? "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function CopyLink({ state }: { state: LinkState }) {
  const [copied, setCopied] = useState(false);
  if (!state.link) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-ok-bg p-3 text-sm text-ok">
      <p className="font-semibold">
        {state.added ? `Account made for ${state.email}. ` : ""}Send them this link (text, Teams or email). It works once, and only for a short time.
      </p>
      <div className="flex gap-2">
        <input readOnly value={state.link} aria-label="Sign-in link" onFocus={(e) => e.currentTarget.select()}
          className="h-9 min-w-0 flex-1 rounded-md border border-line bg-surface px-2 font-mono text-xs text-foreground" />
        <button type="button" className="h-9 shrink-0 rounded-md px-3 font-semibold ring-1 ring-ok"
          onClick={() => navigator.clipboard.writeText(state.link!).then(() => setCopied(true))}>
          {copied ? "Copied" : "Copy"}
        </button>
        <a href={inviteMailto(state)} className="inline-flex h-9 shrink-0 items-center rounded-md bg-ok px-3 font-semibold text-white">
          Email invite
        </a>
      </div>
      <p className="text-xs">&ldquo;Email invite&rdquo; opens a ready-written invite in your own email, addressed to them with the link in it. Check it and press Send. They click the link, choose a password, and they&apos;re in.</p>
    </div>
  );
}

const field = "h-10 w-full rounded-lg border border-line bg-surface px-2 text-sm";
const label = "text-xs font-semibold uppercase tracking-wide text-muted";

export function AddPersonForm({ roles }: { roles: { id: number; name: string; department: { name: string } | null }[] }) {
  const [state, action, pending] = useActionState(addPerson, {});
  return (
    <div className="flex flex-col gap-3">
      <form action={action} key={state.added ? state.link : "new"} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto] lg:items-end">
        <div className="flex flex-col gap-1">
          <label htmlFor="add-name" className={label}>Full name</label>
          <input id="add-name" name="full_name" className={field} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="add-email" className={label}>Email</label>
          <input id="add-email" name="email" type="email" required className={field} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="add-title" className={label}>Job title</label>
          <input id="add-title" name="job_title" className={field} />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="add-role" className={label}>Role</label>
          <select id="add-role" name="role_id" defaultValue="" className={field}>
            <option value="">No role yet</option>
            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}{r.department ? ` (${r.department.name})` : ""}</option>)}
          </select>
        </div>
        <button type="submit" disabled={pending} className="h-10 rounded-lg bg-btn px-4 font-semibold text-white disabled:opacity-60">
          {pending ? "Adding…" : "Add and get link"}
        </button>
      </form>
      {state.error && <p role="alert" className="rounded-lg bg-danger-bg p-3 text-sm text-danger">{state.error}</p>}
      <CopyLink state={state} />
    </div>
  );
}

export function SignInLinkButton({ email, name, invite, label = "Get sign-in link" }: { email: string; name?: string | null; invite?: boolean; label?: string }) {
  const [state, action, pending] = useActionState(signInLink, {});
  return (
    <div className="flex flex-col gap-2">
      <form action={action}>
        <input type="hidden" name="email" value={email} />
        {name && <input type="hidden" name="name" value={name} />}
        {invite && <input type="hidden" name="invite" value="1" />}
        <button type="submit" disabled={pending} className="text-sm font-semibold text-accent underline disabled:opacity-60">
          {pending ? "Making link…" : label}
        </button>
      </form>
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      <CopyLink state={state} />
    </div>
  );
}
