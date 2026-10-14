import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// En desarrollo, /api se redirige al backend FastAPI: el navegador solo
// habla con un origen y no hacen falta cabeceras CORS ni exponer claves.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        // Las librerías van aparte del código del HUB: cambian muy de vez en
        // cuando, así que tras cada despliegue el móvil las tiene ya guardadas
        // y solo descarga lo nuevo.
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (/[\/](react|react-dom|scheduler)[\/]/.test(id)) return "react";
          if (id.includes("motion")) return "motion";
          if (id.includes("@dnd-kit")) return "dnd-kit";
          return "vendor";
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://127.0.0.1:8000", changeOrigin: true },
    },
  },
});
