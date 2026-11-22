ARG PREVIOUS_FRONTEND_IMAGE=nginx:1.27-alpine
FROM ${PREVIOUS_FRONTEND_IMAGE} AS previous
# Keep the previous release's files so already-open tabs can still load their chunks, but drop files from
# releases older than 30 days so the image does not grow with every deployment.
RUN mkdir -p /usr/share/nginx/html/assets && find /usr/share/nginx/html/assets -type f -mtime +30 -delete
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
FROM nginx:1.27-alpine
COPY --from=previous /usr/share/nginx/html/assets /usr/share/nginx/html/assets
COPY --from=build /src/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
