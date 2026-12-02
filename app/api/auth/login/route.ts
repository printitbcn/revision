import { NextRequest, NextResponse } from "next/server";
import { REVISION_COOKIE, createSessionToken, sessionCookieOptions } from "@/lib/auth";
import { authenticate, normalizeLogin, ACCOUNTS } from "@/lib/users";

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => ({}));
  const login = String(body.email || body.usuario || "");
  const password = String(body.password || "");

  if (!ACCOUNTS.some((a) => a.login === normalizeLogin(login))) {
    return NextResponse.json(
      { error: "Ese usuario no tiene acceso a la revisión del catálogo." },
      { status: 401 }
    );
  }
  const account = authenticate(login, password);
  if (!account) {
    return NextResponse.json(
      { error: "La contraseña no coincide. Revísala e inténtalo de nuevo." },
      { status: 401 }
    );
  }

  const kind = account.role === "viewer" ? "viewer" : "user";
  const token = createSessionToken(kind, account.id);
  const res = NextResponse.json({ ok: true, role: account.role });
  res.cookies.set(REVISION_COOKIE, token, sessionCookieOptions());
  return res;
}
