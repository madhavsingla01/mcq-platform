FROM node:22-alpine AS build
WORKDIR /app

COPY tsconfig.base.json ./
COPY contracts/package*.json ./contracts/
COPY services/analytics-service/package*.json ./services/analytics-service/
RUN npm ci --prefix contracts && npm ci --prefix services/analytics-service

COPY contracts/index.ts contracts/tsconfig.json ./contracts/
COPY contracts/v1 ./contracts/v1
COPY contracts/tests ./contracts/tests
COPY services/analytics-service/tsconfig.json ./services/analytics-service/
COPY services/analytics-service/src ./services/analytics-service/src
RUN node services/analytics-service/node_modules/typescript/bin/tsc -p contracts/tsconfig.json --typeRoots services/analytics-service/node_modules/@types \
    && npm --prefix services/analytics-service run build \
    && npm --prefix services/analytics-service prune --omit=dev

FROM node:22-alpine
WORKDIR /app/services/analytics-service
ENV NODE_ENV=production
COPY --from=build /app/contracts/package.json /app/contracts/package.json
COPY --from=build /app/contracts/dist /app/contracts/dist
COPY --from=build /app/contracts/node_modules /app/contracts/node_modules
COPY --from=build /app/services/analytics-service/package.json ./
COPY --from=build /app/services/analytics-service/dist ./dist
COPY --from=build /app/services/analytics-service/node_modules ./node_modules
USER node
EXPOSE 5015
CMD ["node", "dist/server.js"]
