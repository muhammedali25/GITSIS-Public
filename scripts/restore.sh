#!/usr/bin/env bash
# ============================================================================
#  restore.sh — OPS-19: yedekten geri yukleme (guvenli varsayilanlarla).
#
#    scripts/restore.sh <yedek.dump|.dump.enc> --target <postgresql://...> [--force-overwrite] [--no-verify]
#    (hedef: --target veya RESTORE_DATABASE_URL; DATABASE_URL'e ASLA otomatik dusmez)
#
#  - .sha256 dosyasi varsa dogrular (yoksa --skip-checksum gerekir)
#  - .enc ise BACKUP_PASSPHRASE ile cozer (gecici dosya 0700 dizinde, cikista silinir)
#  - hedef veritabaninda tablo varsa --force-overwrite OLMADAN REDDEDER (cikis 3)
#  - sonunda (yan yana .manifest varsa) verify-restore.sh calistirir
#  Uygulamayi (backend) once DURDURUN. Eski surum yedegi sonrasi: pnpm run db:migrate.
# ============================================================================
set -euo pipefail
umask 077
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$HERE/lib/common.sh"
need pg_restore; need psql

FILE=""; TARGET="${RESTORE_DATABASE_URL:-}"; FORCE=0; VERIFY=1; SKIPSUM=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGET="${2:?--target degeri eksik}"; shift 2;;
    --force-overwrite) FORCE=1; shift;;
    --no-verify) VERIFY=0; shift;;
    --skip-checksum) SKIPSUM=1; shift;;
    -h|--help) sed -n 2,14p "$0"; exit 0;;
    -*) die "bilinmeyen secenek: $1";;
    *) FILE="$1"; shift;;
  esac
done
[[ -f "$FILE" ]] || die "yedek dosyasi yok: '$FILE'"
[[ -n "$TARGET" ]] || die "hedef belirtilmedi (--target veya RESTORE_DATABASE_URL)"

STEMPATH="${FILE%.enc}"; STEMPATH="${STEMPATH%.dump}"
SUMFILE="$STEMPATH.sha256"
if [[ -f "$SUMFILE" ]]; then
  want="$(cut -d' ' -f1 "$SUMFILE")"; got="$(sha256_of "$FILE")"
  [[ "$want" == "$got" ]] || die "CHECKSUM UYUSMUYOR (bozuk/degistirilmis yedek): beklenen=$want bulunan=$got" 4
  info "checksum dogru"
elif [[ $SKIPSUM -eq 0 ]]; then
  die "$SUMFILE yok; dogrulama olmadan devam icin --skip-checksum"
fi

WORK="$(mktemp -d)"; chmod 700 "$WORK"
cleanup() { find "$WORK" -maxdepth 1 -type f -name 'restore.dump' -delete 2>/dev/null || true; rmdir "$WORK" 2>/dev/null || true; }
trap cleanup EXIT
DUMP="$FILE"
if [[ "$FILE" == *.enc ]]; then
  need openssl
  [[ -n "${BACKUP_PASSPHRASE:-}" ]] || die "sifreli yedek: BACKUP_PASSPHRASE gerekli"
  DUMP="$WORK/restore.dump"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$FILE" -out "$DUMP" \
    || die "cozme basarisiz (yanlis passphrase?)"
fi
pg_restore --list "$DUMP" >/dev/null || die "dump okunamiyor"

# Hedef baglantisi
pg_from_url "$TARGET"
TDB="$PGDATABASE"
ntab="$(psql_q "SELECT count(*) FROM pg_tables WHERE schemaname='public'")" \
  || die "hedefe baglanilamadi (veritabani var mi? createdb gerekir)"
if [[ "$ntab" -gt 0 && $FORCE -ne 1 ]]; then
  die "hedef '$TDB' BOS DEGIL ($ntab tablo). Uzerine yazmak icin --force-overwrite (ONCE mevcut veriyi yedekleyin)." 3
fi

# Istemci (pg_restore) sunucudan YENI ise (or. istemci 17, sunucu 16) pg_restore
# sunucunun tanimadigi "SET transaction_timeout" oturum ayarini gonderir ve
# --exit-on-error ile yukleme durur. Bu durumda dump SQL'e cevrilir, yalniz o
# satir suzulur ve yine TEK transaction + ON_ERROR_STOP ile yuklenir.
# RESTORE_FILTER_SESSION=1 ayni yolu elle secer (deneme icin).
restore_dump() {
  local cmaj smaj
  cmaj="$(pg_restore --version | grep -oE '[0-9]+' | head -1)"
  smaj="$(( $(psql_q "SHOW server_version_num") / 10000 ))"
  if [[ "${RESTORE_FILTER_SESSION:-0}" == "1" || "$cmaj" -gt "$smaj" ]]; then
    info "pg_restore $cmaj, sunucu $smaj: oturum ayari suzulerek yukleniyor"
    pg_restore "$@" --no-owner --no-privileges -f - "$DUMP" \
      | sed -e '/^SET transaction_timeout = /d' \
      | psql -X -q -v ON_ERROR_STOP=1 --single-transaction -d "$TDB" >/dev/null
  else
    pg_restore "$@" --no-owner --no-privileges --exit-on-error --single-transaction -d "$TDB" "$DUMP"
  fi
}

if [[ "$ntab" -gt 0 ]]; then
  info "UYARI: '$TDB' uzerine yaziliyor (--clean --if-exists)"
  restore_dump --clean --if-exists
else
  info "bos veritabanina yukleniyor: $TDB"
  restore_dump
fi
psql_q "ANALYZE" >/dev/null
info "geri yukleme tamam"

if [[ $VERIFY -eq 1 ]]; then
  if [[ -f "$STEMPATH.manifest" ]]; then
    bash "$HERE/verify-restore.sh" "$TARGET" "$STEMPATH.manifest"
  else
    bash "$HERE/verify-restore.sh" "$TARGET"
  fi
fi
