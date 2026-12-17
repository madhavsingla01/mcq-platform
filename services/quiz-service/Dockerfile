FROM node:22-alpine AS build
WORKDIR /app
COPY tsconfig.base.json ./
COPY contracts/package*.json ./contracts/
COPY services/quiz-service/package*.json ./services/quiz-service/
RUN npm ci --prefix contracts && npm ci --prefix services/quiz-service
COPY contracts/index.ts contracts/tsconfig.json ./contracts/
COPY contracts/v1 ./contracts/v1
COPY contracts/tests ./contracts/tests
COPY services/quiz-service/tsconfig.json ./services/quiz-service/
COPY services/quiz-service/src ./services/quiz-service/src
RUN node services/quiz-service/node_modules/typescript/bin/tsc -p contracts/tsconfig.json --typeRoots services/quiz-service/node_modules/@types \
    && npm --prefix services/quiz-service run build \
    && npm --prefix services/quiz-service prune --omit=dev

FROM node:22-alpine
WORKDIR /app/services/quiz-service
ENV NODE_ENV=production
COPY --from=build /app/contracts/package.json /app/contracts/package.json
COPY --from=build /app/contracts/dist /app/contracts/dist
COPY --from=build /app/contracts/node_modules /app/contracts/node_modules
COPY --from=build /app/services/quiz-service/package.json ./
COPY --from=build /app/services/quiz-service/dist ./dist
COPY --from=build /app/services/quiz-service/node_modules ./node_modules
EXPOSE 5002
CMD ["npm", "start"]
