# syntax=docker/dockerfile:1

ARG NODE_IMAGE_TAG=22-alpine
ARG NGINX_IMAGE_TAG=1.27-alpine

# Stage ui build
FROM node:${NODE_IMAGE_TAG} AS ui-build
WORKDIR /app
COPY aristochat-ui/package.json aristochat-ui/pnpm-lock.yaml aristochat-ui/pnpm-workspace.yaml ./
RUN npm i -g pnpm
RUN pnpm install --frozen-lockfile
COPY aristochat-ui/ ./
COPY manifest.json ./manifest.json
RUN pnpm run build:docker

# Stage ui run
FROM nginx:${NGINX_IMAGE_TAG} AS ui
# jq reads ARISTOCHAT_AUTHS (docker-entrypoint.sh)
RUN apk add --no-cache jq
COPY --from=ui-build /app/build /usr/share/nginx/html
COPY --from=ui-build /app/manifest.json /usr/share/nginx/html/manifest.json
COPY .docker/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY .docker/nginx/docker-entrypoint.sh /docker-entrypoint.sh

ENTRYPOINT ["/docker-entrypoint.sh"]

CMD [ "nginx", "-g","daemon off;" ]
