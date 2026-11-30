import { NextResponse } from "next/server";
import { z } from "zod";
import { getUserAccess, requireApiSession } from "@/lib/api-auth";
import { consultarUnilentesPedidos, UnilentesApiError } from "@/lib/unilentes/unilentes-service";
import type { UnilentesQueryParams, UnilentesRomaneioFilter } from "@/lib/unilentes/types";
import { reportError } from "@/lib/monitoring/error-reporter";

const querySchema = z.object({
  id_pedido: z.string().trim().optional(),
  tipo_data: z.enum(["prazo_entrega", "data_emissao", "data_saida"]).optional(),
  data_inicio: z.string().trim().optional(),
  data_fim: z.string().trim().optional(),
  data_emissao_inicio: z.string().trim().optional(),
  data_emissao_fim: z.string().trim().optional(),
  data_saida_inicio: z.string().trim().optional(),
  data_saida_fim: z.string().trim().optional(),
  prazo_entrega_inicio: z.string().trim().optional(),
  prazo_entrega_fim: z.string().trim().optional(),
  codigo_cliente: z.string().trim().optional(),
  romaneio: z.enum(["emitido", "pendente"]).optional(),
});

async function checkAccess() {
  const user = await requireApiSession();
  if (!user) {
    return { error: NextResponse.json({ error: "Não autenticado." }, { status: 401 }) };
  }

  const access = await getUserAccess(user.id);
  if (
    !access?.isAdmin &&
    !access?.modules.chat &&
    !access?.modules.produtos &&
    !access?.modules.contatos &&
    !access?.modules.ia &&
    !access?.modules.painel
  ) {
    return {
      error: NextResponse.json(
        { error: "Sem permissão para consultar pedidos da Unilentes." },
        { status: 403 }
      ),
    };
  }

  return { user };
}

function buildQueryParams(input: z.infer<typeof querySchema>): UnilentesQueryParams {
  const params: UnilentesQueryParams = {
    id_pedido: input.id_pedido || undefined,
    codigo_cliente: input.codigo_cliente || undefined,
    romaneio: input.romaneio as UnilentesRomaneioFilter | undefined,
    data_emissao_inicio: input.data_emissao_inicio || undefined,
    data_emissao_fim: input.data_emissao_fim || undefined,
    data_saida_inicio: input.data_saida_inicio || undefined,
    data_saida_fim: input.data_saida_fim || undefined,
    prazo_entrega_inicio: input.prazo_entrega_inicio || undefined,
    prazo_entrega_fim: input.prazo_entrega_fim || undefined,
  };

  if (input.data_inicio && input.data_fim) {
    const tipo = input.tipo_data || "prazo_entrega";
    if (tipo === "data_emissao") {
      params.data_emissao_inicio = input.data_inicio;
      params.data_emissao_fim = input.data_fim;
    } else if (tipo === "data_saida") {
      params.data_saida_inicio = input.data_inicio;
      params.data_saida_fim = input.data_fim;
    } else {
      params.prazo_entrega_inicio = input.data_inicio;
      params.prazo_entrega_fim = input.data_fim;
    }
  }

  return params;
}

export async function GET(request: Request) {
  const authCheck = await checkAccess();
  if (authCheck.error) return authCheck.error;

  const url = new URL(request.url);
  const rawParams: Record<string, string> = {};
  url.searchParams.forEach((val, key) => {
    if (val) rawParams[key] = val;
  });

  const parsed = querySchema.safeParse(rawParams);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Parâmetros de consulta inválidos.", details: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const queryParams = buildQueryParams(parsed.data);
    const result = await consultarUnilentesPedidos(queryParams);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof UnilentesApiError) {
      return NextResponse.json({ error: error.message, details: error.details }, { status: error.status });
    }
    void reportError("unilentes.pedidos.get", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erro ao consultar pedidos da Unilentes." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const authCheck = await checkAccess();
  if (authCheck.error) return authCheck.error;

  const jsonBody = await request.json().catch(() => null);
  const parsed = querySchema.safeParse(jsonBody ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Corpo da requisição inválido.", details: parsed.error.issues },
      { status: 400 }
    );
  }

  try {
    const queryParams = buildQueryParams(parsed.data);
    const result = await consultarUnilentesPedidos(queryParams);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof UnilentesApiError) {
      return NextResponse.json({ error: error.message, details: error.details }, { status: error.status });
    }
    void reportError("unilentes.pedidos.post", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Erro ao consultar pedidos da Unilentes." },
      { status: 500 }
    );
  }
}
