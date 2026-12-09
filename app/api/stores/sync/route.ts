import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSessionOrSyncToken } from "@/lib/api-auth";
import { invalidateCache } from "@/lib/cache";

export async function POST(request: NextRequest) {
  const denied = await requireSessionOrSyncToken(request, ["lojas"]);
  if (denied) return denied;
  try {
    const body = await request.json();
    const { number, name, address, addressNumber, complement, postalCode, city, state, neighborhoods, active, kind, unitIds } = body;

    if (typeof number !== "number") {
      return NextResponse.json({ error: "number is required" }, { status: 400 });
    }

    // Loja inativa (fechada) não volta a ficar ativa pela sincronização do ERP: reativar só pela tela /lojas.
    const current = await prisma.store.findUnique({ where: { number }, select: { active: true } });
    const keepActive = current ? current.active && active !== false : active !== false;
    const store = await prisma.store.upsert({
      where: { number },
      update: {
        name,
        address: address ?? null,
        addressNumber: addressNumber ?? null,
        complement: complement ?? null,
        postalCode: postalCode ?? null,
        city: city ?? null,
        state: state ?? null,
        neighborhoods: neighborhoods ?? [],
        active: keepActive,
        kind: kind ?? null,
        unitIds: unitIds ?? [],
      },
      create: {
        number,
        name,
        address: address ?? null,
        addressNumber: addressNumber ?? null,
        complement: complement ?? null,
        postalCode: postalCode ?? null,
        city: city ?? null,
        state: state ?? null,
        neighborhoods: neighborhoods ?? [],
        active: active ?? true,
        kind: kind ?? null,
        unitIds: unitIds ?? [],
      },
    });

    await invalidateCache("stores", "audience:store:");
    return NextResponse.json({ ok: true, id: store.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[stores/sync]", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}