# RER Control en un solo contenedor (A27): API NestJS que también entrega las pantallas, más el worker.
# CODIGO es la carpeta del código dentro del contexto: «.» aquí; en el repositorio de entregables apunta
# a «02. EJECUCIÓN/DESARROLLO/CODIGO_RER_SIRE».
ARG CODIGO="02. EJECUCIÓN/DESARROLLO/CODIGO_RER_SIRE"

FROM node:22-slim AS construccion
ARG CODIGO
WORKDIR /app
COPY ["${CODIGO}/package.json", "${CODIGO}/package-lock.json", "${CODIGO}/tsconfig.base.json", "./"]
COPY ["${CODIGO}/packages/compartido/package.json", "packages/compartido/"]
COPY ["${CODIGO}/apps/api/package.json", "apps/api/"]
COPY ["${CODIGO}/apps/web/package.json", "apps/web/"]
COPY ["${CODIGO}/apps/worker/package.json", "apps/worker/"]
RUN npm ci --no-audit --no-fund
COPY ["${CODIGO}/packages", "packages"]
COPY ["${CODIGO}/apps", "apps"]
RUN npm run build

FROM node:22-slim
ARG CODIGO
ENV NODE_ENV=production
WORKDIR /app
COPY --from=construccion /app/package.json /app/package-lock.json ./
COPY --from=construccion /app/packages/compartido/package.json packages/compartido/
COPY --from=construccion /app/apps/api/package.json apps/api/
COPY --from=construccion /app/apps/web/package.json apps/web/
COPY --from=construccion /app/apps/worker/package.json apps/worker/
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=construccion /app/packages/compartido/dist packages/compartido/dist
COPY --from=construccion /app/apps/api/dist apps/api/dist
COPY --from=construccion /app/apps/worker/dist apps/worker/dist
COPY --from=construccion /app/apps/web/dist apps/web/dist
COPY ["${CODIGO}/db", "db"]
ENV API_HOST=0.0.0.0 WEB_DIST=/app/apps/web/dist CONFIAR_PROXY=1 PORT=10000
EXPOSE 10000
USER node
CMD ["node", "db/scripts/nube.mjs"]
