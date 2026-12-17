// The per-account storage keys a phone seeded by app-page.ts `returningPhone` writes. No imports, so Chrome and fake-DOM checks can both use it.

/** The account id `returningPhone` names in the `leadSheetsSignedIn` mark (src/account.tsx:44, owner at :237). */
export const SEEDED_ID = "check-player";

/** One song's unsaved changes for `owner`, as src/storage.ts:1334 `draftKey` spells it: `ref` is the key suffix (a local song's id), null is signed out. */
export const songDraftKey = (ref: string | number, owner: string | null = SEEDED_ID) => `leadSheetsSongDraft.${ref}${owner === null ? "" : `.${owner}`}`;

/** The in-page expression for `owner`'s entry in `leadSheetsPersonal` (src/storage.ts:1005-1014), "" for signed out. */
export const personalJs = (owner: string = SEEDED_ID) => `JSON.parse(localStorage.getItem("leadSheetsPersonal") || "{}")[${JSON.stringify(owner)}]`;
