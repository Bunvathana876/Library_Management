FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_MEMBER_APP_URL
ENV VITE_MEMBER_APP_URL=$VITE_MEMBER_APP_URL
ARG MEMBER_BUILD_MODE=production
RUN npm run build -- --mode "$MEMBER_BUILD_MODE"

FROM nginx:alpine
ARG MEMBER_BUILD_MODE=production
COPY nginx.conf /etc/nginx/conf.d/default.conf
RUN if [ "$MEMBER_BUILD_MODE" = production ]; then sed -i '/add_header X-Robots-Tag /d' /etc/nginx/conf.d/default.conf; fi
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
