# BuildKit gerekir (Docker 20.10: DOCKER_BUILDKIT=1). build_ca opsiyonel public CA PEM'dir.
# Linux kabulunde resmî registry digest'i dogrulandi (Node 24.24.0 guvenlik surumu).
ARG NODE_IMAGE=node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

FROM ${NODE_IMAGE} AS base
WORKDIR /app
RUN apt-get update -y && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable pnpm
# Eski build arg uyumlulugu: TLS dogrulamasi her zaman acik kalir.
ARG BUILD_INSECURE_TLS=0
RUN test "$BUILD_INSECURE_TLS" = "0" || { echo 'BUILD_INSECURE_TLS must be 0; use the build_ca secret.' >&2; exit 1; }
RUN --mount=type=secret,id=build_ca,target=/run/secrets/build_ca,required=false \
    if [ -f /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi \
    && corepack prepare pnpm@9.15.9 --activate

# Build context MUST be the repo root so the pnpm workspace can resolve.
# Copy only manifests first for a cache-friendly layer.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* .npmrc ./
COPY backend/package.json ./backend/

# Install dev + prod for the builder (Prisma needs devDeps).
# --ignore-scripts: backend postinstall'i `prisma generate`'dir; engine
# indirmeleri asagida tek noktada yapilir.
FROM base AS builder
RUN --mount=type=secret,id=build_ca,target=/run/secrets/build_ca,required=false \
    if [ -f /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi \
    && pnpm install --frozen-lockfile --filter gitsis-backend... --ignore-scripts
COPY . .
ARG SOURCE_MANIFEST_SHA256=
RUN if [ -n "$SOURCE_MANIFEST_SHA256" ]; then \
      node scripts/verify-build-source.mjs --expected "$SOURCE_MANIFEST_SHA256"; \
    else node scripts/verify-build-source.mjs; fi
RUN node scripts/check-linux-paths.mjs --git off
# Dosya izinleri kaynak klasörünün umask değerine bağlı kalmaz.
RUN chmod -R a+rX,go-w backend/src backend/prisma backend/scripts backend/healthcheck.js backend/package.json
RUN --mount=type=secret,id=build_ca,target=/run/secrets/build_ca,required=false \
    if [ -f /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi \
    && pnpm --filter gitsis-backend exec prisma generate
# `migrate` servisi bu hedefi kullanir (db-migrate.mjs + seed + prisma CLI gerekir).
COPY backend/scripts/docker-entrypoint.sh /usr/local/bin/gitsis-entrypoint.sh
ENTRYPOINT ["sh", "/usr/local/bin/gitsis-entrypoint.sh"]

# Runtime: prod-only install of this workspace package, then generate the
# Prisma client inside this stage's own pnpm store (pnpm layout'da node_modules
# kopyalamak calismaz). prisma CLI artik prod bagimliligi oldugu icin burada
# da generate edebiliriz.
FROM base AS runtime
RUN --mount=type=secret,id=build_ca,target=/run/secrets/build_ca,required=false \
    if [ -f /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi \
    && pnpm install --frozen-lockfile --filter gitsis-backend... --prod --ignore-scripts && pnpm store prune
# Cevrimdisi OCR (Karar 2/6): tesseract (tur + eng) + poppler (pdftoppm/pdfinfo). Imaj BIR KEZ internetli
# bir makinede derlenir, `docker save` ile kapali aga tasinir (OPERATIONS.md "OCR"). Surumler Debian bookworm
# deposundan gelir; kesin surum icin build-arg verin (orn. --build-arg TESSERACT_VERSION=5.3.0-2); bos = depodaki guncel.
# Gerekli dil verisi (tur, eng) yoksa derleme BASARISIZ olur. INSTALL_OCR=0 ile OCR'siz ince imaj uretilebilir.
ARG INSTALL_OCR=1
ARG TESSERACT_VERSION=
ARG TESSERACT_DATA_VERSION=
ARG POPPLER_VERSION=
RUN if [ "$INSTALL_OCR" = "1" ]; then \
      pin() { if [ -n "$2" ]; then echo "$1=$2"; else echo "$1"; fi; }; \
      apt-get update -y \
      && apt-get install -y --no-install-recommends \
           "$(pin tesseract-ocr "$TESSERACT_VERSION")" \
           "$(pin tesseract-ocr-tur "$TESSERACT_DATA_VERSION")" \
           "$(pin tesseract-ocr-eng "$TESSERACT_DATA_VERSION")" \
           "$(pin poppler-utils "$POPPLER_VERSION")" \
      && rm -rf /var/lib/apt/lists/* \
      && tesseract --list-langs 2>&1 | grep -qx tur \
      && tesseract --list-langs 2>&1 | grep -qx eng \
      && pdftoppm -v \
      && (dpkg-query -W tesseract-ocr tesseract-ocr-tur tesseract-ocr-eng poppler-utils > /etc/gitsis-ocr-versions.txt; cat /etc/gitsis-ocr-versions.txt); \
    fi
COPY --from=builder /app/backend/prisma /app/backend/prisma
RUN --mount=type=secret,id=build_ca,target=/run/secrets/build_ca,required=false \
    if [ -f /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi \
    && cd /app/backend && pnpm exec prisma generate
COPY --from=builder /app/backend/src /app/backend/src
COPY --from=builder /app/backend/healthcheck.js /app/backend/package.json /app/backend/
# OPS-01: uretim imajinda da `node scripts/db-migrate.mjs` (migrate deploy) calistirilabilsin.
COPY --from=builder /app/backend/scripts /app/backend/scripts
COPY --from=builder /app/backend/scripts/docker-entrypoint.sh /usr/local/bin/gitsis-entrypoint.sh
WORKDIR /app/backend

# Kod root'a ait ve salt-okunur kalir (calisan surec node kullanicisi, /app'e YAZAMAZ:
# ele gecirilen surec kodu degistiremez; compose'ta read_only + tmpfs /tmp ile uyumludur).
USER node
# node kullanıcısı bütün çalışma dosyalarını okuyabilmeli. Okuyamadığı dosya varsa imaj üretilmez.
RUN closed="$(find /app/backend/src /app/backend/prisma /app/backend/scripts /app/backend/healthcheck.js \
      /app/backend/package.json /usr/local/bin/gitsis-entrypoint.sh \
      \( ! -readable -o -type d ! -executable \) -print 2>&1)"; \
    test -z "$closed" || { echo "node kullanıcısı okuyamıyor:" >&2; echo "$closed" | head -20 >&2; exit 1; }

EXPOSE 4001
ENV NODE_ENV=production
ENTRYPOINT ["sh", "/usr/local/bin/gitsis-entrypoint.sh"]
HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=5 CMD node healthcheck.js

CMD ["node", "src/server.js"]
