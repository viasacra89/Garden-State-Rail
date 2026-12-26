import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

function computeAppVersionAndBuildId(): {version: string; buildId: string} {
  const rootDir = import.meta.dirname;
  let version = '1.2.6a';
  const hash = crypto.createHash('sha256');

  try {
    const pkgRaw = fs.readFileSync(path.resolve(rootDir, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as {version?: unknown};
    if (typeof pkg.version === 'string' && pkg.version.trim()) {
      version = pkg.version.trim();
    }
    hash.update(version);
  } catch {
    hash.update(version);
  }

  const srcDir = path.resolve(rootDir, 'src');
  const collectFiles = (dir: string): string[] => {
    if (!fs.existsSync(dir)) return [];
    const entries = fs.readdirSync(dir, {withFileTypes: true});
    const out: string[] = [];
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        out.push(...collectFiles(fullPath));
      } else if (entry.isFile()) {
        out.push(fullPath);
      }
    }
    return out;
  };

  try {
    const indexHtmlPath = path.resolve(rootDir, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      hash.update('index.html');
      hash.update(fs.readFileSync(indexHtmlPath));
    }
    const files = collectFiles(srcDir).sort();
    for (const filePath of files) {
      const rel = path.relative(rootDir, filePath).replace(/\\/g, '/');
      hash.update(rel);
      hash.update(fs.readFileSync(filePath));
    }
  } catch {
    // fallback cleanly if fs walk is restricted
  }

  const digest = hash.digest('hex').slice(0, 12);
  return {
    version,
    buildId: `${version}+${digest}`,
  };
}

export default defineConfig(({command}) => {
  const rawBase = process.env.VITE_BASE_PATH || (command === 'build' ? './' : '/');
  const trimmedBase = rawBase.replace(/\/+$/, '');
  const base = trimmedBase ? `${trimmedBase}/` : '/';
  const {version: appVersion, buildId: appBuildId} = computeAppVersionAndBuildId();

  const pwaManifest = {
    id: `${base}?app=gsrail-v2`,
    name: 'Garden State Rail',
    short_name: 'GS Rail',
    description:
      'Daily work schedule lookup, timetable reference, and station codes for rail crews.',
    theme_color: '#0f172a',
    background_color: '#f8fafc',
    display: 'standalone' as const,
    orientation: 'any' as const,
    start_url: base,
    scope: base,
    icons: [
      {
        src: 'icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: 'icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: 'icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };

  return {
    base,
    build: {
      target: ['es2020', 'chrome87', 'edge88', 'firefox78', 'safari14'],
    },
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        includeManifestIcons: false,
        manifest: pwaManifest,
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,mjs,wasm,webmanifest}'],
          globIgnores: ['**/404.html', '**/assets/aistudio/**', '**/version.json'],
          ignoreURLParametersMatching: [/^utm_/, /^fbclid$/],
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: false,
          skipWaiting: false,
          navigateFallback: 'index.html',
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: ({sameOrigin, url}) =>
                sameOrigin && url.pathname.endsWith('/version.json'),
              handler: 'NetworkOnly',
            },
            {
              urlPattern: ({sameOrigin, request}) =>
                sameOrigin && ['script', 'style', 'worker'].includes(request.destination),
              handler: 'CacheFirst',
              options: {
                cacheName: 'gs-rail-runtime-bundles',
                expiration: {
                  maxEntries: 60,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: ({sameOrigin, request}) =>
                sameOrigin && ['image', 'font'].includes(request.destination),
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'gs-rail-static-assets-v2',
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
          type: 'module',
        },
      }),
      ...(process.env.DISABLE_HMR === 'true'
        ? [
            {
              name: 'pwa-dev-hmr-guard',
              apply: 'serve' as const,
              enforce: 'pre' as const,
              configureServer(server: {
                middlewares: {
                  use: (
                    fn: (
                      req: {url?: string},
                      res: {
                        statusCode: number;
                        setHeader: (name: string, value: string) => void;
                        end: (body: string) => void;
                      },
                      next: () => void
                    ) => void
                  ) => void;
                };
              }) {
                server.middlewares.use((req, res, next) => {
                  const pathname = (req.url || '').split('?')[0];
                  if (pathname === '/manifest.webmanifest' || pathname === `${base}manifest.webmanifest`) {
                    res.statusCode = 200;
                    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
                    res.setHeader('Cache-Control', 'no-store');
                    res.end(JSON.stringify(pwaManifest, null, 2));
                    return;
                  }
                  if (pathname === '/@vite-plugin-pwa/pwa-entry-point-loaded') {
                    res.statusCode = 200;
                    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
                    res.setHeader('Cache-Control', 'no-store');
                    res.end('export default function registerDevSW() {}\n');
                    return;
                  }
                  if (pathname === '/dev-sw.js') {
                    res.statusCode = 200;
                    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
                    res.setHeader('Cache-Control', 'no-store');
                    res.end(
                      "self.addEventListener('install', () => self.skipWaiting());\n" +
                        "self.addEventListener('activate', (event) => {\n" +
                        '  event.waitUntil(\n' +
                        '    caches.keys()\n' +
                        '      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))\n' +
                        '      .then(() => self.registration.unregister())\n' +
                        '  );\n' +
                        '});\n'
                    );
                    return;
                  }
                  next();
                });
              },
              transformIndexHtml(html: string) {
                if (html.includes('manifest.webmanifest')) {
                  return html;
                }
                return html.replace(
                  '</head>',
                  `  <link rel="manifest" href="${base}manifest.webmanifest" />\n  </head>`
                );
              },
              transform(code: string, id: string) {
                if (
                  id.includes('vite/dist/client/client.mjs') &&
                  code.includes('ws.send(JSON.stringify(data))')
                ) {
                  return {
                    code: code.replace(
                      'ws.send(JSON.stringify(data))',
                      'if (ws && ws.readyState === 1) ws.send(JSON.stringify(data))'
                    ),
                    map: null,
                  };
                }
                return null;
              },
            },
          ]
        : []),
      {
        name: 'app-version-manifest',
        configureServer(server: {
          middlewares: {
            use: (
              fn: (
                req: {url?: string},
                res: {
                  statusCode: number;
                  setHeader: (name: string, value: string) => void;
                  end: (body: string) => void;
                },
                next: () => void
              ) => void
            ) => void;
          };
        }) {
          server.middlewares.use((req, res, next) => {
            const pathname = (req.url || '').split('?')[0];
            if (pathname === '/version.json' || pathname === `${base}version.json`) {
              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
              res.end(JSON.stringify({version: appVersion, buildId: appBuildId}));
              return;
            }
            next();
          });
        },
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          if (fs.existsSync(distDir)) {
            fs.writeFileSync(
              path.resolve(distDir, 'version.json'),
              JSON.stringify({version: appVersion, buildId: appBuildId}, null, 2)
            );
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds, and emits GitHub Pages helpers (.nojekyll & 404.html).
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          if (fs.existsSync(distDir)) {
            const indexHtml = path.resolve(distDir, 'index.html');
            const notFoundHtml = path.resolve(distDir, '404.html');
            if (fs.existsSync(indexHtml)) {
              fs.copyFileSync(indexHtml, notFoundHtml);
            }
            fs.writeFileSync(path.resolve(distDir, '.nojekyll'), '');
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
