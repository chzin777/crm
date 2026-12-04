import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { requireModule } from "@/lib/api-auth";
import { normalizePermissions } from "@/lib/permissions";

export async function GET() {
  const guard = await requireModule("usuarios", "permissoes");
  if (guard.response) return guard.response;
  try {
    const roles = await prisma.role.findMany({
      orderBy: { name: "asc" },
      include: { _count: { select: { users: true } } },
    });
    return NextResponse.json({ data: roles });
  } catch (error) {
    console.error("Erro ao listar cargos:", error);
    return NextResponse.json({ error: "Não foi possível carregar os cargos." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const guard = await requireModule("permissoes");
  if (guard.response) return guard.response;
  try {
    const body = await request.json();
    const { name, description } = body;

    if (!name?.trim()) {
      return NextResponse.json({ error: "Nome do cargo é obrigatório." }, { status: 400 });
    }

    const existing = await prisma.role.findUnique({ where: { name: name.trim() } });
    if (existing) {
      return NextResponse.json({ error: "Já existe um cargo com este nome." }, { status: 409 });
    }

    const role = await prisma.role.create({
      data: {
        id: randomUUID(),
        name: name.trim(),
        description: description?.trim() || null,
      },
    });

    return NextResponse.json({ data: role }, { status: 201 });
  } catch (error) {
    console.error("Erro ao criar cargo:", error);
    return NextResponse.json({ error: "Não foi possível criar o cargo." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, name, description, permissions } = body;
    const guard = await requireModule("permissoes");
    if (guard.response) return guard.response;

    if (!id) {
      return NextResponse.json({ error: "ID do cargo é obrigatório." }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    if (name !== undefined) {
      const trimmed = typeof name === "string" ? name.trim() : "";
      if (!trimmed) return NextResponse.json({ error: "Nome do cargo é obrigatório." }, { status: 400 });
      if (trimmed.length > 60) return NextResponse.json({ error: "O nome do cargo pode ter até 60 caracteres." }, { status: 400 });
      // Qualquer cargo pode ser renomeado (inclusive os de sistema): usuários e permissões ligam pelo id, e o acesso
      // de administrador vem de User.role ("admin"), nunca do nome do cargo.
      const current = await prisma.role.findUnique({ where: { id }, select: { id: true } });
      if (!current) return NextResponse.json({ error: "Cargo não encontrado." }, { status: 404 });
      // Duplicado sem diferenciar maiúsculas ("Gerente" x "gerente" confundiria quem atribui o cargo).
      const clash = await prisma.role.findFirst({ where: { name: { equals: trimmed, mode: "insensitive" }, NOT: { id } }, select: { name: true } });
      if (clash) return NextResponse.json({ error: `Já existe um cargo chamado "${clash.name}". Escolha outro nome.` }, { status: 409 });
      updateData.name = trimmed;
    }
    if (description !== undefined) updateData.description = description?.trim() || null;
    // Grava só o catálogo atual (chaves antigas migradas, desconhecidas descartadas).
    if (permissions !== undefined) {
      if (typeof permissions !== "object" || permissions === null || Array.isArray(permissions)) return NextResponse.json({ error: "Permissões inválidas." }, { status: 400 });
      updateData.permissions = normalizePermissions(permissions);
    }

    const role = await prisma.role.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json({ data: role });
  } catch (error) {
    console.error("Erro ao atualizar cargo:", error);
    return NextResponse.json({ error: "Não foi possível atualizar o cargo." }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const guard = await requireModule("permissoes");
  if (guard.response) return guard.response;
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "ID do cargo é obrigatório." }, { status: 400 });
    }

    // Qualquer cargo pode ser excluído, inclusive os de sistema: o acesso de administrador vem de User.role ("admin"),
    // e os usuários do cargo ficam sem cargo (roleId nulo) até receberem outro em /usuarios.
    const role = await prisma.role.findUnique({ where: { id }, select: { id: true } });
    if (!role) {
      return NextResponse.json({ error: "Cargo não encontrado." }, { status: 404 });
    }

    await prisma.role.delete({ where: { id } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Erro ao excluir cargo:", error);
    return NextResponse.json({ error: "Não foi possível excluir o cargo." }, { status: 500 });
  }
}