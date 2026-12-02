import { NextRequest, NextResponse } from "next/server";
import { getAdminSession, getRevisionSession } from "@/lib/auth";
import { listCatalogHtmlPages } from "@/lib/catalog";
import {
  DbConfigError,
  deleteNote,
  getNote,
  insertNote,
  listNotes,
  publicDbError,
  updateNote,
} from "@/lib/store";
import { accountById, NURI_EMAIL, noteInScope, noteScopeFor } from "@/lib/users";
import type { AnotacionEstado } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const user = await getRevisionSession();
  const admin = await getAdminSession();
  if (!user.ok && !admin.ok) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const pagina = sp.get("pagina");
  const estado = sp.get("estado");
  const orphan = sp.get("orphan") === "1";

  // Cada revisor ve solo sus notas. /notas (admin) elige de quién con ?revisor=.
  const revisor = sp.get("revisor");
  let owner: string;
  if (admin.ok && revisor) {
    const account = accountById(revisor);
    if (!account || account.role !== "reviewer") {
      return NextResponse.json({ error: "Ese revisor no existe" }, { status: 400 });
    }
    owner = account.id;
  } else if (user.ok) {
    owner = user.email;
  } else {
    owner = NURI_EMAIL;
  }

  let rows;
  try {
    rows = await listNotes({ pagina, estado, scope: noteScopeFor(owner) });
  } catch (error) {
    const status = error instanceof DbConfigError ? 503 : 500;
    return NextResponse.json({ error: publicDbError(error) }, { status });
  }
  if (orphan) {
    const pages = new Set(listCatalogHtmlPages());
    rows = rows.filter((r) => !pages.has(r.pagina));
  }

  return NextResponse.json({ notes: rows });
}

export async function POST(request: NextRequest) {
  const user = await getRevisionSession();
  if (!user.ok) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const texto = String(body.texto || "").trim();
  const pagina = String(body.pagina || "").trim();
  if (!texto || !pagina) {
    return NextResponse.json({ error: "Faltan texto o página" }, { status: 400 });
  }

  const payload = {
    pagina,
    elemento_selector: body.elemento_selector ? String(body.elemento_selector) : null,
    posicion_x: body.posicion_x != null ? Number(body.posicion_x) : null,
    posicion_y: body.posicion_y != null ? Number(body.posicion_y) : null,
    texto,
    // El autor sale siempre de la sesión: así las notas de cada revisor no se mezclan.
    autor: user.email,
    captura_url: body.captura_url ? String(body.captura_url) : null,
  };

  try {
    const note = await insertNote(payload);
    return NextResponse.json({ note });
  } catch (error) {
    const status = error instanceof DbConfigError ? 503 : 500;
    return NextResponse.json({ error: publicDbError(error) }, { status });
  }
}

export async function PATCH(request: NextRequest) {
  const admin = await getAdminSession();
  const user = await getRevisionSession();
  if (!admin.ok && !user.ok) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const id = String(body.id || "");
  const texto = body.texto != null ? String(body.texto).trim() : undefined;
  const estado = body.estado as AnotacionEstado | undefined;
  if (!id || (texto == null && !estado)) {
    return NextResponse.json({ error: "Falta la nota o el cambio" }, { status: 400 });
  }
  if (texto != null && !texto) {
    return NextResponse.json({ error: "La nota no puede quedar vacía" }, { status: 400 });
  }
  if (estado && !["Pendiente", "En curso", "Resuelta"].includes(estado)) {
    return NextResponse.json({ error: "Ese estado no es válido" }, { status: 400 });
  }

  if (!admin.ok && user.ok) {
    const forbidden = await notOwnNote(id, user.email);
    if (forbidden) return forbidden;
  }

  try {
    const note = await updateNote(id, { texto, estado });
    if (!note) return NextResponse.json({ error: "No encontramos esa nota" }, { status: 404 });
    return NextResponse.json({ note });
  } catch (error) {
    const message = publicDbError(error);
    const status = error instanceof DbConfigError ? 503 : /invalid input syntax/i.test(message) ? 400 : 500;
    return NextResponse.json(
      { error: status === 400 ? "No se pudo guardar el cambio" : message },
      { status }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const admin = await getAdminSession();
  const user = await getRevisionSession();
  if (!admin.ok && !user.ok) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const id = String(request.nextUrl.searchParams.get("id") || "");
  if (!id) return NextResponse.json({ error: "Falta la nota" }, { status: 400 });
  if (!admin.ok && user.ok) {
    const forbidden = await notOwnNote(id, user.email);
    if (forbidden) return forbidden;
  }
  try {
    const removed = await deleteNote(id);
    if (!removed) return NextResponse.json({ error: "No encontramos esa nota" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    const status = error instanceof DbConfigError ? 503 : 500;
    return NextResponse.json({ error: publicDbError(error) }, { status });
  }
}

/** Un revisor solo puede cambiar o borrar sus propias notas. */
async function notOwnNote(id: string, reviewer: string): Promise<NextResponse | null> {
  try {
    const note = await getNote(id);
    if (!note || !noteInScope(note.autor, noteScopeFor(reviewer))) {
      return NextResponse.json({ error: "No encontramos esa nota" }, { status: 404 });
    }
    return null;
  } catch (error) {
    const status = error instanceof DbConfigError ? 503 : 500;
    return NextResponse.json({ error: publicDbError(error) }, { status });
  }
}
