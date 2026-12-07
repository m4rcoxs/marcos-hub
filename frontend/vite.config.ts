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
  // Puertos cambiables para tener dos copias a la vez (p. ej. dos sesiones
  // probando en paralelo: ver "frontend-2" en .claude/launch.json).
  server: {
    port: Number(process.env.HUB_WEB_PORT ?? 5173),
    proxy: {
      "/api": { target: `http://127.0.0.1:${process.env.HUB_API_PORT ?? 8000}`, changeOrigin: true },
    },
  },
});
