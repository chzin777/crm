/**
 * O mesmo app da Meta atende a Óticas Brasil e a ZEISS: cada CRM só aceita eventos da própria conta do WhatsApp
 * (META_WHATSAPP_ACCOUNT_ID). `entryId` é o id da conta (WABA) no webhook. Sem conta configurada, aceita tudo.
 */
export function isOwnWhatsAppAccount(entryId: string | undefined, accountId = process.env.META_WHATSAPP_ACCOUNT_ID) {
  const own = accountId?.trim();
  return !own || entryId === own;
}
