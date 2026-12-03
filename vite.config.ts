/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { approvedPublicAssets } from "./scripts/approved-public-assets.mjs";

export default defineConfig({
  plugins: [react(), approvedPublicAssets()],
  // An ignored export in public/ must not get embedded in the desktop build.
  build: { copyPublicDir: false },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  test: {
    environment: "jsdom",
    setupFiles: "./src/test/setup.ts",
    coverage: {
      reporter: ["text", "html"]
    }
  }
});

