import { scryptSync, timingSafeEqual } from "crypto";
import { passwordOk } from "@/lib/auth";

/**
 * Cuentas de la revisión.
 * - "reviewer": recorre el catálogo y deja notas. Cada revisor solo ve y toca las suyas.
 * - "viewer": solo ve el catálogo, sin capa de notas.
 * Las contraseñas nuevas se guardan como hash scrypt; nunca en claro.
 * Nuri sigue usando REVISION_PASSWORD de Vercel, como hasta ahora.
 */
export type AccountRole = "reviewer" | "viewer";

export type Account = {
  /** Lo que se guarda en la sesión y en anotaciones.autor */
  id: string;
  /** Nombre que se enseña en /notas */
  label: string;
  role: AccountRole;
  /** Forma normalizada del usuario con el que entra */
  login: string;
  passwordHash?: string;
  passwordEnv?: string;
};

export const NURI_EMAIL = "reche@printitbcn.com";
export const ROBERTO_EMAIL = "roberto.ferrero@printitbcn.com";

export const ACCOUNTS: Account[] = [
  {
    id: NURI_EMAIL,
    label: "Nuri",
    role: "reviewer",
    login: NURI_EMAIL,
    passwordEnv: "REVISION_PASSWORD",
  },
  {
    id: ROBERTO_EMAIL,
    label: "Roberto",
    role: "reviewer",
    login: ROBERTO_EMAIL,
    passwordHash: "scrypt$16384$8$1$xCD8Ubx14sxI7niw4PzymQ$mXIzPZdfjBmgflp9D78YA6bNhEx3gPqxpq7nDh9suzs",
  },
  {
    id: "armand-sole",
    label: "Armand Sole",
    role: "viewer",
    login: "armand sole",
    passwordHash: "scrypt$16384$8$1$hY1424D8UgNydhNcK7AjWg$ZRK2sTdjpoUdhESGk_XdAwziuY4ukgykBsfLepGqRiA",
  },
  {
    id: "projects@printitbcn.com",
    label: "Projects",
    role: "viewer",
    login: "projects@printitbcn.com",
    passwordHash: "scrypt$16384$8$1$eMTOxunSMzS3SSY6eAzTJw$KsAeULx1q570koEbrDBgwPQyEn2iBmkHKn6pQvYgnY8",
  },
];

/** Minúsculas, sin acentos y con un solo espacio: "Armand Solé" = "armand sole". */
export function normalizeLogin(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function scryptOk(input: string, stored: string): boolean {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, salt, key] = parts;
  const expected = Buffer.from(key, "base64url");
  const actual = scryptSync(input, salt, expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function authenticate(login: string, password: string): Account | null {
  const wanted = normalizeLogin(login);
  const account = ACCOUNTS.find((a) => a.login === wanted);
  if (!account || !password) return null;
  if (account.passwordHash) return scryptOk(password, account.passwordHash) ? account : null;
  if (account.passwordEnv) return passwordOk(password, process.env[account.passwordEnv]) ? account : null;
  return null;
}

export function accountById(id: string): Account | undefined {
  return ACCOUNTS.find((a) => a.id === id);
}

/** Revisores con notas propias aparte de Nuri. Las notas antiguas (cualquier otro autor) son de Nuri. */
export const SEPARATE_REVIEWERS = ACCOUNTS.filter(
  (a) => a.role === "reviewer" && a.id !== NURI_EMAIL
).map((a) => a.id);

export type NoteScope = { autorIs?: string; autorNotIn?: string[] };

/** Qué notas son de cada revisor: así las de Nuri y las de Roberto nunca se mezclan. */
export function noteScopeFor(reviewerId: string): NoteScope {
  if (reviewerId === NURI_EMAIL || !SEPARATE_REVIEWERS.includes(reviewerId)) {
    return { autorNotIn: SEPARATE_REVIEWERS };
  }
  return { autorIs: reviewerId };
}

export function noteInScope(autor: string, scope: NoteScope): boolean {
  if (scope.autorIs) return autor === scope.autorIs;
  if (scope.autorNotIn) return !scope.autorNotIn.includes(autor);
  return true;
}
