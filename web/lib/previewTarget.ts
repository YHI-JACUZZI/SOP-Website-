// Who an admin is previewing the site as, kept in a cookie as "person:<id>" or
// "role:<id>". The database checks it on every request (see 0016_preview_as_user.sql),
// so changing the cookie by hand gets a non-admin nothing.
export const PREVIEW_COOKIE = "preview_as";

export type PreviewTarget = { kind: "person"; id: string } | { kind: "role"; id: number };

export function parsePreview(value: string | null | undefined): PreviewTarget | null {
  const person = /^person:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(value ?? "");
  if (person) return { kind: "person", id: person[1] };
  const role = /^role:(\d{1,9})$/.exec(value ?? "");
  if (role) return { kind: "role", id: Number(role[1]) };
  return null;
}

export const previewValue = (t: PreviewTarget) => `${t.kind}:${t.id}`;

// Only send people back to pages on this site.
export function safePath(path: unknown, fallback = "/") {
  return typeof path === "string" && /^\/(?![/\\])/.test(path) ? path : fallback;
}
