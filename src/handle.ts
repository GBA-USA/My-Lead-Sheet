/** An @name as typed, compared the way the Directory stores it: no leading @, lowercase. */
export const normalizeHandle = (value: unknown) => (typeof value === "string" ? value.trim().replace(/^@/, "").toLowerCase() : "");

/** @names nobody can register, because they read as the app or its staff speaking. Exact names only: @rootbeer is fine. */
export const RESERVED_HANDLES: readonly string[] = [
  "admin",
  "administrator",
  "root",
  "support",
  "help",
  "staff",
  "moderator",
  "mod",
  "system",
  "official",
  "security",
  "team",
];

/** True when the typed @name, read the way the Directory stores it (no leading @, any case), is one nobody can register. */
export const reservedHandle = (value: unknown) => RESERVED_HANDLES.includes(normalizeHandle(value));

/** The @name a display name suggests: "Sam Rivera" becomes samrivera. Empty when the name has no letters or digits. */
export const handleFromName = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 20);
