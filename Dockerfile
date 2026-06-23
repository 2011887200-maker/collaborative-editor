FROM node:20-alpine
WORKDIR /app

RUN mkdir -p data && chown node:node data

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server.js database.js ./
COPY public/ ./public/

USER node
EXPOSE 3000
CMD ["node", "server.js"]
