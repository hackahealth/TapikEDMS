FROM node:20-alpine
WORKDIR /app
COPY app ./app
COPY portal ./portal
COPY server ./server
ENV TZ=Asia/Tehran PORT=8765 HOST=0.0.0.0 TAPIK_DATA=/data
RUN apk add --no-cache tzdata poppler-utils && mkdir -p /data /app/Archive
EXPOSE 8765
CMD ["node", "server/server.js"]
