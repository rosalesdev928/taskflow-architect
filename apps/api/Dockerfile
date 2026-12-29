# One image, three commands: dist/main.js (API), dist/relay.js and dist/migrate.js.
FROM node:26-alpine AS manifests
WORKDIR /repo
COPY package.json package-lock.json ./
COPY contracts/package.json contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM manifests AS build
RUN npm ci --no-audit --no-fund
COPY tsconfig.base.json ./
COPY contracts contracts
COPY apps/api apps/api
RUN npm run build -w @taskflow/api

FROM manifests AS dependencies
RUN npm ci --omit=dev --no-audit --no-fund -w @taskflow/api

FROM node:26-alpine
ENV NODE_ENV=production
# Security updates newer than the base image, and no package manager at run time.
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx
# Certificates of Amazon RDS, used only when PGSSLMODE asks for verification.
ADD --chmod=644 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/rds.pem
WORKDIR /repo
COPY --from=dependencies /repo/node_modules node_modules
COPY contracts contracts
COPY apps/api/package.json apps/api/
COPY --from=build /repo/apps/api/dist apps/api/dist
WORKDIR /repo/apps/api
USER node
EXPOSE 3001
CMD ["node", "--enable-source-maps", "--import", "./dist/telemetry.js", "dist/main.js"]
