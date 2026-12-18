#!/usr/bin/env bash
# ============================================================================
#  backup.sh — OPS-19: tutarli PostgreSQL yedegi (+ belgeler, + checksum, + saklama).
#
#  Belgeler (ProjectDocument.content, bytea), audit log, baseline/snapshot ve LDAP
#  ayarlari TEK veritabaninda oldugu icin pg_dump (tek snapshot transaction'i)
#  hepsini tutarli yakalar; ayri dosya deposu YOKTUR.
#
#  Ortam:
#    DATABASE_URL            PostgreSQL URI
#                            (veya PGHOST/PGUSER/PGPASSWORD/PGDATABASE)
#    BACKUP_DIR              hedef klasor (vars: ./backups)
#    BACKUP_RETENTION_DAYS   bu gunden eski yedekler silinir (vars: 14)
#    BACKUP_KEEP_MIN         yas ne olursa olsun en yeni N yedek korunur (vars: 3)
#    BACKUP_PASSPHRASE       tanimliysa dosya AES-256 (openssl, PBKDF2) ile sifrelenir
#  Cikti: gitsis-public-<UTC>.dump[.enc] + .sha256 + .manifest
#  NOT: JWT_SECRET / LDAP_SETTINGS_KEY / BACKUP_PASSPHRASE yedege GIRMEZ; ayri saklayin.
# ============================================================================
set -euo pipefail
umask 077
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib/common.sh
source "$HERE/lib/common.sh"

need pg_dump; need psql; need pg_restore
if [[ -n "${DATABASE_URL:-}" ]]; then pg_from_url "$DATABASE_URL"; fi
[[ -n "${PGDATABASE:-}" ]] || die "DATABASE_URL (veya PGDATABASE) gerekli"

BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
KEEP_MIN="${BACKUP_KEEP_MIN:-3}"
[[ "$RETENTION_DAYS" =~ ^[0-9]+$ && "$KEEP_MIN" =~ ^[0-9]+$ ]] || die "BACKUP_RETENTION_DAYS/BACKUP_KEEP_MIN sayi olmali"
mkdir -p "$BACKUP_DIR"

STEM="gitsis-public-$(date -u +%Y%m%dT%H%M%SZ)"
TMP="$BACKUP_DIR/.$STEM.partial"
MANTMP="$BACKUP_DIR/.$STEM.manifest.partial"
# Yalniz kendi urettigimiz gecici dosyalar silinir (sabit onekli, bos olamaz).
cleanup() { find "$BACKUP_DIR" -maxdepth 1 -name ".$STEM.*" -type f -delete 2>/dev/null || true; }
trap cleanup EXIT

info "manifest (satir sayilari + audit ozeti) aliniyor"
{
  echo "format=1"; echo "created_utc=${STEM#gitsis-public-}"; echo "database=$PGDATABASE"
  echo "server_version=$(psql_q 'SHOW server_version')"
  manifest_lines
} > "$MANTMP"

info "pg_dump (custom format, tek snapshot)"
pg_dump --format=custom --compress=6 --no-owner --no-privileges --file="$TMP"
pg_restore --list "$TMP" >/dev/null || die "olusan dump okunamadi (pg_restore --list basarisiz)"

FINAL="$BACKUP_DIR/$STEM.dump"
if [[ -n "${BACKUP_PASSPHRASE:-}" ]]; then
  need openssl
  info "sifreleniyor (AES-256-CBC, PBKDF2)"
  openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE -in "$TMP" -out "$TMP.enc"
  mv "$TMP.enc" "$FINAL.enc"
  FINAL="$FINAL.enc"
else
  mv "$TMP" "$FINAL"
  echo "UYARI: BACKUP_PASSPHRASE tanimsiz — yedek SIFRESIZ (belgeler/parola hash'leri icerir)." >&2
fi
echo "encrypted=$([[ "$FINAL" == *.enc ]] && echo yes || echo no)" >> "$MANTMP"
mv "$MANTMP" "$BACKUP_DIR/$STEM.manifest"
echo "$(sha256_of "$FINAL")  $(basename "$FINAL")" > "$BACKUP_DIR/$STEM.sha256"

info "saklama: ${RETENTION_DAYS} gunden eski silinir, en yeni ${KEEP_MIN} korunur"
i=0
while IFS= read -r m; do
  i=$((i+1)); s="$(basename "$m" .manifest)"
  if [[ $i -le $KEEP_MIN ]]; then continue; fi
  if [[ -n "$(find "$m" -mtime +"$RETENTION_DAYS" -print 2>/dev/null)" ]]; then
    find "$BACKUP_DIR" -maxdepth 1 -type f -name "$s.*" -delete
    echo "   silindi: $s"
  fi
done < <(ls -1 "$BACKUP_DIR"/gitsis-public-*.manifest 2>/dev/null | sort -r)

echo "TAMAM: $FINAL ($(du -h "$FINAL" | cut -f1))"
