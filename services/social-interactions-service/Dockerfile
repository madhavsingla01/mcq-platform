FROM node:22-alpine AS build
WORKDIR /app
COPY tsconfig.base.json ./
COPY contracts/package*.json ./contracts/
COPY packages/social-core/package*.json ./packages/social-core/
COPY services/social-interactions-service/package*.json ./services/social-interactions-service/
RUN npm ci --prefix contracts && npm ci --prefix packages/social-core && npm ci --prefix services/social-interactions-service --omit=dev
COPY contracts/index.ts contracts/tsconfig.json ./contracts/
COPY contracts/v1 ./contracts/v1
COPY contracts/tests ./contracts/tests
RUN node packages/social-core/node_modules/typescript/bin/tsc -p contracts/tsconfig.json --typeRoots packages/social-core/node_modules/@types \
    && npm --prefix packages/social-core prune --omit=dev
COPY packages/social-core/src ./packages/social-core/src
COPY services/social-interactions-service/src ./services/social-interactions-service/src
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/contracts/package.json /app/contracts/package.json
COPY --from=build /app/contracts/dist /app/contracts/dist
COPY --from=build /app/contracts/node_modules /app/contracts/node_modules
COPY --from=build /app/packages/social-core /app/packages/social-core
COPY --from=build /app/services/social-interactions-service /app/services/social-interactions-service
EXPOSE 5011
CMD ["node", "services/social-interactions-service/src/index.js"]
