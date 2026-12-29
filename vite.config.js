import { defineConfig, loadEnv } from "vite";
import { apiOrigin, railwayOrigin } from "./src/apiOrigin.js";
import react from "@vitejs/plugin-react";
import {readFileSync} from "node:fs";
const previewHeaders=Object.fromEntries(readFileSync(new URL("./public/_headers",import.meta.url),"utf8").split("\n").filter(line=>/^  [A-Za-z-]+:/.test(line)).map(line=>{const i=line.indexOf(":");return [line.slice(0,i).trim(),line.slice(i+1).trim()];}));

// https://vite.dev/config/
const apiProxy = {
  "/api": {
    target: railwayOrigin,
    changeOrigin: true,
    secure: true,
  },
};

export default defineConfig(({mode}) => ({
  define: { "import.meta.env.VITE_API_BASE_URL": JSON.stringify(apiOrigin(loadEnv(mode, process.cwd(), "VITE_").VITE_API_BASE_URL)) },
  plugins: [react()],
  server: {
    host: "0.0.0.0",
    port: 5000,
    allowedHosts: true,
    proxy: apiProxy,
  },
  preview: { proxy: apiProxy, headers: previewHeaders, ...(process.env.VN_TEST_TLS_KEY && process.env.VN_TEST_TLS_CERT ? {https:{key:readFileSync(process.env.VN_TEST_TLS_KEY),cert:readFileSync(process.env.VN_TEST_TLS_CERT)}} : {}) },
  publicDir: "public",
  assetsInclude: ["**/*.json", "**/*.png", "**/*.jpg", "**/*.jpeg", "**/*.gif", "**/*.webp", "**/*.svg"],
}));
