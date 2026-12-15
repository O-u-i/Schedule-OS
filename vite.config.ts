import { configDefaults, defineConfig } from "vitest/config";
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
    exclude: [...configDefaults.exclude, "{runs,local,artifacts,coverage,installers,src-tauri/target}/**"],
    environment: "jsdom",
    css: { include: [/\/src\/styles\.css$/] },
    setupFiles: "./src/test/setup.ts",
    coverage: {
      reporter: ["text", "html"]
    }
  }
});

