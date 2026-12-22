// Document IDs: two or three short groups, like SOP-PRD-001, SOP-POL-001 or
// POL-001. Anything else is never a file we serve. The database checks the
// same pattern when an ID is changed (rename_document in 0015).
export const SOP_ID_PATTERN = /^[A-Z]{2,5}(-[A-Z]{2,5})?-\d{3}$/;
