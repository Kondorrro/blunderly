import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://localhost:8000",
        changeOrigin: true,
        // The proxy keeps the backend request open after the browser aborts it,
        // so close it explicitly to let the backend cancel the analysis.
        configure: (proxy) => {
          proxy.on("proxyReq", (proxyReq, _req, res) => {
            res.on("close", () => {
              if (!res.writableFinished) {
                proxyReq.destroy();
              }
            });
          });
        },
      },
    },
  },
});
