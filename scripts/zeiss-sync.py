#!/usr/bin/env python3
"""Leva ao CRM ZEISS as vendas e os clientes das lojas ZEISS, a partir do espelho do VMSet que já existe no CRM da Óticas Brasil.

No banco da Óticas Brasil só há SELECT, em transação somente leitura. Cliente que também compra na Óticas Brasil entra
com o cadastro básico e só com as compras das lojas ZEISS (nada de conversas, notas, pontuação ou compras da rede).
A cada minuto traz o que mudou; de hora em hora confere tudo e tira o que foi cancelado no VMSet.
Ambiente: STORES ("34,38,39"). Uso: zeiss-sync.py [--once]
"""
import datetime as dt
import os
import re
import subprocess
import sys
import tempfile
import time

SOURCE = ["docker", "exec", "-i", "crm-postgres", "sh", "-c", 'psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"']
TARGET = ["docker", "exec", "-i", "crm-zeiss-postgres", "sh", "-c", 'psql -X -q -t -A -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"']
STORES = [code.strip() for code in os.environ.get("STORES", "").split(",") if re.fullmatch(r"\s*\d+\s*", code)]
IN_STORES = "(" + ",".join(f"'{code}'" for code in STORES) + ")"
SALE = '"key","sourceKey","partnerId","customerName","store","seller","orderNumber","invoiceNumber","orderDate","invoiceDate","type","category","subcategory","productCode","description","brand","quantity","amount","discount","payment","paymentTerms","paymentAmount","itemMovementId","syncedAt"'
CONTACT = '"id","sourceKey","name","cpf","phone","email","birthDate","gender","city","neighborhood","state","ageRange","marketingOptOut","marketingOptOutAt","marketingOptOutReason","emailOptOut","emailOptOutAt","invalidWhatsApp","invalidWhatsAppAt","invalidWhatsAppReason"'
IMPORTED = '"sourceFile","sourceRow","sourceKey","data"'
VIEWS = ["VmsetCustomerStats", "VmsetInvoiceOrder", "VmsetCustomerOrder", "CustomerOrderSummary", "DailySalesSummary"]


def log(message):
    print(f"[{dt.datetime.now():%Y-%m-%d %H:%M:%S}] {message}", flush=True)


def run(command, script=None, stdin=None, stdout=subprocess.PIPE):
    done = subprocess.run(command, input=script.encode() if script is not None else None, stdin=stdin, stdout=stdout, stderr=subprocess.PIPE, timeout=900)
    if done.returncode:
        raise RuntimeError(done.stderr.decode(errors="replace").strip()[:500])
    return (done.stdout or b"").decode()


def export(query, file):
    script = f"BEGIN TRANSACTION READ ONLY;\nSET LOCAL statement_timeout = '10min';\nCOPY ({query}) TO STDOUT WITH (FORMAT csv);\nCOMMIT;\n"
    run(SOURCE, script=script, stdout=file)
    file.flush()


def sync(full):
    where = f'v."store" IN {IN_STORES}'
    if not full:
        since = run(TARGET, """SELECT to_char(max("syncedAt") - interval '10 minutes', 'YYYY-MM-DD HH24:MI:SS.US') FROM "VmsetSale";""").strip()
        full = not since
        if since:
            where += f""" AND v."syncedAt" > '{since}'"""
    keys = f'SELECT v."sourceKey" FROM "VmsetSale" v WHERE {where} AND v."sourceKey" IS NOT NULL'
    columns = lambda names, alias: ",".join(f"{alias}.{name}" for name in names.split(","))
    with tempfile.TemporaryDirectory(prefix="zeiss-sync-") as folder:
        os.chmod(folder, 0o700)
        parts = {
            "sale": (SALE, "VmsetSale", f'SELECT {columns(SALE, "v")} FROM "VmsetSale" v WHERE {where}'),
            "contact": (CONTACT, "Contact", f'SELECT {columns(CONTACT, "c")} FROM "Contact" c WHERE c."sourceKey" IN ({keys})'),
            "imported": (IMPORTED, "ImportedSale", f"""SELECT {columns(IMPORTED, "i")} FROM "ImportedSale" i WHERE i."sourceKey" IN ({keys}) AND i."data"->>'LOJA' IN {IN_STORES}"""),
        }
        script = os.path.join(folder, "load.sql")
        with open(script, "wb") as out:
            out.write(b"BEGIN;\n")
            for name, (cols, table, query) in parts.items():
                out.write(f'CREATE TEMP TABLE s_{name} ON COMMIT DROP AS SELECT {cols} FROM "{table}" LIMIT 0;\nCOPY s_{name} FROM STDIN WITH (FORMAT csv);\n'.encode())
                out.flush()
                export(query, out)
                out.write(b"\\.\n")
            out.write(load_sql(full).encode())
        with open(script, "rb") as source:
            output = run(TARGET, stdin=source)
    stats = {name: int(value) for name, value in re.findall(r"^(\w+)=(\d+)$", output, re.M)}
    if any(stats.values()):
        for view in VIEWS:
            run(TARGET, f'REFRESH MATERIALIZED VIEW "{view}";')
        log(f"{'completa' if full else 'novas'}: {stats}")
    return stats


def load_sql(full):
    changed = [name for name in SALE.split(",") if name not in ('"key"', '"syncedAt"')]
    # Tira o que foi cancelado/alterado no VMSet; trava: só se o espelho devolveu pelo menos metade do que já existe.
    gone = """WITH gone AS (DELETE FROM "VmsetSale" v WHERE NOT EXISTS (SELECT 1 FROM s_sale s WHERE s."key" = v."key")
  AND (SELECT count(*) FROM s_sale) >= 0.5 * (SELECT count(*) FROM "VmsetSale") RETURNING 1) SELECT 'removidas=' || count(*) FROM gone;""" if full else ""
    return f"""
WITH up AS (
  INSERT INTO "VmsetSale" ({SALE}) SELECT {SALE} FROM s_sale
  ON CONFLICT ("key") DO UPDATE SET {", ".join(f"{c} = EXCLUDED.{c}" for c in [*changed, '"syncedAt"'])}
  WHERE ({", ".join(f'"VmsetSale".{c}' for c in changed)}) IS DISTINCT FROM ({", ".join(f"EXCLUDED.{c}" for c in changed)})
  RETURNING 1) SELECT 'vendas=' || count(*) FROM up;
{gone}
WITH up AS (
  INSERT INTO "Contact" ({CONTACT}, "updatedAt") SELECT {CONTACT}, now() FROM s_contact ON CONFLICT DO NOTHING RETURNING 1)
SELECT 'clientes=' || count(*) FROM up;
-- A tabela não tem chave única e a origem tem linhas iguais: só entra o que falta para igualar a quantidade da origem.
WITH up AS (
  INSERT INTO "ImportedSale" ({IMPORTED}) SELECT {IMPORTED} FROM (
    SELECT i.*, md5(i."data"::text) AS hash, row_number() OVER (PARTITION BY i."sourceKey", i."sourceFile", i."sourceRow", md5(i."data"::text)) AS n FROM s_imported i) i
  WHERE EXISTS (SELECT 1 FROM "Contact" c WHERE c."sourceKey" = i."sourceKey")
    AND i.n > (SELECT count(*) FROM "ImportedSale" e WHERE e."sourceKey" = i."sourceKey" AND e."sourceFile" = i."sourceFile" AND e."sourceRow" = i."sourceRow" AND md5(e."data"::text) = i.hash)
  RETURNING 1)
SELECT 'historico=' || count(*) FROM up;
WITH agg AS (
  SELECT v."sourceKey", (array_agg(v."store" ORDER BY v."orderDate" DESC NULLS LAST))[1] AS store,
    count(DISTINCT v."store" || '-' || v."orderNumber") FILTER (WHERE v."type" = 'Venda')::int AS purchases,
    COALESCE(sum(v."amount") FILTER (WHERE v."type" = 'Venda'), 0)::numeric(14, 2) AS total,
    to_char(max(v."orderDate") FILTER (WHERE v."type" = 'Venda'), 'YYYY-MM-DD') || 'T03:00:00.000Z' AS last
  FROM "VmsetSale" v WHERE v."sourceKey" IS NOT NULL GROUP BY 1),
upd AS (
  UPDATE "Contact" c SET "purchases" = agg.purchases, "totalSpent" = agg.total, "lastPurchaseDate" = agg.last,
    "store" = COALESCE(c."store", agg.store), "updatedAt" = now()
  FROM agg WHERE c."sourceKey" = agg."sourceKey"
    AND (c."purchases", c."totalSpent", c."lastPurchaseDate") IS DISTINCT FROM (agg.purchases, agg.total, agg.last) RETURNING 1)
SELECT 'totais=' || count(*) FROM upd;
COMMIT;
"""


def main():
    if not STORES:
        raise SystemExit("Configure STORES")
    if sys.argv[1:] == ["--once"]:
        log(str(sync(True)))
        return
    last_full = 0.0
    while True:
        full = not last_full or time.monotonic() - last_full >= 3600
        try:
            sync(full)
            if full:
                last_full = time.monotonic()
        except Exception as error:
            log(f"ERRO: {str(error)[:400]}")
        time.sleep(60)


if __name__ == "__main__":
    main()
