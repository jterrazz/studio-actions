FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS bun
FROM node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY . .
RUN if [ -f bun.lock ]; then bun install --frozen-lockfile; else npm ci; fi
RUN --mount=from=studio-tools,target=/studio-tools cp -R /studio-tools ./studio-bun
ARG BUN_ENTRY
ARG BUN_TRIM=true
ARG BUN_BYTECODE=false
ARG BUN_CONTENT
RUN node studio-bun/compile.mjs

FROM gcr.io/distroless/base-debian13:nonroot@sha256:90ec1ffea069bc956aefca8e868eaf22db7126950e25fc63913c07a5c518ec75
WORKDIR /app
COPY --from=build /out/ ./
USER 65532:65532
ARG BUN_HEALTH=/healthz
ENV HEALTH_PATH=$BUN_HEALTH NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD ["/app/server", "--healthcheck"]
ENTRYPOINT ["/app/server"]
