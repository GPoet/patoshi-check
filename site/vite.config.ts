import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "src"),
      // shared, tested verification logic from the repo root
      "@core": path.resolve(__dirname, "../src"),
    },
  },
  server: { fs: { allow: [".."] } },
});
