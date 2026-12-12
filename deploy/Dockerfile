# Agent Office - production image. No build step, no dependencies.
FROM node:20-alpine

WORKDIR /app
COPY package.json ./
COPY server.js ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts

# Run as a normal user, keep data in a volume the host controls.
RUN addgroup -S office && adduser -S -G office office \
    && mkdir -p /app/data && chown -R office:office /app
USER office

ENV NODE_ENV=production \
    OFFICE_HOST=0.0.0.0 \
    PORT=4173 \
    OFFICE_DATA_DIR=/app/data

VOLUME ["/app/data"]
EXPOSE 4173

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:4173/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
