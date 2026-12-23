# Single image: builds the React client, then runs the Express API that also serves it.
FROM node:24-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=8080
# Set DATABASE_URL (libsql://...) and DATABASE_AUTH_TOKEN at runtime for a persistent Turso DB.
# Without them the app falls back to a SQLite file inside the container (not persistent).
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY server ./server
EXPOSE 8080
CMD ["node", "server/index.js"]
