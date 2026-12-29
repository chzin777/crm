# syntax=docker/dockerfile:1

# Stage 1: dependências completas (cacheadas enquanto os manifests não mudam)
FROM node:20-alpine AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# Stage 2: build (prisma generate + next build em modo standalone)
FROM node:20-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Outra marca com o mesmo código (brands/<marca>): --build-arg BRAND=zeiss. Vazio = Óticas Brasil, sem nenhuma troca.
ARG BRAND=
RUN if [ -n "$BRAND" ]; then node scripts/apply-brand.mjs "$BRAND" --dir /app; fi
# Versão do deploy (commit) para o Next detectar a troca blue/green: aba aberta na versão anterior recarrega a página
# inteira em vez de misturar as duas versões ("This page couldn't load" ao navegar logo depois de um deploy).
ARG GIT_COMMIT=unknown
ENV NEXT_DEPLOYMENT_ID=$GIT_COMMIT
# O prisma.config.ts exige as variáveis DB_*; aqui são apenas placeholders de build (nenhuma conexão é aberta).
RUN DB_HOST=build DB_PORT=5432 DB_NAME=build DB_USER=build DB_PASSWORD=build \
    BETTER_AUTH_SECRET=build-time-placeholder-secret-32-chars-min \
    npm run build

# Stage 3: runtime mínimo, sem devDependencies nem código-fonte
FROM node:20-alpine AS runner
WORKDIR /app
# NEXT_MANUAL_SIG_HANDLE: o SIGTERM do deploy é tratado em instrumentation.ts (disparos terminam o envio e ficam
# marcados para a nova instância retomar) antes de o processo sair.
# NODE_OPTIONS: sem ele o Node limita o heap a ~790 MB num container de 1,5 GB e o app cai por falta de memória
# (exit 139, bad gateway). 1152 MB = 75% do mem_limit de 1536m, sobrando espaço para memória nativa (ffmpeg, buffers).
ENV NODE_ENV=production \
    NODE_OPTIONS=--max-old-space-size=1152 \
    NEXT_TELEMETRY_DISABLED=1 \
    NEXT_MANUAL_SIG_HANDLE=true \
    PORT=3000 \
    HOSTNAME=0.0.0.0

# O áudio gravado no navegador precisa virar ogg/opus para a Meta aceitar.
RUN apk add --no-cache ffmpeg
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Versão e commit (passados pelo deploy/auto-deploy.sh) expostos em /api/health.
ARG GIT_COMMIT=unknown
ARG APP_VERSION=unknown
ENV GIT_COMMIT=$GIT_COMMIT \
    APP_VERSION=$APP_VERSION \
    NEXT_DEPLOYMENT_ID=$GIT_COMMIT

USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/login >/dev/null 2>&1 || exit 1
CMD ["node", "server.js"]
