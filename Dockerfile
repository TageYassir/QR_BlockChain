FROM node:22-bookworm-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY backend/package*.json ./backend/
RUN npm ci --prefix backend

COPY . .

EXPOSE 5173 4000 8545
