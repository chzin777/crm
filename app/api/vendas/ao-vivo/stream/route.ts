import { requireModule } from "@/lib/api-auth";
import { salesStoreScope } from "@/lib/app-sales";
import { liveSnapshot, subscribeLive, type LiveEvent } from "@/lib/sales-live/live-db";
import { scopeOrdersEvent, scopeSnapshot } from "@/lib/sales-live/scope";

const HEARTBEAT_MS = 20_000;

/** Recorta cada evento às lojas do gerente antes de enviar (goal de loja fora do escopo não vai). */
function scopeEvent(event: LiveEvent, stores: number[] | null): LiveEvent | null {
  if (stores === null) return event;
  if (event.type === "snapshot") return { type: "snapshot", snapshot: scopeSnapshot(event.snapshot, stores) };
  if (event.type === "orders") return scopeOrdersEvent(event, stores);
  if (event.type === "goal" && event.store !== null && !stores.includes(Number(String(event.store).replace(/\D/g, "")))) return null;
  return event;
}

/** Canal SSE das vendas ao vivo: retrato ao conectar e, a cada ciclo do poller, os pedidos novos ou alterados. */
export async function GET(request: Request) {
  const guard = await requireModule("vendas");
  if (guard.response) return guard.response;
  const stores = await salesStoreScope(guard.user.id);

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const send = (event: LiveEvent) => {
        const scoped = scopeEvent(event, stores);
        if (scoped) write(`event: ${scoped.type}\ndata: ${JSON.stringify(scoped)}\n\n`);
      };
      const unsubscribe = subscribeLive(send);
      const heartbeat = setInterval(() => write(": ping\n\n"), HEARTBEAT_MS);
      cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
      };
      request.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // Conexão já encerrada.
        }
      });
      write("retry: 5000\n\n");
      void liveSnapshot().then(({ snapshot }) => {
        if (snapshot) send({ type: "snapshot", snapshot });
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
