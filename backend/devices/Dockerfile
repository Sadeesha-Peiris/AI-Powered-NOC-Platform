FROM node:22-bookworm-slim

WORKDIR /app/backend/devices

COPY backend/devices/package*.json ./
RUN npm ci --omit=dev

COPY backend/ /app/backend/

ENV NODE_ENV=production

EXPOSE 3002 3003

CMD ["npm", "start"]
