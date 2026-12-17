FROM node:22-alpine AS build
WORKDIR /app
COPY tsconfig.base.json ./
COPY contracts/package*.json ./contracts/
COPY packages/social-core/package*.json ./packages/social-core/
COPY services/social-feed-service/package*.json ./services/social-feed-service/
RUN npm ci --prefix contracts && npm ci --prefix packages/social-core && npm ci --prefix services/social-feed-service --omit=dev
COPY contracts/index.ts contracts/tsconfig.json ./contracts/
COPY contracts/v1 ./contracts/v1
COPY contracts/tests ./contracts/tests
RUN node packages/social-core/node_modules/typescript/bin/tsc -p contracts/tsconfig.json --typeRoots packages/social-core/node_modules/@types \
    && npm --prefix packages/social-core prune --omit=dev
COPY packages/social-core/src ./packages/social-core/src
COPY services/social-feed-service/src ./services/social-feed-service/src
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/contracts/package.json /app/contracts/package.json
COPY --from=build /app/contracts/dist /app/contracts/dist
COPY --from=build /app/contracts/node_modules /app/contracts/node_modules
COPY --from=build /app/packages/social-core /app/packages/social-core
COPY --from=build /app/services/social-feed-service /app/services/social-feed-service
EXPOSE 5010
CMD ["node", "services/social-feed-service/src/index.js"]
