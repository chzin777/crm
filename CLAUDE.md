# CRM Avodah — regras do projeto

Derivado do CRM da Óticas Brasil (mesma lógica, telas e fluxos), com identidade visual da Avodah
e WhatsApp pela Evolution API. É um projeto separado: não compartilha banco, código nem deploy
com o CRM da Óticas Brasil nem com o SAC da Avodah.

## Proteção de dados (inegociável)

Nunca apagar ou recriar dados sem autorização explícita do usuário:
`prisma db push --accept-data-loss`, `prisma migrate reset`, `DROP`/`TRUNCATE`, `DELETE` sem `WHERE`,
`docker compose down -v` ou remover `data/` no servidor. Antes de qualquer operação destrutiva:
parar, perguntar e fazer backup (`pg_dump`).

## Servidor

- SSH: alias `sac` (usuário `sac`, sem sudo). O SAC roda ao lado em `~/apps/avodah-sac` (pm2) — não mexer nele.
- Código: `~/apps/avodah-crm` (checkout do repositório bare `~/repos/avodah-crm.git`).
- Deploy: `git push origin main` → hook `post-receive` faz checkout e `docker compose up -d --build app`.
  Log do último deploy: `~/apps/avodah-crm/deploy.log`.
- Containers: `avodah-crm-app` (127.0.0.1:3100), `avodah-crm-postgres`, `avodah-crm-redis`.
  Dados persistentes em `~/apps/avodah-crm/data/` (`postgres/`, `redis/`, `files/` = anexos; `lib/minio.ts` grava em disco).
- `.env` só existe no servidor (modelo em `.env.example`).
- Schema: `docker compose run --rm tools npx prisma db push` (sem `--accept-data-loss`).
- Cron do usuário `sac` chama `/api/chat/clock` a cada minuto.

## WhatsApp

`lib/whatsapp.ts` fala com a Evolution (`http://evolution:8080`, instância `avodah-crm`). O webhook
(`/api/whatsapp/webhook?token=...`) traduz eventos do Baileys para o formato que o resto do CRM usa.
Sem janela de 24h; modelos de mensagem ficam na tabela `MessageTemplate`.

## Identidade visual

Tokens em `app/globals.css` (kit "Avodah SAC · Assets"): use as classes `av-*`
(`bg-av-surface`, `text-av-ink`, `bg-av-acento`, `text-av-muted`…) em vez de hex fixo.
Fonte Geist / Geist Mono (números). Tema claro e escuro via classe `.dark` no `<html>`.
Todo elemento clicável com `cursor-pointer`.
