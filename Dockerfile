# registry-server — built and started on the server itself:
#
#   docker build -t registry-server .
#   docker run -d --init -p 8080:8080 -v /srv/fly-packages:/data:ro registry-server
#
# Stage 1 builds the program with the published Fly; stage 2 is the program, its
# pages and the C library alone, on distroless Debian 13: no shell, no package
# manager.

# ── Build ────────────────────────────────────────────────────────────────────
FROM debian:13-slim AS build

ARG FLY_VERSION=0.23.0
ARG FLY_SHA256=e24739037a8e0f9679cc35a8f06a9994b6280cd3564b55171e0092cfe1963304

# Fly links with its own lld, against the C library of the system: libc6-dev holds
# its start files. Fly's own libraries need zlib, zstd and the C++ runtime.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl libc6-dev zlib1g libzstd1 libstdc++6 \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL -o /tmp/fly.tar.gz \
        "https://github.com/fly-lang/fly/releases/download/v${FLY_VERSION}/fly-${FLY_VERSION}-linux-x86_64.tar.gz" \
    && echo "${FLY_SHA256}  /tmp/fly.tar.gz" | sha256sum -c - \
    && mkdir -p /opt/fly \
    && tar -xzf /tmp/fly.tar.gz -C /opt/fly \
    && rm /tmp/fly.tar.gz
ENV PATH=/opt/fly/bin:$PATH

WORKDIR /src
COPY Manifest.fly ./
COPY src ./src
RUN fly build --profile release

# ── Run ──────────────────────────────────────────────────────────────────────
FROM gcr.io/distroless/base-debian13:nonroot

COPY --from=build /src/.fly/release/registry-server /app/registry-server
COPY web /app/web

WORKDIR /app
USER nonroot
EXPOSE 8080
VOLUME /data
ENTRYPOINT ["/app/registry-server"]
CMD ["--data", "/data", "--web", "/app/web", "--host", "0.0.0.0", "--port", "8080"]
