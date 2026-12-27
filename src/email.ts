import { normalizeHandle } from "./handle";

const MAX_EMAIL = 254;
const LOCAL_PART = /^[a-z0-9.!#$%&'*+/=?^_{|}~-]{1,64}$/;
const DOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
/** Characters that draw nothing: zero-width ones, bidi controls, joiners and soft hyphens. An address never holds one. */
const UNSEEN = /\p{Default_Ignorable_Code_Point}/gu;

/**
 * An email address as typed, in the one form the Directory stores and compares: nothing hidden, NFKC, lowercase. "" for
 * anything that is not an ASCII address. No provider rules: dots and a +tag stay, so two spellings are two addresses.
 */
export function normalizeEmail(value: unknown): string {
  if (typeof value !== "string") return "";
  const email = value.replace(UNSEEN, "").trim().normalize("NFKC").toLowerCase();
  const parts = email.split("@");
  if (email.length > MAX_EMAIL || parts.length !== 2) return "";
  const [local, domain] = parts;
  if (!LOCAL_PART.test(local) || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return "";
  const labels = domain.split(".");
  return labels.length >= 2 && labels.every((label) => DOMAIN_LABEL.test(label)) ? email : "";
}

export type SignInName = { kind: "email"; email: string } | { kind: "handle"; handle: string };

/** What someone typed to sign in: an email address, or else an @name. No @name can read as an email, since a stored one is a-z and 0-9 only. */
export function signInName(value: unknown): SignInName {
  const email = normalizeEmail(value);
  return email ? { kind: "email", email } : { kind: "handle", handle: normalizeHandle(value) };
}
