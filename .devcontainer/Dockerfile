FROM cloudfoundry/cli:latest@sha256:ba479824f0fa59ab589e9bb0db451614de1266e5c2b9044b0e3ed2ec40241915 AS cloudfoundry-cli
FROM docker/mcp-gateway:latest@sha256:f5a679a05fc39022a046167bef92aeeb01bcd59485ad27843ae5227db7950688 AS docker-mcp-gateway
FROM ghcr.io/astral-sh/uv:latest@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f AS uv-tools
FROM oven/bun:latest@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS bun-tools
FROM mcr.microsoft.com/devcontainers/typescript-node:4-24-bookworm

COPY --from=cloudfoundry-cli /usr/local/bin/cf /usr/local/bin/cf
# Copy the binary from the previous stage
COPY --from=docker-mcp-gateway /docker-mcp /usr/libexec/docker/cli-plugins/docker-mcp

# Install necessary libraries for Chromium. Debian package versions are pinned
# to the bookworm candidates observed in the base image; refresh them with the
# base image when Debian publishes security updates.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates=20250419~deb12u2 \
    fonts-liberation=1:1.07.4-11 \
    libasound2=1.2.8-1+b1 \
    libatk-bridge2.0-0=2.46.0-5 \
    libatk1.0-0=2.46.0-5 \
    libc6=2.36-9+deb12u15 \
    libcairo2=1.16.0-7 \
    libcups2=2.4.2-3+deb12u11 \
    libdbus-1-3=1.14.10-1~deb12u2 \
    libexpat1=2.5.0-1+deb12u6 \
    libfontconfig1=2.14.1-4 \
    libgbm1=22.3.6-1+deb12u2 \
    libgcc-s1=12.2.0-14+deb12u1 \
    libglib2.0-0=2.74.6-2+deb12u9 \
    libgtk-3-0=3.24.38-2~deb12u3 \
    libnspr4=2:4.35-1 \
    libnss3=2:3.87.1-1+deb12u4 \
    libpango-1.0-0=1.50.12+ds-1 \
    libpangocairo-1.0-0=1.50.12+ds-1 \
    libstdc++6=12.2.0-14+deb12u1 \
    libx11-6=2:1.8.4-2+deb12u2 \
    libx11-xcb1=2:1.8.4-2+deb12u2 \
    libxcb1=1.15-1 \
    libxcomposite1=1:0.4.5-1 \
    libxcursor1=1:1.2.1-1 \
    libxdamage1=1:1.1.6-1 \
    libxext6=2:1.3.4-1+b1 \
    libxfixes3=1:6.0.0-2 \
    libxi6=2:1.8-1+b1 \
    libxrandr2=2:1.5.2-2+b1 \
    libxrender1=1:0.9.10-1.1 \
    libxss1=1:1.2.3-1 \
    libxtst6=2:1.2.3-1.1 \
    lsb-release=12.0-1 \
    wget=1.21.3-1+deb12u1 \
    xdg-utils=1.1.3-4.1 \
    && rm -rf /var/lib/apt/lists/*

# # Get latest npm
# RUN npm install -g npm@latest

# Install uv and bun from digest-pinned upstream images rather than executing
# unverified installer scripts.
COPY --from=uv-tools /uv /usr/local/bin/uv
COPY --from=uv-tools /uvx /usr/local/bin/uvx
COPY --from=bun-tools /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx

USER 1000

