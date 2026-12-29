#!/usr/bin/env python3
"""Filtro de lojas entre um CRM de marca (ZEISS) e a API do VMSet (vmset-stock-api.py). Somente leitura.

O CRM ZEISS fala só com este serviço, que repassa a consulta e devolve apenas o que é das lojas de STORES. O que não dá
para separar por loja é recusado ou volta vazio: nada da Óticas Brasil passa por engano. Não abre conexão no Oracle.

Ambiente: UPSTREAM_TOKEN (chave da API do VMSet), GATEWAY_TOKEN (chave do CRM ZEISS), STORES ("34,38,39"),
UPSTREAM_URL, GATEWAY_HOST, GATEWAY_PORT.
"""
import datetime
import hmac
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlparse
from urllib.request import Request, urlopen

UPSTREAM = os.environ.get("UPSTREAM_URL", "http://127.0.0.1:9005").rstrip("/")
# A API do VMSet corta a lista de títulos neste tamanho: período cheio é dividido para não perder título das lojas.
MAX_RECEIVABLES = 20000


def norm(value):
    return re.sub(r"^0+(?=\d)", "", str(value if value is not None else "").strip())


def code_of(name):
    """Código no nome da unidade: "LJ 34-ZVC MARISTA..." -> "34"."""
    match = re.search(r"\bLJ\s*0*(\d+)", str(name or ""), re.I)
    return match.group(1) if match else None


def keep(items, stores, code):
    return [item for item in items or [] if code(item) in stores]


def by_code(field):
    return lambda item: norm(item.get(field))


def by_name(item):
    return code_of(item.get("store"))


def filter_payload(path, data, stores):
    """Resposta só com as lojas permitidas; None = consulta não liberada."""
    if path == "/catalog/products":
        return data  # cadastro de produtos, sem dado de loja nem de cliente
    if path == "/catalog/stock":
        return {**data, "items": [row for row in data.get("items") or [] if norm(row[1]) in stores]}
    if path == "/stock":
        return {**data, "items": keep(data.get("items"), stores, by_code("unit"))}
    if path in ("/sales/today", "/sales/range", "/returns/range"):
        result = {**data, "items": keep(data.get("items"), stores, by_code("store"))}
        if "returns" in data:
            result["returns"] = keep(data["returns"], stores, by_code("store"))
        return result
    if path == "/sellers/active":
        # Vendedor cuja loja principal é uma das permitidas; as outras lojas em que vendeu não aparecem.
        items = keep(data.get("items"), stores, by_code("store"))
        return {**data, "items": [{**item, "stores": [s for s in item.get("stores") or [] if norm(s) in stores]} for item in items]}
    if path in ("/receivables", "/orders/credit", "/orders/credit/history"):
        return {**data, "items": keep(data.get("items"), stores, by_code("storeCode"))}
    if path in ("/orders/pending", "/events", "/lab/customer"):
        return {**data, "items": keep(data.get("items"), stores, by_name)}
    if path == "/installments":
        items = keep(data.get("items"), stores, lambda item: code_of(item.get("loja")))
        return {"found": bool(items), "name": data.get("name") if items else None, "items": items}
    return None


def fetch(path, query):
    request = Request(f"{UPSTREAM}{path}{'?' + query if query else ''}", headers={"x-api-key": os.environ.get("UPSTREAM_TOKEN", "")})
    with urlopen(request, timeout=175) as response:
        return json.load(response)


def receivables(start, end, load=fetch):
    data = load("/receivables", f"from={start}&to={end}")
    first, last = datetime.date.fromisoformat(start), datetime.date.fromisoformat(end)
    if len(data.get("items") or []) < MAX_RECEIVABLES or first >= last:
        return data
    middle = first + (last - first) // 2
    left = receivables(start, middle.isoformat(), load)
    right = receivables((middle + datetime.timedelta(days=1)).isoformat(), end, load)
    return {**data, "items": left["items"] + right["items"]}


class Handler(BaseHTTPRequestHandler):
    def _send(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        url = urlparse(self.path)
        if url.path == "/health":
            return self._send(200, {"ok": True, "service": "vmset-store-gateway"})
        if not hmac.compare_digest(self.headers.get("x-api-key", ""), os.environ["GATEWAY_TOKEN"]):
            return self._send(401, {"error": "unauthorized"})
        if url.path.startswith("/franchise/"):
            return self._send(503, {"error": "franchise_not_configured"})
        if url.path == "/punctuality":
            return self._send(200, {"items": []})  # vem somado por CPF na rede toda: não há como separar por loja
        if filter_payload(url.path, {"items": []}, set()) is None:
            return self._send(404, {"error": "not_found"})
        try:
            query = parse_qs(url.query)
            start, end = query.get("from", [""])[0], query.get("to", [""])[0]
            split = url.path == "/receivables" and all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", value) for value in (start, end))
            data = receivables(start, end) if split else fetch(url.path, url.query)
            return self._send(200, filter_payload(url.path, data, STORES))
        except HTTPError as error:
            return self._send(error.code, {"error": "upstream"})
        except Exception as error:
            print(f"ERRO {url.path}: {str(error)[:200]}", flush=True)
            return self._send(503, {"error": "oracle_unavailable"})

    def log_message(self, *_):
        pass


STORES = {norm(code) for code in os.environ.get("STORES", "").split(",") if code.strip()}

if __name__ == "__main__":
    if not STORES or not os.environ.get("GATEWAY_TOKEN") or not os.environ.get("UPSTREAM_TOKEN"):
        raise SystemExit("Configure STORES, GATEWAY_TOKEN e UPSTREAM_TOKEN")
    ThreadingHTTPServer((os.environ.get("GATEWAY_HOST", "172.17.0.1"), int(os.environ.get("GATEWAY_PORT", "9007"))), Handler).serve_forever()
