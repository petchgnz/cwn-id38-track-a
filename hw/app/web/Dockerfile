FROM node:20-alpine AS builder
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
ARG GIT_COMMIT=dev
ENV GIT_COMMIT=${GIT_COMMIT}
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app

RUN apk add --no-cache tzdata

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3430 \
    HOSTNAME=0.0.0.0 \
    TZ=Asia/Bangkok \
    UPLOADS_DIR=/data/uploads

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY --from=builder /app/db ./db

RUN mkdir -p /data/uploads

EXPOSE 3430
CMD ["node", "server.js"]
