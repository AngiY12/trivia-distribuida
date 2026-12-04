FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm install
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
ARG VITE_NODE1_URL=http://localhost:4001
ARG VITE_NODE2_URL=http://localhost:4002
ENV VITE_NODE1_URL=$VITE_NODE1_URL
ENV VITE_NODE2_URL=$VITE_NODE2_URL
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
COPY --from=build /app/dist ./dist
COPY server.mjs ./server.mjs
EXPOSE 8080
CMD ["node", "server.mjs"]
