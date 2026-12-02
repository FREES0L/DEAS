import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { version } from "./package.json";

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: { port: 1420, strictPort: true, host: "127.0.0.1", watch: { ignored: ["**/src-tauri/**", "**/.target/**"] } },
  clearScreen: false,
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    // The two MiniMax H3 dial fixtures drive the whole Workbench (graph read, preference writes, dial
    // catalog) and legitimately need more than the 5 s default; under load they were the first to hit it.
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
