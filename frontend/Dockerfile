FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_BACKEND_SAME_ORIGIN=1
ARG VITE_PUBLIC_BACKEND_URL=
ARG VITE_PUBLIC_FRONTEND_URL=
ARG VITE_PUBLIC_AI_URL=
ENV VITE_BACKEND_SAME_ORIGIN=$VITE_BACKEND_SAME_ORIGIN
ENV VITE_PUBLIC_BACKEND_URL=$VITE_PUBLIC_BACKEND_URL
ENV VITE_PUBLIC_FRONTEND_URL=$VITE_PUBLIC_FRONTEND_URL
ENV VITE_PUBLIC_AI_URL=$VITE_PUBLIC_AI_URL
ENV VITE_BACKEND_PORT=8080
ENV VITE_AI_PORT=8001
RUN npm run build

FROM nginx:1.27-alpine
RUN apk add --no-cache gettext curl
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
COPY docker-entrypoint.sh /docker-entrypoint.sh
RUN chmod +x /docker-entrypoint.sh
COPY --from=build /src/dist /usr/share/nginx/html
ENV JAVA_UPSTREAM=coordinator:8080
ENV PORT=80
EXPOSE 80
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD curl -fsS "http://127.0.0.1:${PORT:-80}/" >/dev/null || exit 1
ENTRYPOINT ["/docker-entrypoint.sh"]
