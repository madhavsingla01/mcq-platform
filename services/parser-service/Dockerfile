FROM node:22-alpine AS build
WORKDIR /app

COPY tsconfig.base.json ./
COPY contracts/package*.json ./contracts/
COPY services/parser-service/package*.json ./services/parser-service/
RUN npm ci --prefix contracts && npm ci --prefix services/parser-service
COPY contracts/index.ts contracts/tsconfig.json ./contracts/
COPY contracts/v1 ./contracts/v1
COPY contracts/tests ./contracts/tests
COPY services/parser-service/src ./services/parser-service/src
RUN node services/parser-service/node_modules/typescript/bin/tsc -p contracts/tsconfig.json --typeRoots services/parser-service/node_modules/@types \
    && npm --prefix services/parser-service prune --omit=dev

FROM node:22-alpine
RUN apk add --no-cache clamav
WORKDIR /app/services/parser-service
ENV NODE_ENV=production
COPY --from=build /app/contracts/package.json /app/contracts/package.json
COPY --from=build /app/contracts/dist /app/contracts/dist
COPY --from=build /app/contracts/node_modules /app/contracts/node_modules
COPY --from=build /app/services/parser-service/package.json ./
COPY --from=build /app/services/parser-service/src ./src
COPY --from=build /app/services/parser-service/node_modules ./node_modules
EXPOSE 5003
CMD ["sh", "-c", "freshclam --quiet && npm start"]
