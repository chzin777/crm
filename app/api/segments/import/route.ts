import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiSession } from "@/lib/api-auth";
import { parseSpreadsheet } from "@/lib/spreadsheet";
import { invalidateCache } from "@/lib/cache";
import { forbidUnless } from "@/lib/api-auth";
import { isValidEmail, normalizeEmail } from "@/lib/email-marketing/blocks";

const MAX_FILE_BYTES = 15 * 1024 * 1024;
const MAX_ROWS = 50_000;

const normalizeHeader = (value: string) =>
  value.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

const digitsOf = (value: string | undefined) => (value ?? "").replace(/\D/g, "");

/** CPF/CNPJ só com números; repõe zeros à esquerda que o Excel apaga em colunas numéricas. */
function documentKey(value: string | undefined) {
  const digits = digitsOf(value);
  if (digits.length >= 9 && digits.length <= 11) return digits.padStart(11, "0");
  if (digits.length >= 12 && digits.length <= 14) return digits.padStart(14, "0");
  return null;
}

/** Telefone como gravado no CRM (DDD + número), com e sem o 9 do celular. */
function phoneKeys(ddd: string | undefined, phone: string | undefined) {
  let digits = digitsOf(phone);
  const dddDigits = digitsOf(ddd).replace(/^0+/, "");
  if (digits.length >= 8 && digits.length <= 9 && dddDigits.length === 2) digits = dddDigits + digits;
  digits = digits.replace(/^0+/, "");
  if (digits.startsWith("55") && (digits.length === 12 || digits.length === 13)) digits = digits.slice(2);
  if (digits.length !== 10 && digits.length !== 11) return [];
  const keys = [digits];
  if (digits.length === 11 && digits[2] === "9") keys.push(digits.slice(0, 2) + digits.slice(3));
  if (digits.length === 10) keys.push(`${digits.slice(0, 2)}9${digits.slice(2)}`);
  return keys;
}

/** Data da planilha ("23/07/2025", "2025-07-23" ou serial do Excel) em "AAAA-MM-DD"; null se não reconhecer. */
function isoDay(value: string | undefined) {
  const text = (value ?? "").trim();
  const br = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  if (br) return `${br[3]}-${br[2].padStart(2, "0")}-${br[1].padStart(2, "0")}`;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return iso[0];
  if (/^\d{5}(\.\d+)?$/.test(text)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(text)) * 86_400_000).toISOString().slice(0, 10);
  return null;
}

type Columns = { document: number; ddd: number; phone: number; email: number; name: number; store: number; lastPurchase: number };

/** E-mail da célula em minúsculas; null se vazio ou inválido. */
function emailKey(value: string | undefined) {
  const email = normalizeEmail((value ?? "").replace(/^mailto:/i, ""));
  return email && isValidEmail(email) ? email : null;
}

function detectColumns(header: string[]): Columns {
  const keys = header.map(normalizeHeader);
  const find = (test: (key: string) => boolean) => keys.findIndex(test);
  const phone = [
    find((key) => key === "telefonecelular" || key === "celular"),
    find((key) => (key.includes("celular") || key.includes("whatsapp")) && !key.includes("ddd")),
    find((key) => (key.includes("telefone") || key.includes("fone")) && !key.includes("ddd")),
    find((key) => key === "tel" || key === "telcelular"),
  ].find((index) => index >= 0) ?? -1;
  const dddCandidates = keys.map((key, index) => (key.includes("ddd") ? index : -1)).filter((index) => index >= 0);
  return {
    email: find((key) => key === "email" || key === "emailcliente" || key === "correioeletronico" || (key.includes("email") && !key.includes("optout"))),
    document: find((key) => key.includes("cpf") || key.includes("cnpj") || key === "documento"),
    ddd: dddCandidates.find((index) => keys[index].includes("celular")) ?? dddCandidates[0] ?? -1,
    phone,
    name: find((key) => key === "nome" || key === "nomecliente" || key === "cliente" || key === "nomecompleto"),
    store: find((key) => key === "loja" || key === "ultimaloja" || key === "codloja" || key === "unidade"),
    lastPurchase: find((key) => key.startsWith("ultimacompra") || key.startsWith("dataultimacompra")),
  };
}

/**
 * Cruza uma planilha (.xlsx/.csv) com os contatos do CRM, por CPF/CNPJ, telefone e, na falta, e-mail.
 * Quem não existe na base é cadastrado na hora (nome, CPF, celular, e-mail, loja e última compra) e entra no segmento.
 * Contatos já existentes só ganham o e-mail da planilha quando ainda não têm nenhum (nada é sobrescrito).
 */
export async function POST(request: Request) {
  const forbidden = await forbidUnless("segments/import", "POST");
  if (forbidden) return forbidden;
  const user = await requireApiSession();
  if (!user) return NextResponse.json({ error: "Não autenticado." }, { status: 401 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Envie um arquivo .xlsx ou .csv." }, { status: 400 });
  if (!/\.(xlsx|csv|txt)$/i.test(file.name)) return NextResponse.json({ error: "Formato não suportado. Use .xlsx ou .csv." }, { status: 400 });
  if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: "Arquivo acima de 15 MB." }, { status: 400 });

  let rows: string[][];
  try {
    rows = parseSpreadsheet(file.name, Buffer.from(await file.arrayBuffer()));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Não foi possível ler a planilha." }, { status: 400 });
  }

  // Cabeçalho: primeira das 10 linhas iniciais com coluna de CPF/CNPJ, telefone ou e-mail.
  const headerIndex = rows.slice(0, 10).findIndex((row) => {
    const columns = detectColumns(row);
    return columns.document >= 0 || columns.phone >= 0 || columns.email >= 0;
  });
  if (headerIndex < 0) {
    return NextResponse.json({ error: "Não encontrei as colunas CPF/CNPJ, Telefone celular nem E-mail na planilha." }, { status: 400 });
  }
  const columns = detectColumns(rows[headerIndex]);
  const dataRows = rows.slice(headerIndex + 1, headerIndex + 1 + MAX_ROWS);

  const cell = (row: string[], index: number) => (index >= 0 ? (row[index] ?? "").toString().trim() : "");
  const parsed = dataRows.map((row) => ({
    document: columns.document >= 0 ? documentKey(row[columns.document]) : null,
    phones: columns.phone >= 0 ? phoneKeys(columns.ddd >= 0 ? row[columns.ddd] : undefined, row[columns.phone]) : [],
    email: columns.email >= 0 ? emailKey(row[columns.email]) : null,
    name: cell(row, columns.name).replace(/\s+/g, " "),
    store: cell(row, columns.store).replace(/^0+(?=\d)/, "") || null,
    lastPurchase: isoDay(cell(row, columns.lastPurchase)),
  }));
  const documents = [...new Set(parsed.flatMap((row) => (row.document ? [row.document] : [])))];
  const phones = [...new Set(parsed.flatMap((row) => row.phones))];
  const emails = [...new Set(parsed.flatMap((row) => (row.email ? [row.email] : [])))];

  // Duas consultas pelos índices de cpf e phone. Com cadastros repetidos, fica o que tem telefone.
  const [byDocumentRows, byPhoneRows, byEmailRows] = await Promise.all([
    documents.length
      ? prisma.$queryRaw<{ id: string; cpf: string }[]>`
          SELECT DISTINCT ON (cpf) id, cpf FROM "Contact"
          WHERE cpf = ANY(${documents}::text[])
          ORDER BY cpf, (COALESCE(phone, '') <> '') DESC, id`
      : Promise.resolve([]),
    phones.length
      ? prisma.$queryRaw<{ id: string; phone: string }[]>`
          SELECT DISTINCT ON (phone) id, phone FROM "Contact"
          WHERE phone = ANY(${phones}::text[])
          ORDER BY phone, id`
      : Promise.resolve([]),
    emails.length
      ? prisma.$queryRaw<{ id: string; email: string }[]>`
          SELECT DISTINCT ON (lower(btrim(email))) id, lower(btrim(email)) AS email FROM "Contact"
          WHERE lower(btrim(email)) = ANY(${emails}::text[])
          ORDER BY lower(btrim(email)), "updatedAt" DESC`
      : Promise.resolve([]),
  ]);
  const byDocument = new Map(byDocumentRows.map((row) => [row.cpf, row.id]));
  const byPhone = new Map(byPhoneRows.map((row) => [row.phone, row.id]));
  const byEmail = new Map(byEmailRows.map((row) => [row.email, row.id]));

  const contactIds = new Set<string>();
  let matchedByDocument = 0;
  let matchedByPhone = 0;
  let matchedByEmail = 0;
  let withoutKey = 0;
  // E-mail da planilha para contatos já existentes (gravado só onde o contato não tem e-mail).
  const emailFill = new Map<string, string>();
  // Linhas sem cadastro, uma por cliente: chave "cpf:<cpf>" (mesma do ERP, para a sincronização reaproveitar) ou "planilha:<celular>".
  const missing = new Map<string, (typeof parsed)[number]>();
  const missingRows: string[] = [];
  for (const row of parsed) {
    if (!row.document && row.phones.length === 0 && !row.email) { withoutKey++; continue; }
    const documentId = row.document ? byDocument.get(row.document) : undefined;
    const phoneId = documentId ? undefined : row.phones.map((phone) => byPhone.get(phone)).find(Boolean);
    const emailId = documentId || phoneId || !row.email ? undefined : byEmail.get(row.email);
    const id = documentId ?? phoneId ?? emailId;
    if (!id) {
      const key = row.document ? `cpf:${row.document}` : row.phones[0] ? `planilha:${row.phones[0]}` : `email:${row.email}`;
      if (!missing.has(key)) missing.set(key, row);
      missingRows.push(key);
      continue;
    }
    if (documentId) matchedByDocument++;
    else if (phoneId) matchedByPhone++;
    else matchedByEmail++;
    if (row.email && !emailId && !emailFill.has(id)) emailFill.set(id, row.email);
    contactIds.add(id);
  }

  // Cadastra quem não existe; skipDuplicates evita erro se o ERP criou o mesmo cliente nesse meio-tempo.
  const newKeys = [...missing.keys()];
  let created = 0;
  for (let start = 0; start < newKeys.length; start += 2000) {
    const chunk = newKeys.slice(start, start + 2000);
    const result = await prisma.contact.createMany({
      data: chunk.map((sourceKey) => {
        const row = missing.get(sourceKey)!;
        return {
          sourceKey,
          name: row.name || (row.phones[0] ? `Cliente ${row.phones[0]}` : row.email ? row.email.split("@")[0] : "Cliente da planilha"),
          cpf: row.document,
          phone: row.phones[0] ?? null,
          email: row.email,
          store: row.store,
          lastPurchaseDate: row.lastPurchase,
        };
      }),
      skipDuplicates: true,
    });
    created += result.count;
  }
  const createdIds = new Map<string, string>();
  for (let start = 0; start < newKeys.length; start += 5000) {
    const rowsFound = await prisma.contact.findMany({ where: { sourceKey: { in: newKeys.slice(start, start + 5000) } }, select: { id: true, sourceKey: true } });
    for (const row of rowsFound) createdIds.set(row.sourceKey, row.id);
  }
  let notFound = 0;
  for (const key of missingRows) {
    const id = createdIds.get(key);
    if (id) contactIds.add(id);
    else notFound++;
  }
  // Completa o e-mail de quem já existia e estava sem nenhum (nunca troca um e-mail já cadastrado).
  let emailsAdded = 0;
  const fills = [...emailFill.entries()];
  for (let start = 0; start < fills.length; start += 5000) {
    const chunk = fills.slice(start, start + 5000);
    emailsAdded += await prisma.$executeRaw`
      UPDATE "Contact" AS c SET email = v.email, "updatedAt" = NOW()
      FROM unnest(${chunk.map(([id]) => id)}::text[], ${chunk.map(([, email]) => email)}::text[]) AS v(id, email)
      WHERE c.id = v.id AND (c.email IS NULL OR btrim(c.email) = '')`;
  }
  if (created > 0 || emailsAdded > 0) await invalidateCache("dashboard", "audience:store:");

  // Prévia dos contatos vinculados (nome, celular, opt-out e se foram cadastrados agora pela planilha).
  const createdIdSet = new Set(createdIds.values());
  const linkedIds = [...contactIds];
  const contacts: { id: string; name: string; phone: string | null; email: string | null; optOut: boolean; created: boolean }[] = [];
  for (let start = 0; start < linkedIds.length; start += 5000) {
    const found = await prisma.contact.findMany({
      where: { id: { in: linkedIds.slice(start, start + 5000) } },
      select: { id: true, name: true, phone: true, email: true, marketingOptOut: true },
    });
    for (const contact of found) {
      contacts.push({ id: contact.id, name: contact.name, phone: contact.phone, email: contact.email, optOut: contact.marketingOptOut, created: createdIdSet.has(contact.id) });
    }
  }
  // Linhas da própria planilha que apontam para um contato já contado (repetidas no arquivo).
  const duplicateRows = Math.max(0, parsed.length - withoutKey - notFound - contactIds.size);

  return NextResponse.json({
    fileName: file.name,
    rows: dataRows.length,
    contactIds: [...contactIds],
    linked: contactIds.size,
    matchedByDocument,
    matchedByPhone,
    matchedByEmail,
    emailsAdded,
    withEmail: contacts.filter((contact) => contact.email && isValidEmail(normalizeEmail(contact.email))).length,
    created,
    notFound,
    withoutKey,
    duplicateRows,
    contacts,
    columns: {
      document: columns.document >= 0 ? rows[headerIndex][columns.document] : null,
      phone: columns.phone >= 0 ? rows[headerIndex][columns.phone] : null,
      ddd: columns.ddd >= 0 ? rows[headerIndex][columns.ddd] : null,
      email: columns.email >= 0 ? rows[headerIndex][columns.email] : null,
    },
  });
}
