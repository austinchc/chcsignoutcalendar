FROM node:24-alpine
WORKDIR /app
COPY package.json server.js employees.json ./
COPY public ./public
RUN mkdir -p /data
ENV PORT=3000 DATA_DIR=/data NODE_ENV=production
EXPOSE 3000
VOLUME ["/data"]
CMD ["node", "server.js"]
