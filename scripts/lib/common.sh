#!/usr/bin/env bash
# Ortak yardimcilar (backup.sh / restore.sh / verify-restore.sh tarafindan source edilir).
# Gizli degerler (parola/passphrase) ASLA yazdirilmaz, diske yazilmaz, `ps`'te gorunmez
# (PGPASSWORD ortam degiskeni + `openssl -pass env:` kullanilir).

die() { echo "HATA: $*" >&2; exit "${2:-1}"; }
info() { echo "==> $*"; }

# Yalniz %XX dizilerini cozer: '+' bosluk DEGILDIR (URL userinfo'sunda), '\n' / '\t' gibi ters
# bolulu diziler yorumlanmaz. Gecersiz '%' (ardindan 2 onaltilik hane yoksa) oldugu gibi kalir.
urldecode() {
  local s="$1" out="" pre rest h ch
  while [[ "$s" == *%* ]]; do
    pre="${s%%%*}"; rest="${s#*%}"; h="${rest:0:2}"
    if [[ "$h" =~ ^[0-9A-Fa-f]{2}$ ]]; then
      printf -v ch '\x'"$h"; out+="$pre$ch"; s="${rest:2}"
    else
      out+="$pre%"; s="$rest"
    fi
  done
  printf '%s' "$out$s"
}

# pg_from_url <PostgreSQL URI> -> PG* degiskenleri (export)
pg_from_url() {
  local url="$1" rest creds hostpart
  [[ "$url" =~ ^postgres(ql)?:// ]] || die "gecersiz veritabani URL'si (postgresql:// bekleniyor)"
  rest="${url#*://}"; rest="${rest%%\?*}"
  creds="${rest%%@*}"; hostpart="${rest#*@}"
  [[ "$rest" == *@* ]] || { creds=""; hostpart="$rest"; }
  if [[ -n "$creds" ]]; then
    export PGUSER; PGUSER="$(urldecode "${creds%%:*}")"
    if [[ "$creds" == *:* ]]; then export PGPASSWORD; PGPASSWORD="$(urldecode "${creds#*:}")"; fi
  fi
  local hp="${hostpart%%/*}"
  export PGDATABASE; PGDATABASE="$(urldecode "${hostpart#*/}")"
  export PGHOST="${hp%%:*}"
  if [[ "$hp" == *:* ]]; then export PGPORT="${hp##*:}"; fi
  return 0
}

need() { command -v "$1" >/dev/null 2>&1 || die "'$1' bulunamadi"; }

sha256_of() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }

psql_q() { psql -X -At -v ON_ERROR_STOP=1 -c "$1"; }

# Anahtar tablolar (satir sayisi manifest/dogrulama icin)
KEY_TABLES=(User Project ProjectMember Requirement TestCase TraceabilityLink GlossaryTerm Approval Comment Component ProjectSnapshot SnapshotItem ProjectDocument AuditLog SystemAuditLog SystemSetting SystemMigration)

# manifest_lines [audit_bound] -> "anahtar=deger" satirlari (mevcut PG* baglantisi)
manifest_lines() {
  local bound="${1:-}" t n
  for t in "${KEY_TABLES[@]}"; do
    n="$(psql_q "SELECT count(*) FROM \"$t\"" 2>/dev/null || echo missing)"
    echo "rows.$t=$n"
  done
  echo "documents.bytes=$(psql_q 'SELECT coalesce(sum(octet_length(content)),0) FROM "ProjectDocument"' 2>/dev/null || echo missing)"
  if [[ -z "$bound" ]]; then
    bound="$(psql_q "SELECT coalesce(to_char(max(\"createdAt\"),'YYYY-MM-DD\"T\"HH24:MI:SS.US'),'') FROM \"AuditLog\"" 2>/dev/null || true)"
  fi
  echo "audit.max_created=$bound"
  if [[ -n "$bound" ]]; then
    echo "audit.count_upto=$(psql_q "SELECT count(*) FROM \"AuditLog\" WHERE \"createdAt\" <= '$bound'::timestamp")"
    echo "audit.hash_upto=$(psql_q "SELECT coalesce(md5(string_agg(id, ',' ORDER BY \"createdAt\", id)),'') FROM \"AuditLog\" WHERE \"createdAt\" <= '$bound'::timestamp")"
  else
    echo "audit.count_upto=0"; echo "audit.hash_upto="
  fi
  echo "ldap_abac.ledger=$(psql_q "SELECT count(*) FROM \"SystemMigration\" WHERE key='ldap-abac-v1'" 2>/dev/null || echo missing)"
  echo "ldap_abac.triggers=$(psql_q "SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal" 2>/dev/null || echo missing)"
}
