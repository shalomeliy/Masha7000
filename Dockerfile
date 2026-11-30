# The whole app (site + server) for Cloud Run in Tel Aviv, stage 3 (docs/plans/israel-stage3-PLAN.md).
# Built by Cloud Build from .github/workflows/deploy-cloudrun.yml. Vercel keeps building on its own.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
# Public values baked into the site (the browser sees them anyway); no secret is ever a build arg.
ARG VITE_GOOGLE_CLIENT_ID
ARG VITE_SENTRY_DSN
ARG GIT_SHA
RUN npm run build && npm run build:server

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY --from=build /app/build/server ./build/server
COPY vercel.json ./
USER node
EXPOSE 8080
CMD ["node", "build/server/server/main.js"]
