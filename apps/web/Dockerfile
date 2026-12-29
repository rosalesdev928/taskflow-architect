FROM node:26-alpine AS build
WORKDIR /repo
COPY package.json package-lock.json tsconfig.base.json ./
COPY contracts/package.json contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY apps/web apps/web
RUN npm run build -w @taskflow/web

FROM nginxinc/nginx-unprivileged:1.31.7-alpine-slim
USER root
RUN apk upgrade --no-cache
USER nginx
COPY infra/nginx/ /etc/nginx/conf.d/
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
