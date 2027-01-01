import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), {
    name: "rakt-offline-shell",
    apply: "build",
    writeBundle(options, bundle) {
      // The first visit loads these before the worker takes control.
      const files = Object.keys(bundle).filter(f => /^assets\/.*\.(js|css|woff2)$/.test(f)).sort();
      const version = createHash("sha256").update(JSON.stringify(files)).digest("hex").slice(0, 12);
      const worker = readFileSync("public/sw.js", "utf8")
        .replace("rakt-radar-v3", "rakt-radar-v3-" + version)
        .replace("/* build-assets */", files.map(f => JSON.stringify("/" + f)).join(","));
      writeFileSync(join(options.dir!, "sw.js"), worker);
    },
  }],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    // API_PORT: for a second local backend, when 3001 is already in use.
    proxy: { "/api": { target: `http://127.0.0.1:${process.env.API_PORT ?? 3001}`, rewrite: (p) => p.replace(/^\/api/, "") } },
  },
});
