import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

export default defineConfig({
  root: "web",
  publicDir: "../public",
  plugins: [preact()],
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022" },
  server: { proxy: { "/api": "http://127.0.0.1:8788" } },
  test: { root: ".", include: ["test/**/*.test.ts"], globals: true },
});
