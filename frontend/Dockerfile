ARG PREVIOUS_FRONTEND_IMAGE=nginx:1.27-alpine
FROM ${PREVIOUS_FRONTEND_IMAGE} AS previous
RUN mkdir -p /usr/share/nginx/html/assets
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
