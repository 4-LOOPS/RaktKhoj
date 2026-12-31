import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    // API_PORT: for a second local backend, when 3001 is already in use.
    proxy: { "/api": { target: `http://127.0.0.1:${process.env.API_PORT ?? 3001}`, rewrite: (p) => p.replace(/^\/api/, "") } },
  },
});
