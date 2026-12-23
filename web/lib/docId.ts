// Document IDs: two or three short groups, like SOP-PRD-001 or POL-COM-001,
// plus older ones like POL-001. Anything else is never a file we serve. The database checks the
// same pattern when an ID is changed (rename_document in 0015).
export const SOP_ID_PATTERN = /^[A-Z]{2,5}(-[A-Z]{2,5})?-\d{3}$/;

// The company standard for new IDs: SOP or POL, the department's code, then
// the next number in order, like SOP-PRD-014 or POL-COM-001. Each type and
// department counts separately. The numbers carry no other meaning, so a
// document can be renumbered later from its Edit page.
export type DocKind = "sop" | "policy" | "handbook";

const COMPANY_CODE = "COM";
const DEPT_CODES: Record<string, string> = {
  production: "PRD",
  admin: "ADM",
  marketing: "MKT",
  sales: "SLS",
};

// A department without a set code uses the first letters of its name: HR → HR.
export function deptCode(name: string | null): string {
  if (name === null) return COMPANY_CODE;
  return DEPT_CODES[name.trim().toLowerCase()] ?? name.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3);
}

// dept is the department's name, or null for company-wide.
export function idPrefix(kind: DocKind, dept: string | null): string {
  if (kind === "handbook") return "SOP-HBK-";
  return `${kind === "policy" ? "POL" : "SOP"}-${deptCode(dept)}-`;
}

// The lowest number from 001 that isn't taken.
export function nextDocId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let n = 1;
  const id = () => prefix + String(n).padStart(3, "0");
  while (used.has(id())) n++;
  return id();
}
