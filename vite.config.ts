import path from "node:path";
import { defineConfig } from "vite";
import tailwindcss from "@tailwindcss/vite";
import viteReact from "@vitejs/plugin-react";
import tsConfigPaths from "vite-tsconfig-paths";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";

// GitHub Pages needs a repository subpath, while local/dev and other deploy targets use `/`.
const isGitHubPages = process.env.GITHUB_PAGES === "true";

// Build setup for the simulator app.
//
// Plugin order matters a little here: tsconfig paths and Tailwind go first so the
// "@/..." imports and utility classes resolve before TanStack Start and React see the code.
export default defineConfig(({ command }) => ({
  plugins: [
    tailwindcss(),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tanstackStart({
      // Use our own server entry (src/server.ts) so SSR failures show the friendly error page.
      server: { entry: "server" },
      ...(isGitHubPages ? { prerender: { enabled: true, crawlLinks: true, failOnError: true } } : {}),
      // Keep server-only code from leaking into the browser bundle.
      importProtection: {
        behavior: "error",
        client: {
          files: ["**/server/**"],
          specifiers: ["server-only"],
        },
      },
    }),
    // Nitro only packages the server output, so we skip it during `vite dev`.
    // Cloudflare is the default deploy target; set NITRO_PRESET to build for something else.
    ...(command === "build" && !isGitHubPages ? [nitro({ defaultPreset: "cloudflare-module" })] : []),
    viteReact(),
  ],

  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
    // Make sure there is only ever one copy of React and Query, otherwise hooks break.
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },

  base: isGitHubPages ? "/BWRX_300/" : "/",

  optimizeDeps: {
    include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"],
  },

  server: {
    host: "::",
    port: 8080,
  },
}));
