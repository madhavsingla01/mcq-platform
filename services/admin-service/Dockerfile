FROM node:22-alpine AS build
WORKDIR /app
COPY tsconfig.base.json ./
COPY contracts/package*.json ./contracts/
COPY services/admin-service/package*.json ./services/admin-service/
RUN npm ci --prefix contracts && npm ci --prefix services/admin-service
COPY contracts/index.ts contracts/tsconfig.json ./contracts/
COPY contracts/v1 ./contracts/v1
COPY contracts/tests ./contracts/tests
COPY services/admin-service/tsconfig.json ./services/admin-service/
COPY services/admin-service/src ./services/admin-service/src
RUN node services/admin-service/node_modules/typescript/bin/tsc -p contracts/tsconfig.json --typeRoots services/admin-service/node_modules/@types \
    && npm --prefix services/admin-service run build \
    && npm --prefix services/admin-service prune --omit=dev

FROM node:22-alpine
WORKDIR /app/services/admin-service
ENV NODE_ENV=production
COPY --from=build /app/contracts/package.json /app/contracts/package.json
COPY --from=build /app/contracts/dist /app/contracts/dist
COPY --from=build /app/contracts/node_modules /app/contracts/node_modules
COPY --from=build /app/services/admin-service/package.json ./
COPY --from=build /app/services/admin-service/dist ./dist
COPY --from=build /app/services/admin-service/node_modules ./node_modules
EXPOSE 5008
CMD ["npm", "start"]
