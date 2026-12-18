import "server-only";
import Redis from "ioredis";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * Redis do CRM (prefixo próprio "intel:"). Valores gravados em gzip: o Redis é compartilhado e tem teto de memória.
 * Qualquer falha do Redis cai para o cálculo direto: o cache nunca derruba a tela.
 */
const PREFIX = "intel:";
const globalForRedis = globalThis as typeof globalThis & { intelRedis?: Redis | null; intelInflight?: Map<string, Promise<unknown>> };

export function redis(): Redis | null {
  if (globalForRedis.intelRedis !== undefined) return globalForRedis.intelRedis;
  const url = process.env.INTEL_REDIS_URL || process.env.REDIS_URL;
  if (!url) return (globalForRedis.intelRedis = null);
  const client = new Redis(url, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 2_000,
    commandTimeout: 2_000,
    retryStrategy: (attempt) => Math.min(attempt * 500, 5_000),
  });
  let reported = false;
  client.on("error", (error) => {
    if (reported) return;
    reported = true;
    console.error("[cache] Redis indisponível, calculando direto:", error.message);
  });
  client.on("ready", () => {
    reported = false;
  });
  return (globalForRedis.intelRedis = client);
}

const inflight = (globalForRedis.intelInflight ??= new Map());

/** Cliente já conectado (a fila offline fica desligada: sem isso o primeiro comando falharia). */
async function ready(): Promise<Redis | null> {
  const client = redis();
  if (!client || client.status === "ready") return client;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 3_000);
    client.once("ready", () => {
      clearTimeout(timer);
      resolve(client);
    });
  });
}

/** Versão das regras dos relatórios: mudou o cálculo, sobe este número (o cache antigo deixa de valer). */
const REPORT_VERSION = "11";

/** Versão dos dados: muda a cada sincronização, invalidando de uma vez todos os relatórios em cache. */
export async function dataVersion(): Promise<string> {
  try {
    return `${REPORT_VERSION}.${(await (await ready())?.get(PREFIX + "versao")) ?? "0"}`;
  } catch {
    return `${REPORT_VERSION}.0`;
  }
}

export async function bumpDataVersion() {
  try {
    await (await ready())?.set(PREFIX + "versao", String(Date.now()));
  } catch {
    /* sem Redis: o TTL curto dos relatórios resolve */
  }
}

/** Valor em cache ou calculado uma vez só (mesmo com várias telas pedindo ao mesmo tempo). */
export async function cached<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
  const client = await ready();
  const fullKey = PREFIX + key;
  if (client) {
    try {
      const hit = await client.getBuffer(fullKey);
      if (hit) return JSON.parse(gunzipSync(hit).toString("utf8")) as T;
    } catch {
      /* segue para o cálculo */
    }
  }
  const pending = inflight.get(fullKey) as Promise<T> | undefined;
  if (pending) return pending;
  const request = (async () => {
    const value = await loader();
    if (client) {
      try {
        await client.set(fullKey, gzipSync(JSON.stringify(value)), "EX", ttlSeconds);
      } catch {
        /* sem cache desta vez */
      }
    }
    return value;
  })().finally(() => inflight.delete(fullKey));
  inflight.set(fullKey, request);
  return request;
}

/** Trava distribuída (vale entre containers): só um processo sincroniza com o VMSet por vez. */
export async function withLock<T>(name: string, ttlSeconds: number, work: () => Promise<T>): Promise<T | null> {
  const client = await ready();
  const key = PREFIX + "trava:" + name;
  const token = `${process.pid}-${Date.now()}`;
  if (client) {
    try {
      const ok = await client.set(key, token, "EX", ttlSeconds, "NX");
      if (!ok) return null;
    } catch {
      return null;
    }
  }
  try {
    return await work();
  } finally {
    if (client) {
      await client
        .eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", 1, key, token)
        .catch(() => {});
    }
  }
}
