# One container serves the built app and its data API (live swaps need the API).
FROM oven/bun:1
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build
ENV NODE_ENV=production
ENV PORT=7860
EXPOSE 7860
CMD ["bun", "run", "start"]
