# The Joint web app: static build served by nginx with security headers.
# Build args become the app's public config (they end up in the public bundle, so never put a secret here).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG VITE_RPC_URL=https://rpc.onyx.testnets.gno.land:443
# Comma-separated RPCs to try when the one above fails; empty uses the defaults in src/chain/rpc-defaults.ts.
ARG VITE_RPC_FALLBACK_URLS=
ARG VITE_CHAIN_ID=onyx-1
ARG VITE_ACCOUNT_URL
ARG VITE_TOWN_PKG
ARG VITE_VILLAGERS_PKG
ENV VITE_USE_MOCK_ACCOUNT=0 VITE_RPC_URL=$VITE_RPC_URL VITE_RPC_FALLBACK_URLS=$VITE_RPC_FALLBACK_URLS VITE_CHAIN_ID=$VITE_CHAIN_ID \
    VITE_ACCOUNT_URL=$VITE_ACCOUNT_URL VITE_TOWN_PKG=$VITE_TOWN_PKG VITE_VILLAGERS_PKG=$VITE_VILLAGERS_PKG
RUN test -n "$VITE_ACCOUNT_URL" && test -n "$VITE_TOWN_PKG" && npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
