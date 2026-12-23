import "server-only";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { createDatabaseUrl } from "@/lib/database-url";

/**
 * Postgres do CRM pelo PgBouncer (modo transação), schema próprio "inteligencia".
 * Pool pequeno: o painel nunca disputa conexões com o CRM.
 */
const globalForDb = globalThis as typeof globalThis & { intelPool?: Pool; intelSchema?: Promise<void> };

export function pool(): Pool {
  if (!globalForDb.intelPool) {
    const p = new Pool({
      // Mesma conexão do CRM (DB_* do .env, pelo PgBouncer); INTEL_DATABASE_URL só para testes locais.
      connectionString: process.env.INTEL_DATABASE_URL || createDatabaseUrl(process.env),
      max: Number(process.env.INTEL_DB_POOL_MAX ?? 5),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      // Cada consulta tem teto: uma tela nunca segura uma conexão do PgBouncer por muito tempo
      // (o PgBouncer não aceita statement_timeout na abertura da conexão; o limite fica no cliente).
      query_timeout: 60_000,
      application_name: "inteligencia",
    });
    p.on("error", (error) => console.error("[db]", error.message));
    globalForDb.intelPool = p;
  }
  return globalForDb.intelPool;
}

export async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  await ensureSchema();
  const result = await pool().query<T>(text, params);
  return result.rows;
}

/** Transação numa única conexão (o PgBouncer em modo transação mantém o mesmo servidor até o COMMIT). */
export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  await ensureSchema();
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Inserção em lotes (um INSERT ... SELECT FROM unnest por lote), nunca uma linha por vez nem tudo de uma vez. */
export async function insertBatches(client: PoolClient, table: string, columns: { name: string; type: string }[], rows: unknown[][], batchSize = 2000) {
  const cols = columns.map((c) => c.name).join(", ");
  const unnest = columns.map((c, i) => `$${i + 1}::${c.type}[]`).join(", ");
  for (let start = 0; start < rows.length; start += batchSize) {
    const batch = rows.slice(start, start + batchSize);
    const arrays = columns.map((_, i) => batch.map((row) => row[i]));
    await client.query(`INSERT INTO ${table} (${cols}) SELECT * FROM unnest(${unnest})`, arrays);
  }
}

const SCHEMA = `
CREATE SCHEMA IF NOT EXISTS inteligencia;
CREATE TABLE IF NOT EXISTS inteligencia.produto (
  codigo text PRIMARY KEY, descricao text NOT NULL, marca text NOT NULL, categoria text NOT NULL, preco numeric NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS inteligencia.loja (
  codigo int PRIMARY KEY, nome text NOT NULL, regiao text NOT NULL, rotulo text NOT NULL, sub text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS inteligencia.estoque (
  loja int NOT NULL, produto text NOT NULL, qtd numeric NOT NULL, PRIMARY KEY (loja, produto)
);
CREATE TABLE IF NOT EXISTS inteligencia.estoque_diario (
  dia date NOT NULL, loja int NOT NULL, marca text NOT NULL, categoria text NOT NULL, qtd numeric NOT NULL, valor numeric NOT NULL,
  PRIMARY KEY (dia, loja, marca, categoria)
);
CREATE TABLE IF NOT EXISTS inteligencia.venda_item (
  id text PRIMARY KEY, dia date NOT NULL, loja int NOT NULL, pedido text NOT NULL, cliente text,
  marca text NOT NULL, categoria text NOT NULL, descricao text, produto text,
  qtd numeric NOT NULL, valor numeric NOT NULL, pagamento text NOT NULL
);
CREATE INDEX IF NOT EXISTS venda_item_dia_loja ON inteligencia.venda_item (dia, loja);
CREATE INDEX IF NOT EXISTS venda_item_cliente_dia ON inteligencia.venda_item (cliente, dia) WHERE cliente IS NOT NULL;
CREATE INDEX IF NOT EXISTS venda_item_produto_dia ON inteligencia.venda_item (produto, dia) WHERE produto IS NOT NULL;
CREATE INDEX IF NOT EXISTS venda_item_loja_produto ON inteligencia.venda_item (loja, produto, dia) WHERE produto IS NOT NULL;
CREATE TABLE IF NOT EXISTS inteligencia.devolucao (
  id text PRIMARY KEY, dia date NOT NULL, loja int NOT NULL, pedido text NOT NULL,
  marca text NOT NULL, categoria text NOT NULL, produto text, qtd numeric NOT NULL, valor numeric NOT NULL
);
ALTER TABLE inteligencia.devolucao ADD COLUMN IF NOT EXISTS motivo text;
CREATE INDEX IF NOT EXISTS devolucao_dia_loja ON inteligencia.devolucao (dia, loja);
CREATE TABLE IF NOT EXISTS inteligencia.sync_dia (
  dia date PRIMARY KEY, itens int NOT NULL, devolucoes int NOT NULL, sincronizado_em timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE inteligencia.sync_dia ADD COLUMN IF NOT EXISTS todas_lojas boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS inteligencia.sync_estado (
  chave text PRIMARY KEY, valor text, atualizado_em timestamptz NOT NULL DEFAULT now()
);
`;

export function ensureSchema(): Promise<void> {
  globalForDb.intelSchema ??= pool()
    .query(SCHEMA)
    .then(() => undefined)
    .catch((error) => {
      globalForDb.intelSchema = undefined;
      throw error;
    });
  return globalForDb.intelSchema;
}
