# syntax=docker/dockerfile:1

FROM node:24-alpine AS backend-build
WORKDIR /app/backend
COPY backend/package.json ./package.json
RUN npm install
COPY backend/tsconfig.json ./tsconfig.json
COPY backend/src ./src
RUN npm run build

FROM node:24-alpine AS backend-prod
WORKDIR /app/backend
COPY backend/package.json ./package.json
RUN npm install --omit=dev

FROM node:24-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package.json ./package.json
RUN npm install
COPY frontend/tsconfig.json frontend/vite.config.ts frontend/index.html ./
COPY frontend/src ./src
ARG VITE_INITIAL_NODE_INDEX=0
ARG VITE_NODE1_URL=
ARG VITE_NODE2_URL=
ARG VITE_NODE1_FRONTEND_URL=
ARG VITE_NODE2_FRONTEND_URL=
ARG VITE_REQUEST_TIMEOUT_MS=
ARG VITE_HEALTH_CHECK_INTERVAL_MS=
ARG VITE_HEALTH_CHECK_TIMEOUT_MS=
ARG VITE_FAILOVER_FAILURE_THRESHOLD=
ARG VITE_WS_RECONNECT_BASE_MS=
ARG VITE_WS_RECONNECT_MAX_MS=
ENV VITE_INITIAL_NODE_INDEX=$VITE_INITIAL_NODE_INDEX \
    VITE_NODE1_URL=$VITE_NODE1_URL \
    VITE_NODE2_URL=$VITE_NODE2_URL \
    VITE_NODE1_FRONTEND_URL=$VITE_NODE1_FRONTEND_URL \
    VITE_NODE2_FRONTEND_URL=$VITE_NODE2_FRONTEND_URL \
    VITE_REQUEST_TIMEOUT_MS=$VITE_REQUEST_TIMEOUT_MS \
    VITE_HEALTH_CHECK_INTERVAL_MS=$VITE_HEALTH_CHECK_INTERVAL_MS \
    VITE_HEALTH_CHECK_TIMEOUT_MS=$VITE_HEALTH_CHECK_TIMEOUT_MS \
    VITE_FAILOVER_FAILURE_THRESHOLD=$VITE_FAILOVER_FAILURE_THRESHOLD \
    VITE_WS_RECONNECT_BASE_MS=$VITE_WS_RECONNECT_BASE_MS \
    VITE_WS_RECONNECT_MAX_MS=$VITE_WS_RECONNECT_MAX_MS
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY --from=backend-prod /app/backend/node_modules ./backend/node_modules
COPY --from=backend-build /app/backend/dist ./backend/dist
COPY --from=backend-build /app/backend/package.json ./backend/package.json
COPY --from=frontend-build /app/frontend/dist ./frontend/dist
COPY frontend/server.mjs ./frontend/server.mjs
COPY deploy ./deploy

RUN mkdir -p /data
EXPOSE 4001 4002 8080
CMD ["node", "deploy/node-entrypoint.mjs"]
