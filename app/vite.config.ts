import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { createOceanApiMiddleware } from "./server/oceanApi";

function oceanApiPlugin(): Plugin {
  const middleware = createOceanApiMiddleware();
  return {
    name: "patchzero-ocean-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        void middleware(req, res, next);
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        void middleware(req, res, next);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), oceanApiPlugin()],
  server: {
    port: 5180,
    host: true,
    allowedHosts: true,
  },
});
