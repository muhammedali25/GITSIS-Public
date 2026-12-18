#!/usr/bin/env bash
# ============================================================================
#  verify-restore.sh — geri yuklenen DB'yi dogrular.
#    scripts/verify-restore.sh <postgresql://hedef> [yedek.manifest]
#  Kontroller: anahtar tablo satir sayilari (manifest ile karsilastirma), belge
#  bayt toplami, AuditLog surekliligi (manifestteki sinira kadar sayi + sirali
#  id ozeti), ldap-abac defteri + tetikleyiciler. Cikis 0=OK, 1=FAIL.
#  Yedek alinirken yazma surerse restore >= manifest beklenir (WARN); audit
#  kaydi eksilmesi/degismesi FAIL'dir.
# ============================================================================
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$HERE/lib/common.sh"
need psql
TARGET="${1:-${RESTORE_DATABASE_URL:-}}"; MAN="${2:-}"
[[ -n "$TARGET" ]] || die "kullanim: verify-restore.sh <postgresql://hedef> [manifest]"
pg_from_url "$TARGET"
fail=0
mf() { grep -m1 "^$1=" "$MAN" | cut -d= -f2-; }

if [[ -n "$MAN" && ! -f "$MAN" ]]; then die "manifest yok: $MAN"; fi
bound=""; if [[ -n "$MAN" ]]; then bound="$(mf audit.max_created)"; fi
cur="$(manifest_lines "$bound")" || die "hedefe baglanilamadi"
cv() { echo "$cur" | grep -m1 "^$1=" | cut -d= -f2-; }

printf '%-28s %12s %12s  %s\n' KONTROL BEKLENEN GERCEK SONUC
while IFS= read -r line; do
  k="${line%%=*}"; v="${line#*=}"
  case "$k" in rows.*|documents.bytes) ;; *) continue;; esac
  exp="-"; res="INFO"
  if [[ -n "$MAN" ]]; then
    exp="$(mf "$k")"
    if [[ "$v" == "$exp" ]]; then res="OK"
    elif [[ "$v" =~ ^[0-9]+$ && "$exp" =~ ^[0-9]+$ && "$v" -ge "$exp" ]]; then res="WARN(>)"
    else res="FAIL"; fail=1; fi
  elif [[ "$v" == "missing" ]]; then res="FAIL"; fail=1; fi
  printf '%-28s %12s %12s  %s\n' "$k" "$exp" "$v" "$res"
done <<< "$cur"

# Audit sureklilik
ac="$(cv audit.count_upto)"; ah="$(cv audit.hash_upto)"
if [[ -n "$MAN" ]]; then
  eac="$(mf audit.count_upto)"; eah="$(mf audit.hash_upto)"
  r=OK; if [[ "$ac" != "$eac" || "$ah" != "$eah" ]]; then r=FAIL; fail=1; fi
  printf '%-28s %12s %12s  %s\n' "audit.count_upto" "$eac" "$ac" "$r"
  printf '%-28s %12s %12s  %s\n' "audit.hash_upto(md5)" "${eah:0:8}.." "${ah:0:8}.." "$r"
  echo "   audit siniri: ${bound:-<bos>}"
else
  printf '%-28s %12s %12s  %s\n' "audit.count" "-" "$ac" INFO
fi
# LDAP/ABAC
r=OK; if [[ "$(cv ldap_abac.ledger)" != "1" ]]; then r=FAIL; fail=1; fi
printf '%-28s %12s %12s  %s\n' "ldap_abac.ledger" 1 "$(cv ldap_abac.ledger)" "$r"
tg="$(cv ldap_abac.triggers)"; r=OK
if ! [[ "$tg" =~ ^[0-9]+$ && "$tg" -ge 1 ]]; then r=FAIL; fail=1; fi
printf '%-28s %12s %12s  %s\n' "ldap_abac.triggers" ">=1" "$tg" "$r"
mig="$(psql_q "SELECT count(*) FROM _prisma_migrations" 2>/dev/null || echo yok)"
printf '%-28s %12s %12s  %s\n' "_prisma_migrations" "-" "$mig" INFO

if [[ $fail -eq 0 ]]; then echo "SONUC: DOGRULAMA BASARILI"; else echo "SONUC: DOGRULAMA BASARISIZ" >&2; fi
exit $fail
