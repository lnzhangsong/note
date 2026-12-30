# ---------- build stage ----------
FROM node:24-bookworm-slim AS build
RUN npm install -g pnpm@12.31.0
WORKDIR /src
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY server/package.json ./server/package.json
COPY web/package.json ./web/package.json
RUN pnpm install --frozen-lockfile
COPY server ./server
COPY web ./web
RUN pnpm build

# ---------- runtime stage ----------
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8788 \
    DATA_DIR=/data
WORKDIR /app
COPY server/package.json ./server/package.json
RUN cd server && npm install --omit=dev --no-audit --no-fund
COPY --from=build /src/server/dist ./server/dist
COPY --from=build /src/server/seed ./server/seed
COPY --from=build /src/server/templates ./server/templates
COPY --from=build /src/web/dist ./web/dist
RUN mkdir -p /data && chown -R node:node /data /app
USER node
EXPOSE 8788
VOLUME ["/data"]
CMD ["node", "server/dist/index.js"]
