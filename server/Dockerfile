# Multi-stage build for The Joint account + drip server.
# Non-root, read-only rootfs friendly (write only to /data volume).
FROM golang:1.25-bookworm AS build
WORKDIR /src
ENV GOTOOLCHAIN=local
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN mkdir /data && CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/accountserver ./cmd/accountserver

FROM gcr.io/distroless/static-debian12:nonroot
WORKDIR /
COPY --from=build /out/accountserver /accountserver
# Pre-create /data owned by nonroot so a fresh named volume is writable (distroless has no shell to chown).
COPY --from=build --chown=nonroot:nonroot /data /data
USER nonroot:nonroot
EXPOSE 8080
VOLUME ["/data"]
ENTRYPOINT ["/accountserver"]
