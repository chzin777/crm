#!/usr/bin/env bash
# Publica o CRM ZEISS sem queda (blue/green), a partir do mesmo commit que já está no ar na Óticas Brasil.
# Nunca toca nos containers, no banco ou no proxy da Óticas Brasil: falhou aqui, só a ZEISS fica na versão anterior.
#   deploy-zeiss.sh         publica se a versão da ZEISS estiver diferente da que está no ar na Óticas Brasil
# Chamado pelo timer crm-zeiss-deploy.timer. Log: /var/log/crm-zeiss-deploy.log
main() {
  set -uo pipefail
  local repo=/opt/crm dir=/opt/crm-zeiss log=/var/log/crm-zeiss-deploy.log
  local runtime="$dir/runtime" sha version active idle port waited=0
  say() { echo "[$(TZ=America/Sao_Paulo date '+%Y-%m-%d %H:%M:%S %z')] [crm-zeiss] $*" | tee -a "$log"; }
  compose() { docker compose -p crm-zeiss --project-directory "$dir" -f "$repo/deploy/zeiss/docker-compose.yml" "$@" >> "$log" 2>&1; }
  live() { curl -fsS -m 5 "http://127.0.0.1:$1/api/health" 2>/dev/null | sed -n 's/.*"commit":"\([0-9a-f]*\)".*/\1/p'; }
  point() { printf 'set $crm_upstream crm-zeiss-app-%s:3000;\n' "$1" > "$runtime/proxy/active.conf"; }

  exec 8>/run/crm-zeiss-deploy.lock
  flock -n 8 || return 0
  sha="$(live 3000)"
  [ -n "$sha" ] || return 0
  [ "$(live 3010)" = "$sha" ] && return 0
  # Versão que já falhou não é tentada de novo a cada minuto; apague runtime/failed para insistir.
  [ "$(cat "$runtime/failed" 2>/dev/null)" = "$sha" ] && return 0
  git -C "$repo" cat-file -e "$sha:deploy/zeiss/docker-compose.yml" 2>/dev/null || return 0
  version="$(git -C "$repo" log -1 --format=%s "$sha" | grep -oE '^v[0-9.]+' || echo sem-versao)"
  mkdir -p "$runtime/proxy" "$dir/redis/data"
  active="$(cat "$runtime/active-color" 2>/dev/null)"
  if [ "$active" = blue ]; then idle=green; port=3012; else idle=blue; port=3011; fi
  fail() { say "ERRO: $*; versão anterior da ZEISS mantida"; echo "$sha" > "$runtime/failed"; return 1; }

  say "início: $version ($sha) na cor $idle"
  if ! docker image inspect "crm-zeiss-app:$sha" >/dev/null 2>&1; then
    git -C "$repo" archive "$sha" | docker build --build-arg BRAND=zeiss --build-arg "GIT_COMMIT=$sha" --build-arg "APP_VERSION=$version" -t "crm-zeiss-app:$sha" - >> "$log" 2>&1 \
      || { fail "montagem falhou"; return 1; }
  fi
  docker tag "crm-zeiss-app:$sha" "crm-zeiss-app:$idle"
  compose up -d postgres pgbouncer redis || { fail "banco ou cache não subiu"; return 1; }
  compose up -d --no-deps --force-recreate "crm-zeiss-app-$idle" || { fail "app não subiu"; return 1; }
  until [ "$(live "$port")" = "$sha" ]; do
    if [ "$waited" -ge 120 ]; then docker logs --tail 30 "crm-zeiss-app-$idle" >> "$log" 2>&1; docker stop "crm-zeiss-app-$idle" >/dev/null; fail "app não respondeu"; return 1; fi
    sleep 2; waited=$((waited + 2))
  done
  point "$idle"
  compose up -d --no-deps crm-proxy
  docker exec crm-zeiss-proxy nginx -s reload >> "$log" 2>&1
  waited=0
  until [ "$(live 3010)" = "$sha" ]; do
    if [ "$waited" -ge 15 ]; then
      [ -n "$active" ] && { point "$active"; docker exec crm-zeiss-proxy nginx -s reload >> "$log" 2>&1; }
      docker stop "crm-zeiss-app-$idle" >/dev/null; fail "virada não confirmada"; return 1
    fi
    sleep 1; waited=$((waited + 1))
  done
  echo "$idle" > "$runtime/active-color"
  rm -f "$runtime/failed"
  if [ -n "$active" ]; then sleep 10; docker stop -t 30 "crm-zeiss-app-$active" >/dev/null 2>&1; fi
  # Mantém as 3 últimas versões da ZEISS.
  docker images crm-zeiss-app --format '{{.CreatedAt}}\t{{.Tag}}' | sort -r | cut -f2 | grep -vE '^(blue|green)$' | tail -n +4 | xargs -r -I{} docker rmi "crm-zeiss-app:{}" >/dev/null 2>&1
  say "OK: $version ($sha) no ar na cor $idle"
}
main "$@"
exit $?
