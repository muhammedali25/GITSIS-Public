#!/bin/sh
# docker-entrypoint.sh — OPS-14: DATABASE_URL'i parolayi URL-KACISLAYARAK kurar.
#
# compose parolayi bir URL icine GOMMEZ (ozel karakterli parola `@ / # ? :` URL'yi bozuyordu);
# ayri degiskenler verilir, URL burada encodeURIComponent ile uretilir. DATABASE_URL zaten
# tanimliysa (yerel calistirma, harici DB) DOKUNULMAZ.
#   DB_HOST (vars. db) DB_PORT (5432) DB_USER (gitsis) DB_NAME (gitsis_rmt)
#   POSTGRES_PASSWORD  veya  POSTGRES_PASSWORD_FILE (Docker/compose secret dosyasi)
# Parola argv'ye konmaz (ps'te gorunmez); node'a ortam degiskeniyle gecer.
set -eu

if [ -z "${DATABASE_URL:-}" ]; then
  if [ -z "${POSTGRES_PASSWORD:-}" ] && [ -n "${POSTGRES_PASSWORD_FILE:-}" ]; then
    POSTGRES_PASSWORD="$(cat "$POSTGRES_PASSWORD_FILE")"
    export POSTGRES_PASSWORD
  fi
  if [ -z "${POSTGRES_PASSWORD:-}" ]; then
    echo "HATA: DATABASE_URL veya POSTGRES_PASSWORD(_FILE) tanimli olmali." >&2
    exit 1
  fi
  DATABASE_URL="$(node -e '
    const e = process.env;
    const enc = (v) => encodeURIComponent(v).replace(/[!*()\x27]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
    process.stdout.write("postgresql://" + enc(e.DB_USER || "gitsis") + ":" + enc(e.POSTGRES_PASSWORD) + "@" +
      (e.DB_HOST || "db") + ":" + (e.DB_PORT || "5432") + "/" + enc(e.DB_NAME || "gitsis_rmt") + "?schema=public");
  ')"
  export DATABASE_URL
fi

exec "$@"
