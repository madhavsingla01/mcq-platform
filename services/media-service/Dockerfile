FROM node:22-alpine AS build
WORKDIR /app

COPY tsconfig.base.json ./
COPY contracts/package*.json ./contracts/
COPY services/media-service/package*.json ./services/media-service/
RUN npm ci --prefix contracts && npm ci --prefix services/media-service
COPY contracts/index.ts contracts/tsconfig.json ./contracts/
COPY contracts/v1 ./contracts/v1
COPY contracts/tests ./contracts/tests
COPY services/media-service/tsconfig.json ./services/media-service/
COPY services/media-service/src ./services/media-service/src
RUN node services/media-service/node_modules/typescript/bin/tsc -p contracts/tsconfig.json --typeRoots services/media-service/node_modules/@types \
    && npm --prefix services/media-service run build \
    && npm --prefix services/media-service prune --omit=dev

FROM node:22-alpine
RUN apk add --no-cache ffmpeg
ENV MEDIA_FFMPEG_PATH=/usr/bin/ffmpeg MEDIA_FFPROBE_PATH=/usr/bin/ffprobe
WORKDIR /app/services/media-service
ENV NODE_ENV=production
COPY --from=build /app/contracts/package.json /app/contracts/package.json
COPY --from=build /app/contracts/dist /app/contracts/dist
COPY --from=build /app/contracts/node_modules /app/contracts/node_modules
COPY --from=build /app/services/media-service/package.json ./
COPY --from=build /app/services/media-service/dist ./dist
COPY --from=build /app/services/media-service/node_modules ./node_modules
EXPOSE 5007
CMD ["npm", "start"]
