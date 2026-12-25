FROM node:26-alpine AS builder
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY angular.json tsconfig*.json ./
COPY src ./src
COPY public ./public
# The Google client ID is public, and Angular needs it at build time.
ARG GOOGLE_CLIENT_ID=""
RUN if [ -n "$GOOGLE_CLIENT_ID" ]; then \
      echo "$GOOGLE_CLIENT_ID" | grep -Eq '^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$' || { echo "Invalid GOOGLE_CLIENT_ID"; exit 1; }; \
      sed -i "s|googleClientId: ''|googleClientId: '$GOOGLE_CLIENT_ID'|" src/environments/environment.prod.ts; \
      grep -qF "$GOOGLE_CLIENT_ID" src/environments/environment.prod.ts; \
    fi
RUN npm run build

FROM nginx:1.27-alpine AS runner
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist/storva-frontend/browser /usr/share/nginx/html

EXPOSE 80 443
CMD ["nginx", "-g", "daemon off;"]
