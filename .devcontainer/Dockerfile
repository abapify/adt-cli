FROM cloudfoundry/cli:latest@sha256:ba479824f0fa59ab589e9bb0db451614de1266e5c2b9044b0e3ed2ec40241915 AS cloudfoundry-cli
FROM docker/mcp-gateway:latest@sha256:f5a679a05fc39022a046167bef92aeeb01bcd59485ad27843ae5227db7950688 AS docker-mcp-gateway
FROM ghcr.io/astral-sh/uv:latest@sha256:63f073253f2826c7776cfd6072c08003422c4ada0ed87c7edc734ad2358f2c7f AS uv-tools
FROM oven/bun:latest@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS bun-tools
FROM mcr.microsoft.com/devcontainers/typescript-node:4-24-bookworm

COPY --from=cloudfoundry-cli /usr/local/bin/cf /usr/local/bin/cf
# Copy the binary from the previous stage
COPY --from=docker-mcp-gateway /docker-mcp /usr/libexec/docker/cli-plugins/docker-mcp

# Install necessary libraries for Chromium. Versions intentionally follow the
# current Debian security repository at image build time; exact pins become
# uninstallable when Debian rotates package versions.
# hadolint ignore=DL3008
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    fonts-liberation \
    libasound2 \
    libatk-bridge2.0-0 \
    libatk1.0-0 \
    libc6 \
    libcairo2 \
    libcups2 \
    libdbus-1-3 \
    libexpat1 \
    libfontconfig1 \
    libgbm1 \
    libgcc-s1 \
    libglib2.0-0 \
    libgtk-3-0 \
    libnspr4 \
    libnss3 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libstdc++6 \
    libx11-6 \
    libx11-xcb1 \
    libxcb1 \
    libxcomposite1 \
    libxcursor1 \
    libxdamage1 \
    libxext6 \
    libxfixes3 \
    libxi6 \
    libxrandr2 \
    libxrender1 \
    libxss1 \
    libxtst6 \
    lsb-release \
    wget \
    xdg-utils \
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

