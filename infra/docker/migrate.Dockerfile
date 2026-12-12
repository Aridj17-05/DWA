# Image for the one-shot "migrate" service in docker-compose.yml: applies the
# SQL migrations and seeds an empty database, using the root package
# (database/ scripts). Built from the repository root; see /.dockerignore.
FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --no-audit --no-fund

COPY database ./database
COPY infra/docker/migrate-and-seed.sh ./infra/docker/migrate-and-seed.sh

CMD ["sh", "infra/docker/migrate-and-seed.sh"]
