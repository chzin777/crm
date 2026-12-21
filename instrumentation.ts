/**
 * Rede de segurança do processo Node: promessa rejeitada sem `.catch` ou exceção solta em tarefa de fundo
 * (relógio, disparos, webhooks) vira log estruturado + registro em /api/health?details=1, sem derrubar o container.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const flag = Symbol.for("crm.process-guards");
  const scope = globalThis as Record<symbol, unknown>;
  if (scope[flag]) return; // hot reload / import duplo: um único par de handlers
  scope[flag] = true;

  const { reportError } = await import("@/lib/monitoring/error-reporter");
  process.on("unhandledRejection", (reason) => {
    console.error("[process] unhandledRejection:", reason instanceof Error ? reason.stack ?? reason.message : reason);
    void reportError("process.unhandledRejection", reason).catch(() => undefined);
  });
  process.on("uncaughtException", (error) => {
    console.error("[process] uncaughtException:", error.stack ?? error.message);
    void reportError("process.uncaughtException", error).catch(() => undefined);
  });

  // Desligamento gracioso do deploy (docker stop = SIGTERM, 30 s de prazo): o disparo de campanha termina o envio em
  // andamento e fica marcado para a nova instância retomar sozinha. Com NEXT_MANUAL_SIG_HANDLE (Dockerfile) o Next
  // não sai antes disso.
  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    console.info(`[process] ${signal}: encerrando disparos de campanha antes de sair`);
    void import("@/lib/campaign-dispatch")
      .then(({ shutdownDispatches }) => shutdownDispatches(SHUTDOWN_DISPATCH_MS))
      .then((campaigns) => { if (campaigns.length) console.info(`[process] ${campaigns.length} disparo(s) marcado(s) para retomar na nova instância`); })
      .catch((error) => console.error("[process] desligamento dos disparos:", error))
      .finally(() => process.exit(0));
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  // Boot: depois que o servidor estabiliza, retoma os disparos interrompidos pelo deploy/queda (o relógio do chat
  // repete a verificação a cada minuto; a trava no banco garante uma instância por disparo).
  setTimeout(() => {
    void import("@/lib/campaign-dispatch")
      .then(({ listDispatchJobs }) => listDispatchJobs())
      .catch((error) => console.error("[process] retomada automática dos disparos:", error));
  }, BOOT_RESUME_DELAY_MS).unref();

  // /painel: aquece a visão padrão (30 dias) no Redis para a primeira visita depois do deploy abrir na hora.
  setTimeout(() => {
    void import("@/lib/customer-dashboard")
      .then(({ getCustomerDashboard, getCustomerDashboardOptions }) => Promise.all([getCustomerDashboard({ preset: "30d", compare: "prev", inactiveDays: 90 }), getCustomerDashboardOptions()]))
      .catch((error) => console.error("[process] aquecimento do painel:", error));
  }, BOOT_RESUME_DELAY_MS * 2).unref();

  // Cobrança (Financeiro): retoma a fila de envio após deploy/queda; a trava por item no banco evita envio em dobro.
  setInterval(() => {
    if (closing) return;
    void import("@/lib/billing/service")
      // Régua automática: no horário configurado em /financeiro/regua dispara as etapas ativas (uma vez por dia).
      .then(({ runBillingQueue, runAutoRegua }) => Promise.all([runAutoRegua(), runBillingQueue()]))
      .catch((error) => console.error("[process] fila de cobrança:", error));
  }, BILLING_QUEUE_MS).unref();

  // E-mail marketing: agendadas que venceram e campanhas esperando cota do Resend (renova por dia/mês). A trava por
  // campanha no banco e o "FOR UPDATE SKIP LOCKED" por envio evitam e-mail em dobro entre as cores do blue/green.
  setInterval(() => {
    if (closing) return;
    void import("@/lib/email-marketing/server")
      .then(({ runEmailQueue }) => runEmailQueue())
      .catch((error) => console.error("[process] fila de e-mail marketing:", error));
    // Entregues, devolvidos, aberturas e cliques: consulta o Resend a cada 10 min.
    void import("@/lib/email-marketing/server")
      .then(({ syncResendStatuses }) => syncResendStatuses())
      .catch((error) => console.error("[process] situação dos e-mails no Resend:", error));
  }, EMAIL_QUEUE_MS).unref();

  // NPS da compra no site: 2 dias depois do pedido concluído (horário comercial); a reserva por pedido no banco evita
  // envio em dobro entre as cores do blue/green.
  if (process.env.NPS_SITE_DISABLED !== "1") {
    setInterval(() => {
      if (closing) return;
      void import("@/lib/nps-site")
        .then(({ runSiteNpsSweep }) => runSiteNpsSweep())
        .catch((error) => console.error("[process] NPS da compra no site:", error));
    }, 60_000).unref();
  }

  // NPS das lojas ZEISS Vision Center: pede a aprovação dos modelos na Meta e acompanha quando forem aprovados.
  setInterval(() => {
    if (closing) return;
    void import("@/lib/nps-zeiss")
      .then(({ refreshZeissTemplates }) => refreshZeissTemplates())
      .catch((error) => console.error("[process] modelos de NPS da ZEISS:", error));
  }, 60_000).unref();

  // Sacola abandonada da loja online: lembrete no WhatsApp de 3 a 24 h depois (horário comercial); a reserva por sacola
  // no banco evita envio em dobro entre as cores do blue/green.
  if (process.env.CART_REMINDER_DISABLED !== "1") {
    setInterval(() => {
      if (closing) return;
      void import("@/lib/ecommerce-engagement")
        .then(({ runAbandonedCartSweep }) => runAbandonedCartSweep())
        .catch((error) => console.error("[process] sacola abandonada:", error));
    }, 60_000).unref();
  }

  // Inteligência comercial: espelho incremental do VMSet (vendas em páginas de 7 dias, estoque a cada 15 min) e o
  // resumo diário no WhatsApp. A trava no Redis deixa só uma cor do blue/green sincronizando; o resumo tem trava por dia.
  if (process.env.INTEL_SYNC_DISABLED !== "1") {
    let intelSyncing = false;
    const intelSync = () => {
      if (intelSyncing || closing) return;
      intelSyncing = true;
      void import("@/lib/inteligencia/sync")
        .then(({ runSync }) => runSync())
        .catch((error) => console.error("[process] sincronização da inteligência:", error))
        .finally(() => { intelSyncing = false; });
    };
    setTimeout(intelSync, BOOT_RESUME_DELAY_MS * 4).unref();
    setInterval(intelSync, INTEL_SYNC_MS).unref();
    setInterval(() => {
      if (closing) return;
      void import("@/lib/inteligencia/daily-summary")
        .then(({ runDailySummary }) => runDailySummary())
        .catch((error) => console.error("[process] resumo diário da inteligência:", error));
    }, 60_000).unref();
  }

  // Instagram: consulta de reserva a cada 5 min (aviso perdido, app fora do ar). Gravação idempotente entre as cores.
  let instagramSyncing = false;
  setInterval(() => {
    if (instagramSyncing || closing) return;
    instagramSyncing = true;
    void import("@/lib/instagram/server")
      .then(({ syncInstagram }) => syncInstagram())
      .catch((error) => console.error("[process] consulta do Instagram:", error))
      .finally(() => { instagramSyncing = false; });
  }, INSTAGRAM_SYNC_MS).unref();

  // Presença: a cada 20 s, Online sem interação além do limite de /configuracoes vira Offline (não depende do navegador
  // aberto). Atualização condicional no banco: rodar nas duas cores do blue/green ao mesmo tempo é inofensivo.
  let sweeping = false;
  setInterval(() => {
    if (sweeping || closing) return;
    sweeping = true;
    void import("@/lib/chat/operator-presence")
      .then(({ autoOfflineInactive }) => autoOfflineInactive())
      .catch((error) => console.error("[process] varredura de presença:", error))
      .finally(() => { sweeping = false; });
  }, PRESENCE_SWEEP_MS).unref();
}

/** Intervalo da retomada da fila de cobrança. */
const BILLING_QUEUE_MS = 60_000;

/** Intervalo da fila de e-mail marketing. */
const EMAIL_QUEUE_MS = 60_000;

/** Intervalo da sincronização da inteligência comercial com o VMSet. */
const INTEL_SYNC_MS = 10 * 60_000;

/** Intervalo da consulta de reserva do Instagram. */
const INSTAGRAM_SYNC_MS = 5 * 60_000;

/** Intervalo da varredura de inatividade dos operadores. */
const PRESENCE_SWEEP_MS = 20_000;

/** Espera máxima pelo envio em andamento no SIGTERM (o docker dá 30 s antes de matar o processo). */
const SHUTDOWN_DISPATCH_MS = 20_000;
/** Espera depois do boot antes de retomar disparos (banco, Meta e healthcheck estáveis). */
const BOOT_RESUME_DELAY_MS = 8_000;
