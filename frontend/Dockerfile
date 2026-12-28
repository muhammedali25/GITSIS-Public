# BuildKit gerekir (Docker 20.10: DOCKER_BUILDKIT=1). build_ca opsiyonel public CA PEM'dir.
# Linux kabulunde resmî registry digest'leri dogrulandi.
ARG NODE_IMAGE=node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.28-alpine@sha256:7377697a821c131a924a7105fafbe7414db4e9fcc77a6f08f776f33f141ec3f8

FROM ${NODE_IMAGE} AS base
WORKDIR /app
RUN corepack enable pnpm
# Eski build arg uyumlulugu: TLS dogrulamasi her zaman acik kalir.
ARG BUILD_INSECURE_TLS=0
RUN test "$BUILD_INSECURE_TLS" = "0" || { echo 'BUILD_INSECURE_TLS must be 0; use the build_ca secret.' >&2; exit 1; }
RUN --mount=type=secret,id=build_ca,target=/run/secrets/build_ca,required=false \
    if [ -f /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi \
    && corepack prepare pnpm@9.15.9 --activate

# Build context MUST be the repo root so the pnpm workspace can resolve.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* .npmrc ./
COPY frontend/package.json ./frontend/

# Install only this workspace package and its deps.
RUN --mount=type=secret,id=build_ca,target=/run/secrets/build_ca,required=false \
    if [ -f /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi \
    && pnpm install --frozen-lockfile --filter gitsis-frontend...

FROM base AS builder
# AI koprusu tarayicidan CAGRILMAZ (backend vekili); derleme zamani AI adresi/sirri YOKTUR.
COPY . .
ARG VITE_IDLE_MINUTES=60
ARG SOURCE_MANIFEST_SHA256=
RUN if [ -n "$SOURCE_MANIFEST_SHA256" ]; then \
      node scripts/verify-build-source.mjs --expected "$SOURCE_MANIFEST_SHA256"; \
    else node scripts/verify-build-source.mjs; fi
RUN node scripts/check-linux-paths.mjs --git off
RUN --mount=type=secret,id=build_ca,target=/run/secrets/build_ca,required=false \
    if [ -f /run/secrets/build_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build_ca; fi \
    && pnpm --filter gitsis-frontend run build
# Dosya izinleri kaynak klasörünün umask değerine bağlı kalmaz.
RUN chmod -R a+rX,go-w frontend/dist frontend/nginx

FROM ${NGINX_IMAGE} AS final
COPY --from=builder /app/frontend/dist /usr/share/nginx/html
COPY --from=builder /app/frontend/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/frontend/nginx/security-headers.conf /app/frontend/nginx/proxy-api.conf /etc/nginx/snippets/
COPY --from=builder /app/frontend/nginx/realip.conf.example /etc/nginx/realip/realip.conf.example
# nginx kullanıcısı bu dosyaları okuyabilmeli. Alpine find "-readable" bilmez, izin bitine bakılır.
RUN closed="$(find /usr/share/nginx/html /etc/nginx/conf.d /etc/nginx/snippets /etc/nginx/realip \
      \( -type f ! -perm -004 -o -type d ! -perm -005 \) -print 2>&1)"; \
    test -z "$closed" || { echo "nginx kullanıcısı okuyamıyor:" >&2; echo "$closed" | head -20 >&2; exit 1; }
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD wget -qO- http://127.0.0.1:8080/nginx-health || exit 1
