# Build from the repository root: docker build -f services/keeper/Dockerfile .
FROM node:22-bookworm-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/sdk/package.json packages/sdk/
COPY services/keeper/package.json services/keeper/
RUN npx -y npm@11 ci --ignore-scripts -w @tellslip/keeper -w @tellslip/sdk --include-workspace-root=false \
 && node node_modules/esbuild/install.js
COPY packages/sdk packages/sdk
COPY services/keeper services/keeper
RUN npm run build -w @tellslip/keeper

# One bundled file and Node; no package manager, no sources.
FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
# keeper.mjs runs by default; shadow.mjs (the shadow log) and cli.mjs (practice tools) ride along.
COPY --from=build /src/services/keeper/dist/*.mjs ./
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "keeper.mjs"]
