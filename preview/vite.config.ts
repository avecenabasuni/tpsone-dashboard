import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Standalone UI preview. Production continues to use the root Vite config.
export default defineConfig({
  define: { "import.meta.env.VITE_DD_RUM_APPLICATION_ID": "undefined" },
  plugins: [
    {
      name: "tpsone-preview-only",
      enforce: "pre",
      transform(code, id) {
        if (id.replaceAll("\\", "/").endsWith("/src/main.tsx")) {
          return 'import "../preview/mock-api";\n' + code;
        }
      },
    },
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
      "@shared": path.resolve(process.cwd(), "shared"),
    },
  },
  build: { outDir: "dist-preview" },
});
