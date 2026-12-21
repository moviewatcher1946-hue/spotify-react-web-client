# build environment
FROM node:22-alpine AS builder
WORKDIR /usr/src/app
COPY package.json yarn.lock ./
RUN yarn install --frozen-lockfile
COPY . .
# Render serves the app from the site root, not from /player/.
ENV BASE_PATH=/
# Synx address the player talks to, e.g. https://synx.ddns.net (no trailing slash).
# Render passes this to the Docker build only when declared as ARG here.
ARG VITE_SYNX_URL
RUN yarn run build

# production environment
FROM nginx:1.30-alpine
RUN apk upgrade --no-cache
# The nginx image turns this template into the server config at start, using Render's PORT.
COPY ./docker/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=builder /usr/src/app/build /usr/share/nginx/html
RUN chmod +r /usr/share/nginx/html/*
ENV PORT=80
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
