FROM node:22-alpine AS build
WORKDIR /app
COPY tsconfig.base.json ./
COPY contracts/package*.json ./contracts/
COPY services/auth-service/package*.json ./services/auth-service/
RUN npm ci --prefix contracts && npm ci --prefix services/auth-service
COPY contracts/index.ts contracts/tsconfig.json ./contracts/
COPY contracts/v1 ./contracts/v1
COPY contracts/tests ./contracts/tests
COPY services/auth-service/tsconfig.json ./services/auth-service/
COPY services/auth-service/src ./services/auth-service/src
RUN node services/auth-service/node_modules/typescript/bin/tsc -p contracts/tsconfig.json --typeRoots services/auth-service/node_modules/@types \
    && npm --prefix services/auth-service run build \
    && npm --prefix services/auth-service prune --omit=dev

FROM node:22-alpine
WORKDIR /app/services/auth-service
ENV NODE_ENV=production
COPY --from=build /app/contracts/package.json /app/contracts/package.json
COPY --from=build /app/contracts/dist /app/contracts/dist
COPY --from=build /app/contracts/node_modules /app/contracts/node_modules
COPY --from=build /app/services/auth-service/package.json ./
COPY --from=build /app/services/auth-service/dist ./dist
COPY --from=build /app/services/auth-service/node_modules ./node_modules
EXPOSE 5001
CMD ["npm", "start"]
