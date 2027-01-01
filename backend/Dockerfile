# syntax=docker/dockerfile:1
FROM golang:1.27-alpine AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN --mount=type=cache,id=inboxes-gomod,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,id=inboxes-gomod,target=/go/pkg/mod \
    --mount=type=cache,id=inboxes-gobuild,target=/root/.cache/go-build \
    CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /inboxes ./cmd/api

FROM alpine:3.24
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
RUN apk add --no-cache ca-certificates curl
COPY --from=builder /inboxes /inboxes
USER appuser
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --start-interval=1s --retries=3 CMD curl -sf http://localhost:8080/api/health || exit 1
CMD ["/inboxes"]
