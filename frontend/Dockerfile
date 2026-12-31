# syntax=docker/dockerfile:1
FROM node:24-alpine AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN --mount=type=cache,id=inboxes-npm,target=/root/.npm npm ci
COPY . .
RUN --mount=type=cache,id=inboxes-next,target=/app/.next/cache npm run build

FROM node:24-alpine
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
RUN apk add --no-cache curl
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0
COPY --chown=appuser:appgroup --from=builder /app/.next/standalone ./
COPY --chown=appuser:appgroup --from=builder /app/.next/static ./.next/static
COPY --chown=appuser:appgroup --from=builder /app/public ./public
USER appuser
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --start-interval=1s --retries=3 CMD curl -sf http://localhost:3000/robots.txt || exit 1
CMD ["node", "server.js"]
