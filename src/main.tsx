// 这一行必须在任何业务模块之前：
// localStorageShortCache 副作用 import 会 monkey-patch localStorage.setItem/removeItem/clear，
// 让所有写入侧自动同步缓存。任何会 setItem 的工具被 import 之前先把 patch 装好，
// 保证写入即时可见、读侧 1h TTL 可以放心用。
import './utils/localStorageShortCache'

import ReactDOM from 'react-dom/client'
import { ErrorBoundary } from './components/ErrorBoundary'
import { initializeUiLanguage } from './i18n/uiLanguage'
import { hydratePromptPanelStyleFromStorage } from './utils/promptPanelStyle'
import { hydrateNodeTopToolbarStyleFromStorage } from './utils/nodeTopToolbarStyle'
import { hydrateModelRouteFooterModeFromStorage } from './utils/modelRouteFooterMode'
import { startTaskCompletionNotifications } from './utils/taskCompletionNotification'
import { startTaskCompletionSound } from './utils/taskCompletionSound'
import { installVolcengineTosImageLoader, rewriteOssFetchArgs } from './utils/ossFetchProxy'
import { installAppConsoleUnhandledRejectionCapture, pushAppConsoleEntry } from './utils/appConsoleCapture'
import './index.css'
import './styles/promptPanelStylePresets.css'
import './styles/nodeTopToolbarStylePresets.css'
import { installNativeTooltipSuppression } from './utils/suppressNativeTooltips'
installNativeTooltipSuppression()
// 画布交互期降载规则（拆分自 index.css，须在 index.css 之后导入以保持原优先级）
import './styles/canvasInteractionDowngrade.css'
import './styles/projectMemoryPanel.css'
import './styles/canvasFloatChromeAlign.css'

const stopTaskCompletionNotifications = startTaskCompletionNotifications()
if (import.meta.hot) import.meta.hot.dispose(stopTaskCompletionNotifications)
const stopTaskCompletionSound = startTaskCompletionSound()
if (import.meta.hot) import.meta.hot.dispose(stopTaskCompletionSound)


// 一次性读取系统物理内存，供诊断 / 图片优化等模块使用（不再驱动设备分档探针）
function pickSystemMemoryGB(info: any): number | null {
    if (!info || typeof info !== 'object') return null;
    const gbFields = [
        'available_memory_gb',
        'availableMemoryGB',
        'available_gb',
        'free_memory_gb',
        'freeMemoryGB',
        'total_memory_gb',
        'totalMemoryGB',
        'total_gb',
        'memory_gb',
    ];
    for (const key of gbFields) {
        const value = Number(info[key]);
        if (Number.isFinite(value) && value > 0) return value;
    }

    const byteFields = [
        'available_memory',
        'availableMemory',
        'free_memory',
        'freeMemory',
        'total_memory',
        'totalMemory',
    ];
    for (const key of byteFields) {
        const value = Number(info[key]);
        if (Number.isFinite(value) && value > 0) return value / 1024 / 1024 / 1024;
    }
    return null;
}

const __injectSystemMemory = async () => {
    try {
        const { getSystemMemoryInfo } = await import('./utils/memoryBypass')
        const info = await getSystemMemoryInfo()
        const memoryGB = pickSystemMemoryGB(info)
        if (memoryGB !== null) {
            const w = window as any
            w.__qdmSystemMemoryInfo = info
            w.__qdmSystemMemoryGB = memoryGB
        }
    } catch {
        /* sysinfo 不可用时静默失败 */
    }
}
void __injectSystemMemory();

/** 挂载前灌入磁盘 localStorage/ 镜像，避免刷新后、迁移完成前读到空历史 */
async function hydrateDiskLocalStorageBeforeMount(): Promise<void> {
    try {
        const { ensureCacheRootReadyForWrite } = await import('./hooks/useCacheDirectory');
        const { migrateAndHydrateDiskLocalStorage } = await import('./utils/cacheDirLocalStorage');
        const { apiConfigManager } = await import('./config');
        await ensureCacheRootReadyForWrite();
        await migrateAndHydrateDiskLocalStorage();
        hydratePromptPanelStyleFromStorage();
        hydrateNodeTopToolbarStyleFromStorage();
        hydrateModelRouteFooterModeFromStorage();
        apiConfigManager.reloadFromStorage();
    } catch (e) {
        console.warn('[main] hydrateDiskLocalStorageBeforeMount failed:', e);
    }
    // 语言要读已灌回的 localStorage，所以排在灌入之后；它与 SQLite 预读互不依赖，并行执行。
    await Promise.all([
        (async () => {
            try {
                const { preloadProductionStateSqlite } = await import('./utils/productionStateSqlite');
                if (await preloadProductionStateSqlite()) {
                    // productionJobQueueStore historically hydrated at module evaluation;
                    // refresh it now that the authoritative SQLite snapshot is available.
                    const { hydrateProductionQueueFromPreloadedState } = await import('./stores/productionJobQueueStore');
                    hydrateProductionQueueFromPreloadedState();
                }
            } catch (e) {
                console.warn('[main] preloadProductionStateSqlite failed:', e);
            }
        })(),
        initializeUiLanguage(),
    ]);
}

let memoryMonitorStarted = false;
function startMemoryMonitorAfterMount(): void {
    if (memoryMonitorStarted) return;
    memoryMonitorStarted = true;
    void import('./utils/memoryMonitor')
        .then(({ memoryMonitor }) => {
            memoryMonitor.start();
            window.addEventListener('beforeunload', () => memoryMonitor.stop(), { once: true });
        })
        .catch((error) => {
            memoryMonitorStarted = false;
            console.warn('[main] memory monitor failed to start:', error);
        });
    // 注册 __memoryAudit() 控制台审计（挂载后异步加载，避免阻塞首屏）
    void import('./utils/memoryAudit').catch(() => { /* 诊断工具可选 */ });
    // 只注册控制台入口；手势诊断默认关闭，不启动 observer 或采样循环。
    void import('./utils/performanceMonitor').catch(() => { /* 诊断工具可选 */ });

    // React DEV 会对每次 render 写 performance.measure，Chromium 会无限堆积 Blink 对象
    // （JS 堆探针不一定反映），开发态定期清掉，避免 tauri dev 软刷新后仍虚高。
    if (import.meta.env.DEV) {
        // 注册 __frameSample() 帧率采样
        void import('./utils/frameSampler').catch(() => { /* 诊断工具可选 */ });
        const sweep = () => {
            try {
                performance.clearMeasures();
                performance.clearMarks();
            } catch {
                /* ignore */
            }
        };
        sweep();
        window.setInterval(sweep, 5000);
    }
}

installVolcengineTosImageLoader();

// 全局屏蔽不必要的控制台信息
(function() {
    const originalError = console.error;
    const originalWarn = console.warn;
    const originalLog = console.log;
    
    const getMessageFromArg = (arg: unknown): string => {
        if (typeof arg === 'string') return arg;
        if (arg && typeof arg === 'object') {
            if ((arg as Error).message) return (arg as Error).message;
            if (typeof (arg as object).toString === 'function') return (arg as object).toString();
        }
        return String(arg);
    };

    const shouldFilterError = (args: unknown[]) => {
        // 将所有参数拼成完整字符串，确保能匹配到浏览器用不同方式输出的滚轮警告
        const fullText = args.map(getMessageFromArg).join(' ');
        const hasPassivePreventDefault = fullText.includes('Unable to preventDefault inside passive event listener') ||
            fullText.includes('passive event listener invocation') ||
            (fullText.includes('preventDefault') && fullText.includes('passive'));
        if (hasPassivePreventDefault) return true;

        // WebView2 / Edge "跟踪保护"对第三方域(OSS/CDN/Cloudinary)的 storage 访问警告（功能不受影响）
        if (
            fullText.includes('Tracking Prevention blocked access to storage') ||
            fullText.includes('Tracking Prevention blocked access') ||
            (fullText.includes('Tracking Prevention') &&
                /aliyuncs\.com|cloudinary\.com/i.test(fullText)) ||
            (/blocked access to storage/i.test(fullText) &&
                /aliyuncs\.com|cloudinary\.com/i.test(fullText))
        ) {
            return true;
        }

        // 阿里云 OSS / 火山 TOS 在 dev 下直连 fetch/img 的 CORS 噪音（Alt 复制节点、生成图回传）
        if (
            (fullText.includes('aliyuncs.com') || fullText.includes('volces.com')) &&
            (fullText.includes('CORS') ||
                fullText.includes('Access to fetch at') ||
                fullText.includes('Access to image at') ||
                fullText.includes('ERR_FAILED') ||
                fullText.includes('No Access-Control-Allow-Origin'))
        ) {
            return true;
        }

        for (const arg of args) {
            let msg = getMessageFromArg(arg);
            
            // 过滤 blob URL 相关错误
            if (msg.includes('blob:http') && 
                (msg.includes('ERR_FILE_NOT_FOUND') || 
                 msg.includes('Failed to fetch') ||
                 msg.includes('net::ERR'))) {
                return true;
            }
            
            // 过滤 AssetStore 相关错误
            if (msg.includes('[AssetStore]') || msg.includes('[useAssetCache]')) {
                return true;
            }
            
            // 过滤本地缓存服务器连接错误（包括 GET 请求错误、404）（本地接收器 9528，阿里云代理 9527）
            if (msg.includes('127.0.0.1:9527') || msg.includes('127.0.0.1:9528') ||
                msg.includes('127.0.0.1:47328') || msg.includes('localhost:47328') ||
                msg.includes('localhost:9527') || msg.includes('localhost:9528') ||
                msg.includes('ERR_CONNECTION_REFUSED') ||
                msg.includes('checkLocalCacheServer') ||
                msg.includes('[LocalCache]') ||
                msg.includes('/ping') ||
                (msg.includes('404') && msg.includes('ping'))) {
                return true;
            }
            
            // 过滤 CORS 相关错误
            if (msg.includes('CORS policy') || 
                msg.includes('Access-Control-Allow-Origin') ||
                msg.includes('has been blocked by CORS') ||
                msg.includes('Access to fetch at')) {
                return true;
            }

            // Electron 开发态 CSP 提示、FileSystemHandle 无用户手势权限请求（可忽略）
            if (msg.includes('Electron Security Warning') ||
                msg.includes('Insecure Content-Security-Policy')) {
                return true;
            }
            if (msg.includes('[LocalCacheManager]') &&
                msg.includes('requestPermission failed')) {
                return true;
            }
            
            // 阿里云 OSS 缩略图 CORS / 404（已由主进程 download_file_bypass_cors 处理，浏览器层仍可能偶发）
            if (msg.includes('aliyuncs.com') &&
                (msg.includes('canvas-materials/thumbnails') || msg.includes('/thumbnails/'))) {
                return true;
            }
            if (msg.includes('[globalOssMaterial]') && msg.includes('OSS 缩略图回填本地失败')) {
                return true;
            }
            
            // 过滤 Vidu S3 预签名链接的 CORS/网络错误（功能正常，仅控制台噪音）
            if (msg.includes('prod-ss-vidu') || 
                (msg.includes('amazonaws.com.cn') && msg.includes('infer/tasks')) ||
                (msg.includes('net::ERR_FAILED') && (msg.includes('prod-ss-vidu') || msg.includes('amazonaws.com.cn')))) {
                return true;
            }
            
            // 过滤下载失败相关错误（通常是 CORS 导致的）
            if ((msg.includes('[downloadUrlToLocal]') || msg.includes('[downloadAndGetLocalUrl]')) &&
                (msg.includes('Failed to fetch') || msg.includes('处理失败') || msg.includes('下载失败'))) {
                return true;
            }
            
            // 过滤 React 内部警告（包括最大更新深度等不影响功能的提示）
            if (msg.includes('Internal React error') || 
                msg.includes('Expected static flag was missing') ||
                msg.includes('Warning: Maximum update depth exceeded')) {
                return true;
            }

            // 侧栏关闭后焦点仍在 aria-hidden 容器内时的无障碍提示
            if (msg.includes('Blocked aria-hidden') && msg.includes('descendant retained focus')) {
                return true;
            }

            // 节点 blob 清理日志（正常行为，浏览素材库时可能触发）
            if (msg.includes('[Cleanup] Node') && msg.includes('Released') && msg.includes('Blob URLs')) {
                return true;
            }
            
            // 过滤 localAssetManager 相关错误
            if (msg.includes('localAssetManager') || msg.includes('auto-download')) {
                return true;
            }

            // 生成历史 OSS 冷读：云端无对象（NoSuchKey）属预期，已由 historyOssBackup 静默处理
            if (
                msg.includes('[historyOssBackup]') &&
                (msg.includes('NoSuchKey') || msg.includes('404') || msg.includes('不存在'))
            ) {
                return true;
            }
            if (msg.includes('env.wasm.numThreads') || msg.includes('WebAssembly multi-threading is not supported')) {
                return true;
            }
        }
        return false;
    };
    
    const shouldFilterLog = (args: unknown[]) => {
        const str = args.map(a => typeof a === 'string' ? a : String(a)).join(' ');
        // 资源缓存 / 内存监控 / 闲置清理等模块的成功路径 log（功能稳定后控制台降噪）
        const noisyRoutineLogTags = [
            '[LocalCacheManager]',
            '[AssetStore]',
            '[useHistoryAssetSync]',
            '[ThumbnailStore]',
            '[AssetCacheQueue]',
            '[AssetDownloader]',
            '[useStoryboard]',
            '[MemoryMonitor]',
            '[IdleMemoryCleanup]',
            '[ContentStore]',
            '[MemoryPoolManager]',
            '[FinalOptimizationManager]',
            '[restoreAssetsFromAssetStore]',
        ];
        if (noisyRoutineLogTags.some((tag) => str.includes(tag))) return true;
        // 历史资源入队 / 下载完成旁路事件（启动或打开项目时批量触发，属正常流程）
        if (str.includes('[App]') && str.includes('allAssetsDownloadComplete')) return true;
        if (str.includes('[Performance]') && (str.includes('Preset changed') || str.includes('Config updated') || str.includes('Config reset') || str.includes('Global API') || str.includes('Available presets') || str.includes('Current preset'))) return true;
        if (str.includes('[ConnectionLineOptimizer]') && (str.includes('Connection animations') || str.includes('Network monitoring') || str.includes('Network busy') || str.includes('Network idle') || str.includes('Auto preset') || str.includes('User manual preset') || str.includes('skipping auto switch') || str.includes('isBusy'))) return true;
        // Grok 轮询 URL 每次请求一条，易刷屏（排查时再临时打开 useGeneration 内日志）
        if (str.includes('[Grok Image]') && str.includes('轮询 URL')) return true;
        if (str.includes('使用异步模式') || str.includes('使用同步模式')) return true;
        // 屏蔽节点渲染优化器的重复日志（质量切换、冻结/解冻、状态变化）
        if (str.includes('[NodeRenderOptimizer]')) return true;
        if (str.includes('[PerformanceOptimizationManager]') && (str.includes('Node render state changed') || str.includes('Quality level') || str.includes('Node content'))) return true;
        return false;
    };

    const originalInfo = console.info;
    const shouldCaptureToAppConsole = !(window as Window & { __qdmAppConsoleCapture?: boolean }).__qdmAppConsoleCapture;
    (window as Window & { __qdmAppConsoleCapture?: boolean }).__qdmAppConsoleCapture = true;

    console.error = function(...args: unknown[]) {
        if (shouldFilterError(args)) return;
        if (shouldCaptureToAppConsole) pushAppConsoleEntry('error', args);
        originalError.apply(console, args);
    };
    
    console.warn = function(...args: unknown[]) {
        if (shouldFilterError(args)) return;
        if (shouldCaptureToAppConsole) pushAppConsoleEntry('warn', args);
        originalWarn.apply(console, args);
    };

    console.info = function(...args: unknown[]) {
        if (shouldFilterError(args)) return;
        if (shouldCaptureToAppConsole) pushAppConsoleEntry('info', args);
        originalInfo.apply(console, args);
    };

    console.log = function(...args: unknown[]) {
        if (shouldFilterLog(args)) return;
        if (shouldCaptureToAppConsole) pushAppConsoleEntry('log', args);
        originalLog.apply(console, args);
    };

    if (shouldCaptureToAppConsole) {
        installAppConsoleUnhandledRejectionCapture();
    }
    
    // 屏蔽网络层面的 blob URL 错误（这些错误无法完全阻止，但可以减少）
    // 监听全局错误事件
    window.addEventListener('error', (event) => {
        const target = event.target as HTMLImageElement | HTMLVideoElement | null;
        if (target && (target.tagName === 'IMG' || target.tagName === 'VIDEO')) {
            const src = target.src || '';
            if (src.startsWith('blob:')) {
                // 阻止错误冒泡到控制台
                event.preventDefault();
                event.stopPropagation();
                return false;
            }
        }
    }, true);
    
    // 拦截 fetch 请求，屏蔽本地缓存服务器的网络错误日志
    const originalFetch = window.fetch;
    window.fetch = function(...args: Parameters<typeof fetch>) {
        args = rewriteOssFetchArgs(args);
        const url = typeof args[0] === 'string' ? args[0] : (args[0] as Request)?.url ?? '';
        
        // 如果是本地缓存/接收器服务器的请求，静默处理错误（9528 本地接收器，9527 阿里云代理）
        if (url.includes('127.0.0.1:9527') || url.includes('127.0.0.1:9528') ||
            url.includes('127.0.0.1:47328') || url.includes('localhost:47328') ||
            url.includes('localhost:9527') || url.includes('localhost:9528')) {
            return originalFetch.apply(this, args).catch(error => {
                throw error;
            });
        }
        
        return originalFetch.apply(this, args);
    };
})();

// Windows / Electron：Alt+拖拽复制节点时阻止系统弹出原生菜单栏（文件/编辑/视图）
(() => {
    const suppressAltMenuBar = (e: KeyboardEvent) => {
        if (e.key !== 'Alt' || e.repeat) return;
        const target = e.target;
        if (target instanceof HTMLElement) {
            const tag = target.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable) return;
        }
        e.preventDefault();
    };
    window.addEventListener('keydown', suppressAltMenuBar, true);
    window.addEventListener('keyup', suppressAltMenuBar, true);
})();

try {
    // 标记：前端 JS 已开始执行（用于 index.html 的“启动超时兜底提示”）
    ;(window as any).__LINGOAPP_RENDERED__ = true

    // 尽快把状态文字更新出来，便于确认“JS 是否真的执行了”
    const statusEl = document.querySelector('.art-status')
    // 诊断文案只写进隐藏节点，启动画面不再展示「JS已执行」

    /** React 挂载后 idle 阶段：跑「版本驱动迁移」清理旧版本残留 + 历史显示自愈 */
    const scheduleUpgradeMigration = () => {
        const run = () => {
            import('./utils/appUpgradeMigration')
                .then(({ runAppUpgradeMigrationsOnStartup }) => runAppUpgradeMigrationsOnStartup())
                .catch((e) => console.warn('[main] upgrade migration failed:', e))
        }
        // 优先 requestIdleCallback，3s 超时兜底确保即便首屏一直忙也会跑
        const w = window as Window & {
            requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number
        }
        if (typeof w.requestIdleCallback === 'function') {
            w.requestIdleCallback(run, { timeout: 3000 })
        } else {
            setTimeout(run, 1500)
        }
    }

    const el = document.getElementById('root')
    if (!el) {
        // 生产构建里入口脚本可能会比 #root 出现更早执行，导致 React 没挂上只剩 Loading。
        // 等 DOM 就绪后再挂载 React（不影响任何业务逻辑/接口请求格式）。
        window.addEventListener(
            'DOMContentLoaded',
            () => {
                try {
                    // DOMContentLoaded 触发时再确保诊断变量为 true，避免 index.html 兜底脚本把状态覆盖成“JS未启动”
                    ;(window as any).__LINGOAPP_RENDERED__ = true
                    const statusElReady = document.querySelector('.art-status')
                    if (statusElReady) statusElReady.textContent = '[JS已执行]'

                    const el2 = document.getElementById('root')
                    if (!el2) return

                    void hydrateDiskLocalStorageBeforeMount().finally(async () => {
                        const { StudioRoot } = await import('./app/studioShell/StudioRoot')
                        ReactDOM.createRoot(el2).render(
                            <ErrorBoundary>
                                <StudioRoot />
                            </ErrorBoundary>,
                        )
                        startMemoryMonitorAfterMount()
                        scheduleUpgradeMigration()
                    })
                } catch (err2) {
                    console.error('[main] DOMContentLoaded render failed:', err2)
                    const statusEl2 = document.querySelector('.art-status')
                    if (statusEl2) statusEl2.textContent = '[启动失败] See console'
                }
            },
            { once: true },
        )
    } else {
        void hydrateDiskLocalStorageBeforeMount().finally(async () => {
            const { StudioRoot } = await import('./app/studioShell/StudioRoot')
            ReactDOM.createRoot(el).render(
                <ErrorBoundary>
                    <StudioRoot />
                </ErrorBoundary>,
            )
            startMemoryMonitorAfterMount()
            scheduleUpgradeMigration()
        })
    }
} catch (err) {
    // 为了定位“打包后一直黑屏”的问题：把启动错误写入 index.html 的 loader 文本
    // 不影响任何 API 请求/加密逻辑，仅用于显示启动失败原因。
    console.error('[main] Startup render failed:', err)
    const statusEl = document.querySelector('.art-status')
    if (statusEl) {
        statusEl.textContent = '[启动失败] See console'
    }
}
