# Build the SPA, then serve it with nginx (which also proxies /api to the backend).
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Served from the site root by nginx.
ENV VITE_BASE=/ VITE_OUT_DIR=/src/dist
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 80
