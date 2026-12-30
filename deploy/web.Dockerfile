FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps --no-audit --no-fund
COPY index.html vite.config.ts tsconfig*.json ./
COPY public/ public/
COPY shared/ shared/
COPY src/ src/
ARG VITE_RADAR_TRIAL=false
ARG VITE_RADAR_GOOGLE_WHATSAPP_AI=on
ARG VITE_DD_SITE=datadoghq.com
ARG VITE_DD_RUM_APPLICATION_ID
ARG VITE_DD_RUM_CLIENT_TOKEN
COPY deploy/nginx.conf deploy/rum.mjs ./
RUN node rum.mjs && npm run build

FROM nginx:stable-alpine
COPY --from=build /app/nginx.conf /etc/nginx/nginx.conf
COPY --from=build /app/dist/ /srv/radar/
COPY deploy/trial.rules /etc/nginx/trial.rules
ARG VITE_RADAR_TRIAL=false
RUN if [ "$VITE_RADAR_TRIAL" = true ]; then cp /etc/nginx/trial.rules /etc/nginx/access.rules; else touch /etc/nginx/access.rules; fi
ARG VITE_RADAR_GOOGLE_WHATSAPP_AI=on
COPY deploy/external-tools-off.rules /etc/nginx/external-tools-off.rules
RUN if [ "$VITE_RADAR_GOOGLE_WHATSAPP_AI" = off ]; then cat /etc/nginx/external-tools-off.rules >> /etc/nginx/access.rules; fi
USER nginx
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q -T 4 -O /dev/null http://127.0.0.1:8080/api/ready || exit 1
ENTRYPOINT ["nginx", "-g", "daemon off;"]
