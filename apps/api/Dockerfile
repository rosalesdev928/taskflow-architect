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
WORKDIR /repo
COPY --from=dependencies /repo/node_modules node_modules
COPY contracts contracts
COPY apps/api/package.json apps/api/
COPY --from=build /repo/apps/api/dist apps/api/dist
WORKDIR /repo/apps/api
USER node
EXPOSE 3001
CMD ["node", "--enable-source-maps", "dist/main.js"]
