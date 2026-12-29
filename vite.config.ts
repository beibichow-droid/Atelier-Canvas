import { defineConfig, type ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { selectManualChunk } from './scripts/viteManualChunks'
import { terrainExternalResources } from './scripts/terrainExternalResources'

const __pkgDir = dirname(fileURLToPath(import.meta.url))
const __pkg = JSON.parse(readFileSync(resolve(__pkgDir, 'package.json'), 'utf-8')) as { version?: string }
const __appVersion = String(__pkg.version || '0.0.0')

// 开发环境代理服务器：GET /api/image-proxy?url=xxx 转发到真实 URL，解决 MJ 裁剪 CORS

/** 五张并发生成时，预览/文案里的残缺 `%` 会打到 Vite 静态中间件，decodeURI 直接抛 URI malformed。 */
function rejectMalformedUriPlugin() {
  return {
    name: 'reject-malformed-uri',
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        const raw = String(req.url || '')
        if (!raw || !/%/.test(raw)) {
          next()
          return
        }
        if (/%(?![0-9A-Fa-f]{2})/.test(raw)) {
          res.statusCode = 400
          res.end('Malformed URI')
          return
        }
        try {
          decodeURI(raw)
        } catch {
          res.statusCode = 400
          res.end('Malformed URI')
          return
        }
        next()
      })
    },
  }
}

function imageProxyPlugin() {
  return {
    name: 'image-proxy',
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' || !req.url?.startsWith('/api/image-proxy')) {
          next();
          return;
        }
        const urlMatch = req.url.match(/[?&]url=([^&]+)/);
        let targetUrl: string | null = null;
        try {
          targetUrl = urlMatch ? decodeURIComponent(urlMatch[1]) : null;
        } catch {
          res.statusCode = 400;
          res.end('Invalid url encoding');
          return;
        }
        if (!targetUrl || (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://'))) {
          res.statusCode = 400;
          res.end('Missing or invalid url');
          return;
        }
        // asset.localhost 是 Tauri WebView 协议，Node 端无法连接，代理只会 502 刷屏
        if (/asset\.localhost/i.test(targetUrl) || /^(asset|tauri):/i.test(targetUrl)) {
          res.statusCode = 400;
          res.end('Tauri asset URL cannot be proxied');
          return;
        }
        const headers: Record<string, string> = {};
        if (typeof req.headers.range === 'string' && req.headers.range) headers.Range = req.headers.range;
        const controller = new AbortController();
        res.on('close', () => { if (!res.writableEnded) controller.abort(); });
        fetch(targetUrl, { method: 'GET', headers, signal: controller.signal })
          .then(async (r: Response) => {
            if (res.writableEnded) return;
            res.statusCode = r.status;
            for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
              const value = r.headers.get(name);
              if (value) res.setHeader(name, value);
            }
            if (!r.body) { res.end(); return; }
            const reader = r.body.getReader();
            while (true) {
              const chunk = await reader.read();
              if (chunk.done || res.writableEnded) break;
              if (!res.write(Buffer.from(chunk.value))) await new Promise(resolve => res.once('drain', resolve));
            }
            if (!res.writableEnded) res.end();
          })
          .catch(() => {
            if (res.writableEnded || res.headersSent) return;
            res.statusCode = 502;
            res.end();
          });
      });
    }
  };
}

/**
 * 统一开发 / 生产配置。
 *
 * 以前 dev 与 prod 各用一份文件（vite.config.ts / vite.config.production.ts），
 * 两边在 Worker 格式、assetsInclude、分包策略、define 上逐渐漂移，出现
 * 「tauri dev 正常、打包后异常」。现在只保留这一份：
 * - 与 command 无关的（base / define / assetsInclude / build 基础项）两边共用；
 * - 只在 serve 生效的（中间件插件）用 isBuild 关掉；
 * - build 只保留一套分包方案（见 rollupOptions）。
 *
 * 回滚开关：生产构建前设 QDM_INLINE_BUNDLE=1，退回历史上的单包产物。
 */
export default defineConfig(({ command }) => {
  const isBuild = command === 'build'
  const inlineBundle = isBuild && process.env.QDM_INLINE_BUNDLE === '1'
  // 每次生产构建生成唯一 ID，便于覆盖安装时触发版本迁移
  const buildId = isBuild ? String(Date.now()) : 'dev'

  return {
    plugins: [
      terrainExternalResources(),
      // App.tsx 体量极大，Fast Refresh 热更新偶发把模块打成空文件，导致 main 报 default export 缺失
      react({ exclude: /src\/App\.tsx$/ }),
      // 下面是 Vite dev server 中间件，打包后无意义
      ...(isBuild ? [] : [rejectMalformedUriPlugin(), imageProxyPlugin()]),
    ],
    define: {
      /** 启动时「版本驱动迁移」检测覆盖安装：见 src/utils/appUpgradeMigration.ts */
      __APP_VERSION__: JSON.stringify(__appVersion),
      __BUILD_ID__: JSON.stringify(buildId),
    },
    // 生产环境使用相对路径，确保 Tauri 打包后能正确加载资源
    base: './',
    assetsInclude: ['**/*.wasm'],
    optimizeDeps: {
      entries: ['index.html'],
      exclude: ['onnxruntime-web', '@imgly/background-removal'],
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        '@tauri-apps/api/core',
        '@tauri-apps/plugin-fs',
        '@tauri-apps/plugin-dialog',
        // 智能超清所在的媒体节点组、智能搭建的 3D 工作台都是懒加载。
        // 这些 three 子路径不在首屏依赖图里，第一次点开会让 Vite 当场预构建并整页刷新。
        'three',
        'three/addons/controls/OrbitControls.js',
        'three/addons/loaders/GLTFLoader.js',
        'three/examples/jsm/controls/OrbitControls.js',
        'three/examples/jsm/controls/TransformControls.js',
        'three/examples/jsm/lines/LineMaterial.js',
        'three/examples/jsm/lines/LineSegments2.js',
        'three/examples/jsm/lines/LineSegmentsGeometry.js',
        'three/examples/jsm/loaders/FBXLoader.js',
        'three/examples/jsm/loaders/GLTFLoader.js',
        'three/examples/jsm/utils/SkeletonUtils.js',
      ],
    },
    server: {
      port: 5173,
      strictPort: true,
      // Tauri 自己开窗口。再让 Vite 弹系统浏览器会多拉一整份模块图，拖慢 tauri dev。
      open: false,
      cors: true,
      watch: {
        ignored: ['**/src-tauri/**', '**/target/**', '**/*.{test,spec}.{ts,tsx}'],
      },
      warmup: {
        clientFiles: ['./src/main.tsx', './src/App.tsx', './src/index.css'],
      },
      // 代理配置 - 解决浏览器 DashScope API 的 CORS 问题
      proxy: {
        '/dashscope-api': {
          target: 'https://dashscope.aliyuncs.com',
          changeOrigin: true,
          rewrite: (path) => {
            // 移除 /dashscope-api 前缀
            const newPath = path.replace(/^\/dashscope-api/, '');
            // 如果路径不是以 /api 开头，则添加 /api 前缀
            return newPath.startsWith('/api') ? newPath : `/api${newPath}`;
          },
          secure: true,
          // 添加必要的请求头
          configure: (proxy, options) => {
            proxy.on('proxyReq', (proxyReq, req, res) => {
              // Forward Authorization correctly.
              if (req.headers.authorization) {
                proxyReq.setHeader('Authorization', req.headers.authorization);
              }
            });
          }
        },
        // O1 Callback server proxy.
        '/api/kling-callback': {
          target: 'http://localhost:3001',
          changeOrigin: true,
          ws: true,
        },
        '/api/kling-callback-stream': {
          target: 'http://localhost:3001',
          changeOrigin: true,
          ws: true,
        },
        // Eagle API proxy for local dev.
        '/api/eagle-proxy': {
          target: 'http://localhost:41595',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/eagle-proxy/, ''),
        },
        // IMG.LY model CDN proxy.
        '/api/imgly-proxy': {
          target: 'https://staticimgly.com',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/imgly-proxy/, ''),
          secure: true,
        },
        // 新增：Vidu API 代理 - 浏览器 dev 环境（npm run dev）可访问 Vidu 图片预览
        '/api/vidu-proxy': {
          target: 'https://ai.comfly.org',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/vidu-proxy/, ''),
          secure: true,
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq, req) => {
              if (req.headers.authorization) {
                proxyReq.setHeader('Authorization', req.headers.authorization);
              }
            });
          }
        },
        // 平台 API 代理，开发环境绕过 CORS：GET/POST /api/platform-proxy/* -> https://ai.comfly.org/*
        '/api/platform-proxy': {
          target: 'https://ai.comfly.org',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/platform-proxy/, ''),
          secure: true,
          configure: (proxy) => {
            const forward = proxy.web.bind(proxy);
            proxy.web = (req, res, options, callback) => {
              const raw = req.headers['x-platform-proxy-target'];
              const candidate = Array.isArray(raw) ? raw[0] : raw;
              const target = candidate && /^https?:\/\//i.test(candidate)
                ? candidate.trim().replace(/\/+$/, '') : 'https://ai.comfly.org';
              if (callback) forward(req, res, { ...options, target }, callback);
              else forward(req, res, { ...options, target });
            };
            proxy.on('proxyReq', (proxyReq, req) => {
              if (req.headers.authorization) {
                proxyReq.setHeader('Authorization', req.headers.authorization);
              }
              if (req.headers['new-api-user']) {
                proxyReq.setHeader('New-API-User', req.headers['new-api-user']);
              }
              proxyReq.removeHeader('x-platform-proxy-target');
            });
          }
        } as ProxyOptions,
      }
    },
      build: {
        outDir: 'dist',
        sourcemap: false,
        // Use esbuild for faster and more stable minification.
        // Terser 的 toplevel mangle + 激进 inline 曾在 WebView2 下导致入口 chunk 运行失败。
        minify: 'esbuild',
        esbuild: {
          legalComments: 'none',
          drop: ['debugger'],
        },
        chunkSizeWarningLimit: 5000,
        // Reduce initial loading overhead.
        target: 'esnext',
        rollupOptions: {
          // 与 dev 保持一致：保留 React.lazy / import() 边界，只固定稳定的第三方依赖。
          output: inlineBundle
            ? { inlineDynamicImports: true }
            : {
                // 只手工固定真正稳定的第三方依赖。不要按 src 顶层目录强制聚合：
                // 那会把 React.lazy / import() 已建立的功能边界重新粘成 0.7–1.6MB 大包，
                // 让冷门面板、OSS 工具和节点实现跟随首屏一起解析。
                onlyExplicitManualChunks: true,
                manualChunks: selectManualChunk,
              },
        },
      },
    worker: {
      // WebView2 对 blob 模块 Worker 支持不稳；打包用经典脚本，dev 保持默认以免影响 HMR
      ...(isBuild ? { format: 'iife' as const } : {}),
    },
  }
})

