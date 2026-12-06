import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vitest/config";

const configDir = import.meta.dirname ?? path.dirname(fileURLToPath(import.meta.url));
const ucbRoot = path.resolve(configDir, "vendor/ucBlockly");
const forPages = process.env.GITHUB_PAGES === "true";
/**
 * Chemins relatifs + IIFE (sauf Pages) → double-clic file:// sur index.html.
 * GitHub Pages projet : https://<org>.github.io/EMA/
 */
const base = forPages ? "/EMA/" : "./";

/** Silence le warning Vite sur `import(url)` runtime des extensions µcBlockly. */
function viteIgnoreUcBlocklyDynamicImports(): Plugin {
  return {
    name: "ema-vite-ignore-ucb-dynamic-import",
    enforce: "pre",
    transform(code, id) {
      const normalized = id.replace(/\\/g, "/");
      if (!normalized.includes("/vendor/ucBlockly/src/extensions/")) {
        return null;
      }
      if (!code.includes("webpackIgnore: true") || code.includes("@vite-ignore")) {
        return null;
      }
      return {
        code: code.replaceAll(
          "/* webpackIgnore: true */",
          "/* webpackIgnore: true */ /* @vite-ignore */",
        ),
        map: null,
      };
    },
  };
}

/**
 * Bundle IIFE + balise <script> classique (sans type=module) pour file://.
 */
function emaFileProtocolBuild(): Plugin {
  return {
    name: "ema-file-protocol-build",
    apply: "build",
    config() {
      if (forPages) {
        return {};
      }
      return {
        build: {
          cssCodeSplit: false,
          modulePreload: false,
          // Sourcemaps inutiles / lourds pour une copie double-clic.
          sourcemap: false,
          rollupOptions: {
            output: {
              format: "iife",
              inlineDynamicImports: true,
              entryFileNames: "assets/[name]-[hash].js",
              chunkFileNames: "assets/[name]-[hash].js",
              assetFileNames: "assets/[name]-[hash][extname]",
            },
          },
        },
      };
    },
    transformIndexHtml: {
      order: "post",
      handler(html) {
        if (forPages) {
          return html;
        }
        return html
          .replace(/<link rel="modulepreload"[^>]*>\s*/g, "")
          .replace(
            /<script type="module" crossorigin src="([^"]+)"><\/script>/g,
            '<script defer src="$1"></script>',
          )
          .replace(
            /<link rel="stylesheet" crossorigin href="([^"]+)">/g,
            '<link rel="stylesheet" href="$1">',
          );
      },
    },
  };
}

export default defineConfig({
  base,
  root: ".",
  publicDir: "public",
  plugins: [viteIgnoreUcBlocklyDynamicImports(), emaFileProtocolBuild()],
  resolve: {
    alias: {
      "µcBlockly/core": path.join(ucbRoot, "src/core/index.ts"),
      // Évite Monaco / shell démo si un import transitif pointe sur host trop large.
      "µcBlockly": path.join(ucbRoot, "src/core/index.ts"),
    },
    dedupe: ["blockly"],
  },
  server: {
    port: 5173,
    open: true,
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: forPages,
  },
  test: {
    // Skip the submodule's own tests.
    include: ["src/**/*.test.ts"],
  },
  optimizeDeps: {
    include: [
      "blockly",
      "@blockly/continuous-toolbox",
      "@blockly/toolbox-search",
      "@blockly/block-plus-minus",
    ],
  },
});
