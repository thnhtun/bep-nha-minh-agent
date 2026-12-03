# Agent "Bếp Nhà Mình" chạy như HTTP service (POST /chat).
# Build:  docker build -t bep-nha-minh .
# Chạy:   docker run --rm -p 8787:8787 --env-file .env bep-nha-minh
#         (.env cần ANTHROPIC_API_KEY; không bao giờ COPY .env vào image)
FROM node:22-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src
COPY data ./data
COPY agents ./agents
COPY server ./server

# Chạy bằng user thường. Agent SDK ghi session vào ~/.claude nên user cần HOME ghi được.
RUN mkdir -p /app/logs && chown -R node:node /app/logs
USER node

ENV NODE_ENV=production PORT=8787 AGENT=agents/v9.ts MAX_TURNS=20 MAX_COST_USD=0.05
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://localhost:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "server/http-server.ts"]
