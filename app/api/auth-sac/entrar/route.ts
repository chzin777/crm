import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { conferirNoSac, sincronizarPessoa, ssoAtivo } from "@/lib/sac-sso";

/**
 * Entrada do CRM com o login central do SAC Avodah.
 *
 * 1. Pergunta ao SAC se o e-mail e a senha conferem.
 * 2. Conferiu: cria/atualiza o usuário daqui com a mesma senha.
 * 3. Abre a sessão pelo Better Auth, como antes (a resposta dele volta inteira,
 *    com o cookie).
 *
 * Conta só do CRM (sem pessoa no SAC, ex.: o admin inicial) continua entrando
 * com a senha daqui. Conta ligada ao SAC não: lá é a palavra final, então senha
 * velha ou pessoa arquivada no SAC não entra aqui. Com o SAC fora do ar, vale a
 * última senha conferida, para o CRM não parar junto.
 */

const RECUSADA = "E-mail ou senha inválidos. Confira seus dados e tente novamente.";

export async function POST(request: Request) {
  const corpo = (await request.json().catch(() => null)) as { email?: unknown; password?: unknown } | null;
  const email = typeof corpo?.email === "string" ? corpo.email.trim().toLowerCase() : "";
  const password = typeof corpo?.password === "string" ? corpo.password : "";
  if (!email || !password || email.length > 254 || password.length > 200) {
    return NextResponse.json({ erro: RECUSADA }, { status: 401 });
  }

  if (ssoAtivo()) {
    const sac = await conferirNoSac(email, password);
    if (sac.ok) {
      await sincronizarPessoa(sac.pessoa, password);
    } else if (sac.motivo === "bloqueado") {
      return NextResponse.json({ erro: "Muitas tentativas. Aguarde alguns minutos e tente de novo." }, { status: 429 });
    } else if (sac.motivo === "trocar_senha") {
      return NextResponse.json({ erro: "Sua senha é provisória. Entre primeiro no SAC para criar a senha definitiva." }, { status: 403 });
    } else if (sac.motivo === "invalida") {
      const local = await prisma.user.findUnique({ where: { email }, select: { sacPessoaId: true } });
      if (local?.sacPessoaId) return NextResponse.json({ erro: RECUSADA }, { status: 401 });
      // Conta só do CRM: segue para a senha daqui.
    }
    // "indisponivel": segue com a senha guardada aqui.
  }

  try {
    return await auth.api.signInEmail({
      body: { email, password },
      headers: request.headers,
      asResponse: true,
    });
  } catch (erro) {
    console.error("[auth-sac] abrir sessão:", erro instanceof Error ? erro.message : erro);
    return NextResponse.json({ erro: RECUSADA }, { status: 401 });
  }
}
