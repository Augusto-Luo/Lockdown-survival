import { createReadStream, existsSync, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { defineConfig } from "vite";

// LOCKDOWN_RUNTIME_DIR=<folder> npm run dev: the game with a map exported elsewhere (a region export of
// scripts/map-chain.mjs), without touching public/campus. Dev server only; builds never see it.
const staged = process.env.LOCKDOWN_RUNTIME_DIR && resolve(process.env.LOCKDOWN_RUNTIME_DIR);
const stagedMap = {
  name: "lockdown-staged-map",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use("/campus/", (request, response, next) => {
      const file = resolve(staged, `.${decodeURIComponent(request.url.split("?")[0])}`);
      if (!file.startsWith(staged + sep) || !existsSync(file)) return next();
      response.setHeader("Content-Type", file.endsWith(".json") ? "application/json" : "application/octet-stream");
      response.setHeader("Content-Length", statSync(file).size);
      response.setHeader("Cache-Control", "no-store");
      createReadStream(file).pipe(response);
    });
  },
};

export default defineConfig({
  base: "./",
  plugins: staged ? [stagedMap] : [],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
  },
  build: {
    sourcemap: true,
  },
});
