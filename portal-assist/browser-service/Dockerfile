FROM node:22-bookworm-slim
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright NODE_ENV=production
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts && npx playwright install --with-deps chromium && chmod -R a+rX /ms-playwright
COPY auth.js sessions.js chromium.js server.js client.js ./
USER node
ENV PORT=8080 BIND_HOST=0.0.0.0
EXPOSE 8080
CMD ["node","server.js"]
