FROM node:22-alpine AS build
WORKDIR /app

COPY tsconfig.base.json ./
COPY contracts/package*.json ./contracts/
COPY services/marketplace-service/package*.json ./services/marketplace-service/
RUN npm ci --prefix contracts && npm ci --prefix services/marketplace-service
COPY contracts/index.ts contracts/tsconfig.json ./contracts/
COPY contracts/v1 ./contracts/v1
COPY contracts/tests ./contracts/tests
COPY services/marketplace-service/tsconfig.json ./services/marketplace-service/
COPY services/marketplace-service/src ./services/marketplace-service/src
RUN node services/marketplace-service/node_modules/typescript/bin/tsc -p contracts/tsconfig.json --typeRoots services/marketplace-service/node_modules/@types \
    && npm --prefix services/marketplace-service run build \
    && npm --prefix services/marketplace-service prune --omit=dev

FROM node:22-alpine
WORKDIR /app/services/marketplace-service
ENV NODE_ENV=production
COPY --from=build /app/contracts/package.json /app/contracts/package.json
COPY --from=build /app/contracts/dist /app/contracts/dist
COPY --from=build /app/contracts/node_modules /app/contracts/node_modules
COPY --from=build /app/services/marketplace-service/package.json ./
COPY --from=build /app/services/marketplace-service/dist ./dist
COPY --from=build /app/services/marketplace-service/node_modules ./node_modules
EXPOSE 5013
CMD ["npm", "start"]
