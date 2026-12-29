import { registerBrowserAgent, browserActionScript, readOpenedBrowserPage, waitBrowser } from './workspaceBrowserAgent';
import {
    ArrowLeft,
    ArrowRight,
    Bookmark,
    Camera,
    ChevronDown,
    ChevronRight,
    Download,
    Globe,
    MessageSquarePlus,
    Minus,
    MoreHorizontal,
    Plus,
    RotateCw,
    Search,
    Trash2,
    X,
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useLayoutEffect, useRef, useState } from 'react';
import { useIsChatOpen } from '../../utils/chatPanelOpenStore';
import { useIsHistoryOpen } from '../../utils/historyPanelOpenStore';
import { useSettingsOpen } from '../../utils/settingsStorageModalStore';
import { getStudioView, subscribeStudioShell } from '../studioShell/studioShellStore';
import { toastSuccess, toastError } from '../../utils/toastStore';
import { pickInspirationGroups, siteMark } from './inspirationSites';
import { CACHE_DIRECTORY_READY_EVENT } from '../../utils/nodeCustomization';
import { alignBrowserBookmarks } from './workspaceBrowserBookmarksCache';
import { loadBookmarks, saveBookmarks, type BookmarkItem } from './workspaceBrowserBookmarks';
import { WorkspaceBrowserHome } from './WorkspaceBrowserHome';
import { workspaceBrowserBridge } from './workspaceBrowserBridge';
import { readStudioPreviewInset, unionOverlayPunch, withStudioPreviewClip } from './workspaceBrowserBounds';
import { createWorkspaceBrowserSession } from './workspaceBrowserSession';
import { hasWorkspaceBrowserOverlay, watchWorkspaceBrowserOverlays } from './workspaceBrowserOcclusion';
import { sendWorkspaceBrowserImagesToCanvas } from './workspaceBrowserCanvasSend';
import { isBlankWorkspaceBrowserUrl, normalizeWorkspaceBrowserInput } from './workspaceBrowserUrl';
import { goWorkspaceCanvas, useWorkspaceSurface } from './workspaceSurfaceStore';
import { useStudioShellValue, returnStudioOriginFromBrowser, studioBrowserHasReturn, studioBrowserReturnTitle } from '../studioShell/studioShellStore';
import { WorkspaceSwitcher } from './WorkspaceSwitcher';
import './workspaceBrowser.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type BrowserTab = {
    id: string;
    title: string;
    url: string;
    input: string;
    status: string;
    created: boolean;
    fallback: boolean;
    navigation: number;
    device: DeviceMode;
};

const ICON = { size: 14, strokeWidth: 1.75 } as const;

type ChromePanel = 'menu' | 'downloads' | 'bookmarks' | null;
type DeviceMode = 'adaptive' | 'desktop' | 'mobile';
const DEVICE_OPTIONS: Array<{ id: DeviceMode; label: string }> = [
    { id: 'adaptive', label: '自适应' },
    { id: 'desktop', label: '桌面' },
    { id: 'mobile', label: '移动端' },
];

const ANNOTATE_ON = `(() => { if (document.getElementById('__wsb_annotate__')) return; const l = document.createElement('div'); l.id = '__wsb_annotate__'; Object.assign(l.style, { position: 'fixed', inset: '0', zIndex: '2147483646', background: 'rgba(24,24,24,.28)', cursor: 'crosshair' }); l.title = '拖拽框选需要批注的区域'; document.documentElement.appendChild(l); })()`;
const ANNOTATE_OFF = `document.getElementById('__wsb_annotate__')?.remove()`;
const SHOT_FLASH = `(() => { const f = document.createElement('div'); Object.assign(f.style, { position: 'fixed', inset: '0', background: '#fff', zIndex: '2147483647', opacity: '0.65', pointerEvents: 'none' }); document.documentElement.appendChild(f); setTimeout(() => f.remove(), 140); })()`;

function nextTabId(): string {
    return `wsb-${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
}

function emptyTab(): BrowserTab {
    return { id: nextTabId(), title: '新标签页', url: '', input: '', status: 'complete', created: false, fallback: false, navigation: 0, device: 'adaptive' };
}

function boundsOf(el: HTMLElement | null) {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return null;
    return withStudioPreviewClip(
        { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
        readStudioPreviewInset(),
    );
}

function chromePunch(content: HTMLElement) {
    const box = content.getBoundingClientRect();
    const nodes = Array.from(content.ownerDocument.querySelectorAll<HTMLElement>('[data-wsb-overlay]'));
    const overlays = nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
    });
    // 挖空跟随最外层浮层的圆角，网页不会在圆角外露出黑色直角
    const radius = nodes.length ? Number.parseFloat(getComputedStyle(nodes[0]).borderTopLeftRadius) || 0 : 0;
    return unionOverlayPunch(
        { x: box.left, y: box.top, width: box.width, height: box.height },
        overlays,
        0,
        radius,
    );
}

function releaseFocusInside(root: HTMLElement | null) {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && root?.contains(focused)) focused.blur();
}

export function WorkspaceBrowserHostComponent({ isDark, scope, initialUrl, requestId = 0, embedded = false, hidden = false, bridge }: { isDark: boolean; scope: string; initialUrl: string; requestId?: number; embedded?: boolean; hidden?: boolean; bridge?: ReturnType<typeof workspaceBrowserBridge.scoped> }) {
    useUiLanguage();
    const browserBridge = useMemo(() => bridge || workspaceBrowserBridge.scoped(scope), [scope, bridge]);
    const surface = useWorkspaceSurface();
    const [studioView, setStudioView] = useState(getStudioView);
    const chatOpen = useIsChatOpen();
    const historyOpen = useIsHistoryOpen();
    const settingsOpen = useSettingsOpen();
    const active = embedded ? !hidden : surface === 'browser' && studioView === 'canvas';
    const occluded = !active || (!embedded && (chatOpen || historyOpen)) || settingsOpen;

    const [restored] = useState(() => {
        try {
            const saved = JSON.parse(localStorage.getItem(`workspace-browser-session:${scope}`) || '{}');
            const rows: BrowserTab[] = Array.isArray(saved.tabs) ? saved.tabs.map((row: BrowserTab) => ({ ...emptyTab(), title: row.title || '新标签页', url: row.url || '', input: row.url || '', device: row.device || 'adaptive' })) : [];
            return { tabs: rows.length ? rows : [emptyTab()], index: Number(saved.index) || 0 };
        } catch { return { tabs: [emptyTab()], index: 0 }; }
    });
    const [tabs, setTabs] = useState<BrowserTab[]>(restored.tabs);
    const [activeId, setActiveId] = useState(() => tabs[restored.index]?.id || tabs[0].id);
    useEffect(() => {
        try { localStorage.setItem(`workspace-browser-session:${scope}`, JSON.stringify({ tabs: tabs.map(({ title, url, device }) => ({ title, url, device })), index: Math.max(0, tabs.findIndex(tab => tab.id === activeId)) })); } catch { /* Keep the live browser if preferences cannot be saved. */ }
    }, [tabs, activeId, scope]);
    const [panel, setPanel] = useState<ChromePanel>(null);
    const [bookmarks, setBookmarks] = useState<BookmarkItem[]>(() => loadBookmarks(scope, embedded));
    useEffect(() => {
        let alive = true;
        let ticket = 0;
        const pull = () => {
            const current = ++ticket;
            void alignBrowserBookmarks(scope, embedded).then((items) => {
                if (alive && current === ticket && items) setBookmarks(items);
            });
        };
        pull();
        window.addEventListener(CACHE_DIRECTORY_READY_EVENT, pull);
        return () => {
            alive = false;
            window.removeEventListener(CACHE_DIRECTORY_READY_EVENT, pull);
        };
    }, [scope, embedded]);
    const [bmEdit, setBmEdit] = useState(false);
    const [bmPick, setBmPick] = useState<string[]>([]);
    const [zoom, setZoom] = useState(1);
    const [deviceMenu, setDeviceMenu] = useState(false);
    const [annotating, setAnnotating] = useState(false);
    const [groups, setGroups] = useState(() => pickInspirationGroups(1));
    const rootRef = useRef<HTMLElement>(null);
    const contentRef = useRef<HTMLDivElement>(null);
    const phoneScreenRef = useRef<HTMLDivElement>(null);
    const tabListRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLInputElement>(null);
    const sessionRef = useRef<ReturnType<typeof createWorkspaceBrowserSession> | null>(null);
    const cleanupRef = useRef<Promise<unknown>>(Promise.resolve());
    const boundsFrame = useRef(0);
    const tabsRef = useRef(tabs);
    const activeIdRef = useRef(activeId);
    const openUrlRef = useRef<(id: string, raw: string, title?: string, activate?: boolean, recover?: boolean) => Promise<string | void>>(async () => {});
    const updateTabs = (update: (current: BrowserTab[]) => BrowserTab[]) => {
        const next = update(tabsRef.current);
        if (next === tabsRef.current) return;
        tabsRef.current = next;
        setTabs(next);
    };
    const activateTab = (id: string) => {
        activeIdRef.current = id;
        setActiveId(id);
    };

    const tab = tabs.find((item) => item.id === activeId) ?? tabs[0];
    const native = browserBridge.native;
    const home = !tab?.url;

    useEffect(() => subscribeStudioShell(() => setStudioView(getStudioView())), []);

    useLayoutEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        if (active) {
            root.removeAttribute('inert');
            root.removeAttribute('aria-hidden');
            return;
        }
        // 切回画布时切换按钮仍可能握着焦点；先 blur 再隐藏，避免 Chrome 拦截 aria-hidden
        releaseFocusInside(root);
        root.setAttribute('inert', '');
        root.setAttribute('aria-hidden', 'true');
    }, [active]);

    useEffect(() => {
        const previousCleanup = cleanupRef.current;
        const session = createWorkspaceBrowserSession({
            ...browserBridge,
            reset: async () => { await previousCleanup; await browserBridge.reset(); },
        });
        sessionRef.current = session;
        updateTabs(current => current.map(item => ({ ...item, created: false })));
        return () => {
            sessionRef.current = null;
            cleanupRef.current = session.dispose();
        };
    }, [browserBridge]);

    useEffect(() => {
        if (!native) return;
        let unlisten: (() => void) | undefined;
        let cancelled = false;
        void browserBridge.onStateChanged((state) => {
            if (cancelled) return;
            updateTabs((prev) => {
                let changed = false;
                const next = prev.map((item) => {
                    if (item.id !== state.id) return item;
                    if ((!state.url || isBlankWorkspaceBrowserUrl(state.url)) && !item.url) return item;
                    const title = state.title && !/^https?:/i.test(state.title) && !isBlankWorkspaceBrowserUrl(state.title)
                        ? state.title
                        : item.title;
                    const url = /^https?:\/\//i.test(state.url) ? state.url : item.url;
                    const status = state.status || item.status;
                    if (title === item.title && url === item.url && status === item.status) return item;
                    changed = true;
                    return { ...item, title, url, input: url !== item.url ? url : item.input, status };
                });
                return changed ? next : prev;
            });
        }).then((off) => { if (cancelled) off(); else unlisten = off; }).catch(console.warn);
        return () => { cancelled = true; unlisten?.(); };
    }, [native, browserBridge]);

    useEffect(() => {
        if (!native) return;
        let unlisten: (() => void) | undefined;
        let cancelled = false;
        void browserBridge.onOpenTab((url) => {
            if (cancelled) return;
            const parsed = normalizeWorkspaceBrowserInput(url);
            if (parsed.kind === 'empty' || isBlankWorkspaceBrowserUrl(parsed.url)) return;
            const current = tabsRef.current.find((item) => item.id === activeIdRef.current);
            if (current && !current.url) {
                void openUrlRef.current(current.id, parsed.url);
                return;
            }
            const next = emptyTab();
            updateTabs((prev) => [...prev, next]);
            activateTab(next.id);
            void openUrlRef.current(next.id, parsed.url);
        }).then((off) => { if (cancelled) off(); else unlisten = off; }).catch(console.warn);
        return () => { cancelled = true; unlisten?.(); };
    }, [native, browserBridge]);

    const syncBounds = useCallback(() => {
        const current = tabsRef.current.find((item) => item.id === activeIdRef.current);
        const id = current?.created && !current.fallback && current.url && current.status !== 'error' ? current.id : null;
        const host = current?.device === 'mobile' ? phoneScreenRef.current : contentRef.current;
        const covered = occluded || hasWorkspaceBrowserOverlay(document);
        const rect = !covered && id ? boundsOf(host) : null;
        if (rect && host) rect.punch = chromePunch(host);
        const session = sessionRef.current;
        void session?.present({ id, bounds: rect, occluded: covered }).catch(error => {
            if (sessionRef.current !== session || !id) return;
            console.warn('[workspace-browser] present', error);
            patchTab(id, { status: 'error' });
        });
    }, [occluded]);

    useEffect(() => {
        const schedule = () => {
            if (boundsFrame.current) return;
            boundsFrame.current = requestAnimationFrame(() => {
                boundsFrame.current = 0;
                syncBounds();
            });
        };
        const ro = new ResizeObserver(schedule);
        const stopOverlays = watchWorkspaceBrowserOverlays(document, schedule);
        if (contentRef.current) ro.observe(contentRef.current);
        if (phoneScreenRef.current) ro.observe(phoneScreenRef.current);
        const sidebar = document.querySelector('.studio-sidebar');
        if (sidebar) ro.observe(sidebar);
        const root = document.querySelector('.studio-root');
        const slot = document.querySelector('.studio-sidebar-slot');
        const mo = new MutationObserver(schedule);
        if (root) mo.observe(root, { attributes: true, attributeFilter: ['class'] });
        if (slot) mo.observe(slot, { attributes: true, subtree: true, attributeFilter: ['class', 'data-sidebar-menu-open', 'data-project-menu-open', 'data-canvas-menu-open'] });
        window.addEventListener('resize', schedule);
        schedule();
        return () => {
            ro.disconnect();
            stopOverlays();
            mo.disconnect();
            window.removeEventListener('resize', schedule);
            cancelAnimationFrame(boundsFrame.current);
            boundsFrame.current = 0;
        };
    }, [syncBounds, activeId, tab?.created, tab?.fallback, tab?.device, tab?.status, Boolean(tab?.url)]);

    useLayoutEffect(() => {
        syncBounds();
    }, [panel, deviceMenu, tab?.status, syncBounds]);

    useEffect(() => {
        if (!active || !tab?.url || tab.status !== 'loading') return;
        const { id, navigation } = tab;
        const timer = window.setTimeout(() => {
            const current = tabsRef.current.find(item => item.id === id);
            if (current?.navigation === navigation && current.status === 'loading') patchTab(id, { status: 'slow' });
        }, 30000);
        return () => window.clearTimeout(timer);
    }, [active, tab?.id, tab?.navigation, tab?.url, tab?.status]);

    useEffect(() => {
        if (!active) return;
        const onKey = (e: KeyboardEvent) => {
            if (embedded && !rootRef.current?.contains(document.activeElement)) return;
            if (!(e.ctrlKey || e.metaKey)) return;
            if (e.key.toLowerCase() === 't') {
                e.preventDefault();
                addTab();
            }
            if (e.key.toLowerCase() === 'l') {
                e.preventDefault();
                inputRef.current?.focus();
                inputRef.current?.select();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [active, embedded]);

    const patchTab = (id: string, patch: Partial<BrowserTab>) => {
        updateTabs((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    };

    const openUrl = async (id: string, raw: string, title?: string, activate = true, recover = true): Promise<string | void> => {
        const parsed = normalizeWorkspaceBrowserInput(raw);
        if (parsed.kind === 'empty') return;
        const previous = tabsRef.current.find(item => item.id === id);
        if (!previous) return;
        const navigation = previous.navigation + 1;
        const nextTitle = title || (parsed.kind === 'search' ? raw.trim() : parsed.url.replace(/^https?:\/\//, '').split('/')[0]);
        patchTab(id, { url: parsed.url, input: parsed.url, title: nextTitle, status: 'loading', fallback: !native, navigation });
        if (activate) activateTab(id);
        if (!native) {
            return id;
        }
        const rect = boundsOf(contentRef.current) ?? { x: 0, y: 80, width: 800, height: 600 };
        const session = sessionRef.current;
        const isCurrent = () => sessionRef.current === session && tabsRef.current.some(item => item.id === id && item.navigation === navigation);
        try {
            if (previous.status === 'error') await session?.close(id);
            if (!isCurrent()) return;
            const live = await session?.navigate(id, parsed.url, rect);
            if (!live || !isCurrent()) return;
            patchTab(id, { created: true, fallback: false });
            return id;
        } catch (error) {
            if (!isCurrent()) return;
            console.warn('[workspace-browser]', error);
            await session?.close(id).catch(console.warn);
            if (!isCurrent()) return;
            if (recover && /belongs to another|tab not created|tab was closed|标签.*会话/.test(String(error))) {
                // Recover with a fresh native occurrence; never take over a foreign session's view.
                const nextId = nextTabId();
                updateTabs(current => current.map(item => item.id === id ? { ...item, id: nextId, created: false } : item));
                if (activeIdRef.current === id) activateTab(nextId);
                return openUrlRef.current(nextId, parsed.url, nextTitle, false, false);
            }
            patchTab(id, { created: false, status: 'error', fallback: false });
        }
    };
    openUrlRef.current = openUrl;
    useEffect(() => {
        if (!native || !active) return;
        return registerBrowserAgent(scope, async (args, signal) => {
            signal?.throwIfAborted();
            if (args.action === 'tabs') return { tabs: tabsRef.current.map(({ id, title, url, status }) => ({ id, title, url, status })), activeId: activeIdRef.current };
            let current = tabsRef.current.find(tab => tab.id === (args.tabId || activeIdRef.current));
            if (args.action === 'open') {
                const url = new URL(String(args.url || ''));
                if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('仅支持不含账号密码的 HTTP(S) 地址');
                if (args.tabId && !current) throw new Error('标签不属于当前会话');
                if (!args.tabId) { current = emptyTab(); updateTabs(tabs => [...tabs, current!]); }
                const openedId = await openUrlRef.current(current!.id, url.href);
                current = tabsRef.current.find(tab => tab.id === openedId);
                if (!current?.created) throw new Error('浏览器未能打开网页');
                const page = await readOpenedBrowserPage(
                    () => browserBridge.evaluate(current!.id, browserActionScript({ action: 'snapshot' })),
                    ms => waitBrowser(ms, signal),
                    signal,
                );
                const text = typeof page.text === 'string' ? page.text.trim() : '';
                return {
                    tabId: current.id,
                    url: typeof page.url === 'string' ? page.url : url.href,
                    title: page.title,
                    text,
                    controls: page.controls,
                    read: text.length > 0,
                    note: text ? '已打开，正文已读回本地。' : '网页已打开，正文还是空的。',
                };
            }
            if (args.action === 'close' && current) {
                await sessionRef.current?.close(current.id);
                const remaining = tabsRef.current.filter(tab => tab.id !== current!.id);
                if (!remaining.length) remaining.push(emptyTab());
                updateTabs(() => remaining);
                if (activeIdRef.current === current.id) activateTab(remaining[0].id);
                return { tabId: current.id, closed: true };
            }
            if (!current?.created) throw new Error('请先打开当前会话中的网页');
            if (args.action === 'wait') { await waitBrowser(Math.min(5000, Math.max(0, Number(args.milliseconds) || 1000)), signal); return { tabId: current.id, status: tabsRef.current.find(tab => tab.id === current!.id)?.status }; }
            if (args.action === 'screenshot') return { tabId: current.id, image: await browserBridge.screenshot(current.id) };
            if (args.action === 'press') {
                if (!args.key) throw new Error('请填写按键');
                await browserBridge.evaluate(current.id, browserActionScript(args));
                signal?.throwIfAborted();
                await browserBridge.press(current.id, args.key);
                return { tabId: current.id, ok: true, note: '按键已发出，请重新读取快照确认；不会自动重放。' };
            }
            if (!['snapshot', 'click', 'fill', 'scroll', 'console', 'network'].includes(args.action)) throw new Error('未知浏览器操作');
            return { tabId: current.id, ...await browserBridge.evaluate(current.id, browserActionScript(args)) };
        });
    }, [scope, native, active, browserBridge]);

    useEffect(() => {
        for (const tab of tabsRef.current) if (tab.url && !(initialUrl && tab.id === activeIdRef.current)) void openUrlRef.current(tab.id, tab.url, tab.title, false);
    }, [browserBridge]);
    useEffect(() => {
        if (initialUrl) void openUrlRef.current(activeIdRef.current, initialUrl);
    }, [initialUrl, requestId, browserBridge]);

    const addTab = () => {
        const next = emptyTab();
        updateTabs((current) => [...current, next]);
        activateTab(next.id);
        requestAnimationFrame(() => inputRef.current?.focus());
    };

    const closeTab = (id: string) => {
        const current = tabsRef.current;
        const index = current.findIndex((item) => item.id === id);
        if (index < 0) return;
        const remaining = current.filter((item) => item.id !== id);
        if (!remaining.length) remaining.push(emptyTab());
        updateTabs(() => remaining);
        if (activeIdRef.current === id) activateTab(remaining[Math.min(index, remaining.length - 1)].id);
        void sessionRef.current?.close(id).catch((error) => {
            console.warn('[workspace-browser] close', error);
            toastError('网页关闭失败，请重试');
        });
    };

    const selectTab = (id: string) => {
        if (id === activeIdRef.current) return;
        activateTab(id);
        setPanel(null);
        setDeviceMenu(false);
    };

    const openExternal = async () => {
        if (!tab?.url) return;
        try {
            const { openUrl: open } = await import('@tauri-apps/plugin-opener');
            await open(tab.url);
        } catch {
            window.open(tab.url, '_blank', 'noopener');
        }
        setPanel(null);
    };

    const bookmarked = Boolean(tab?.url && bookmarks.some((item) => item.url === tab.url));

    const toggleBookmark = () => {
        if (!tab?.url) return;
        setBookmarks((prev) => {
            const next = bookmarked
                ? prev.filter((item) => item.url !== tab.url)
                : [{ url: tab.url, title: tab.title || tab.url }, ...prev.filter((item) => item.url !== tab.url)];
            saveBookmarks(next, scope, embedded);
            return next;
        });
        toastSuccess(bookmarked ? '已移除书签' : '已加入书签');
    };

    const changeZoom = (next: number) => {
        const factor = Math.min(2, Math.max(0.5, Math.round(next * 10) / 10));
        setZoom(factor);
        if (tab?.created && !tab.fallback) void browserBridge.setZoom(tab.id, factor);
        if (tab?.fallback) {
            const frame = contentRef.current?.querySelector('iframe') as HTMLIFrameElement | null;
            if (frame) {
                frame.style.transformOrigin = '0 0';
                frame.style.transform = `scale(${factor})`;
                frame.style.width = `${100 / factor}%`;
                frame.style.height = `${100 / factor}%`;
            }
        }
    };

    const takeScreenshot = async () => {
        if (!tab?.url || !tab.created || tab.fallback) {
            toastError('当前页无法截图');
            return;
        }
        try {
            await browserBridge.eval(tab.id, SHOT_FLASH).catch(() => undefined);
            const dataUrl = await browserBridge.screenshot(tab.id);
            if (!dataUrl) throw new Error('empty');
            await sendWorkspaceBrowserImagesToCanvas([dataUrl]);
            goWorkspaceCanvas();
            toastSuccess('已发送到画布');
        } catch {
            toastError('截图失败');
        }
    };

    const toggleAnnotate = async () => {
        const next = !annotating;
        setAnnotating(next);
        if (tab?.created && !tab.fallback) {
            await browserBridge.eval(tab.id, next ? ANNOTATE_ON : ANNOTATE_OFF).catch(() => undefined);
        }
        toastSuccess(next ? '批注模式已开启' : '已退出批注模式');
    };

    const applyDevice = (mode: DeviceMode) => {
        const id = activeIdRef.current;
        const current = tabsRef.current.find((item) => item.id === id);
        patchTab(id, { device: mode });
        setDeviceMenu(false);
        if (mode === 'mobile' && !current?.url) {
            toastSuccess('打开网页后生效');
            return;
        }
        toastSuccess(mode === 'mobile' ? '设备预览：移动端' : mode === 'desktop' ? '设备预览：桌面端' : '设备预览：自适应');
    };

    const importChromeBookmarks = async () => {
        try {
            const imported = await browserBridge.importChromeBookmarks();
            setBookmarks((prev) => {
                const next = [
                    ...imported.filter((item) => item?.url),
                    ...prev.filter((item) => !imported.some((row) => row.url === item.url)),
                ];
                saveBookmarks(next, scope, embedded);
                return next.slice(0, 200);
            });
            setPanel('bookmarks');
            toastSuccess(`已导入 ${imported.length} 条 Chrome 书签`);
        } catch (error) {
            const message = typeof error === 'string'
                ? error
                : (error as { message?: string })?.message;
            toastError(message || '未找到本机 Chrome 书签');
        }
    };

    const importChrome = () => {
        setPanel(null);
        toastError('Chrome Cookie 受系统加密保护，无法直接导入。书签可以导入。');
    };

    const openDownloadsFolder = async () => {
        try {
            const { downloadDir } = await import('@tauri-apps/api/path');
            const { openPath } = await import('@tauri-apps/plugin-opener');
            await openPath(await downloadDir());
        } catch {
            /* ignore */
        }
        setPanel(null);
    };

    useEffect(() => {
        if (panel !== 'bookmarks') {
            setBmEdit(false);
            setBmPick([]);
        }
    }, [panel]);

    const togglePanel = (next: ChromePanel) => {
        setDeviceMenu(false);
        setPanel((cur) => (cur === next ? null : next));
    };

    useEffect(() => {
        if (!panel && !deviceMenu) return;
        const onDoc = (e: MouseEvent) => {
            const node = e.target as HTMLElement | null;
            if (deviceMenu && !node?.closest('.wsb-device')) setDeviceMenu(false);
            if (panel && !node?.closest('[data-wsb-chrome]')) setPanel(null);
        };
        const onBlur = () => {
            setPanel(null);
            setDeviceMenu(false);
        };
        document.addEventListener('mousedown', onDoc);
        window.addEventListener('blur', onBlur);
        return () => {
            document.removeEventListener('mousedown', onDoc);
            window.removeEventListener('blur', onBlur);
        };
    }, [panel, deviceMenu]);

    useEffect(() => {
        const el = tabListRef.current?.querySelector('.wsb-tab.is-active');
        el?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }, [activeId, tabs.length]);

    useEffect(() => {
        const node = tabListRef.current;
        if (!node) return;
        const onWheel = (event: WheelEvent) => {
            if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
            if (node.scrollWidth <= node.clientWidth) return;
            node.scrollLeft += event.deltaY;
            event.preventDefault();
        };
        node.addEventListener('wheel', onWheel, { passive: false });
        return () => node.removeEventListener('wheel', onWheel);
    }, [tabs.length]);
    const showIframe = Boolean(tab?.url) && !native;
    const iframe = showIframe ? <iframe key={`${tab.id}:${tab.navigation}`} className="wsb-iframe" title={tab.title} src={tab.url}
        onLoad={() => patchTab(tab.id, { status: 'complete' })} onError={() => patchTab(tab.id, { status: 'error' })} /> : null;
    const navigateHistory = async (direction: 'back' | 'forward') => {
        if (!tab?.created || tab.status === 'error') return;
        try { await browserBridge[direction](tab.id); }
        catch { patchTab(tab.id, { status: 'error' }); }
    };
    const reloadTab = async () => {
        if (!tab?.url) return;
        if (!native || !tab.created || tab.status === 'error' || tab.status === 'slow') {
            await openUrl(tab.id, tab.url, tab.title);
            return;
        }
        patchTab(tab.id, { status: 'loading', navigation: tab.navigation + 1 });
        try { await browserBridge.reload(tab.id); }
        catch { patchTab(tab.id, { status: 'error' }); }
    };
    const phonePreview = tab?.device === 'mobile' && Boolean(tab?.url);
    const device = tab?.device ?? 'adaptive';

    const showBar = !home || embedded;
    const utilityButtons = (
        <>
            <button type="button" className={`wsb-icon-btn${panel === 'downloads' ? ' is-active' : ''}`} data-tip={tUi("下载（0 项进行中）")} aria-label={tUi("下载内容")} onClick={() => togglePanel('downloads')}>
                <Download {...ICON} />
            </button>
            <button type="button" className={`wsb-icon-btn${panel === 'menu' ? ' is-active' : ''}`} data-tip={tUi("更多")} aria-label={tUi("更多")} onClick={() => togglePanel('menu')}>
                <MoreHorizontal {...ICON} />
            </button>
        </>
    );

    return (
        <section ref={rootRef} aria-label={embedded ? tUi("会话浏览器") : undefined} className={`workspace-browser${embedded ? ' is-embedded' : ''}${home ? ' is-home' : ''}${active ? ' is-active' : ''}${isDark ? '' : ' is-light'}`}>
            <header className="wsb-header">
                <div className="wsb-tabs">
                    {!embedded && (
                        <>
                            <WorkspaceSwitcher
                                isDark={isDark}
                                canvasTitle={studioBrowserReturnTitle() ?? undefined}
                                onCanvasClick={() => {
                                    if (studioBrowserHasReturn()) returnStudioOriginFromBrowser();
                                    else goWorkspaceCanvas();
                                }}
                            />
                            <span className="wsb-divider" aria-hidden />
                        </>
                    )}
                    <div className="wsb-tab-strip">
                        <div className="wsb-tab-list" ref={tabListRef}>
                            {tabs.map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    className={`wsb-tab${item.id === activeId ? ' is-active' : ''}`}
                                    onClick={() => void selectTab(item.id)}
                                >
                                    {item.url ? (
                                        <span className="wsb-favicon wsb-mark" aria-hidden>{siteMark(item.title, item.url)}</span>
                                    ) : (
                                        <Globe size={12} strokeWidth={1.75} className="wsb-tab-globe" aria-hidden />
                                    )}
                                    <span className="wsb-tab-title">{item.title || tUi("新标签页")}</span>
                                    <span
                                        className="wsb-tab-close"
                                        role="button"
                                        tabIndex={0}
                                        aria-label={tUi("关闭 {0}", item.title || '新标签页')}
                                        onKeyDown={(event) => {
                                            if (event.key !== 'Enter' && event.key !== ' ') return;
                                            event.preventDefault();
                                            event.stopPropagation();
                                            closeTab(item.id);
                                        }}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            void closeTab(item.id);
                                        }}
                                    >
                                        <X size={11} strokeWidth={2} />
                                    </span>
                                </button>
                            ))}
                        </div>
                        <button type="button" className="wsb-icon-btn wsb-tab-add" title={tUi("新标签页")} aria-label={tUi("新标签页")} onClick={addTab}><Plus {...ICON} /></button>
                    </div>
                    {!showBar && (
                        <div className="wsb-bar-actions wsb-tabs-actions" data-wsb-chrome>
                            {utilityButtons}
                        </div>
                    )}
                </div>
                {showBar && (
                    <div className="wsb-bar" data-wsb-chrome>
                        <div className="wsb-nav-group">
                            <button type="button" className="wsb-icon-btn" title={tUi("后退")} disabled={!native || !tab?.created || tab.status === 'error'} onClick={() => void navigateHistory('back')}><ArrowLeft {...ICON} /></button>
                            <button type="button" className="wsb-icon-btn" title={tUi("前进")} disabled={!native || !tab?.created || tab.status === 'error'} onClick={() => void navigateHistory('forward')}><ArrowRight {...ICON} /></button>
                            <button type="button" className="wsb-icon-btn" title={tUi("刷新")} disabled={!tab?.url} onClick={() => void reloadTab()}><RotateCw {...ICON} /></button>
                        </div>
                        <label className="wsb-url">
                            <Search size={13} strokeWidth={1.75} className="wsb-url-icon" aria-hidden />
                            <input
                                ref={inputRef}
                                value={tab?.input ?? ''}
                                placeholder={tUi("搜索一下或输入链接")}
                                spellCheck={false}
                                onChange={(e) => tab && patchTab(tab.id, { input: e.target.value })}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' && tab) void openUrl(tab.id, tab.input);
                                }}
                            />
                        </label>
                        <div className="wsb-bar-actions" data-wsb-chrome>
                            <button type="button" className={`wsb-icon-btn${bookmarked ? ' is-active' : ''}`} data-tip={bookmarked ? tUi("取消书签") : tUi("添加到书签")} aria-label={bookmarked ? tUi("取消书签") : tUi("添加到书签")} disabled={!tab?.url} onClick={toggleBookmark}>
                                <Bookmark {...ICON} fill={bookmarked ? 'currentColor' : 'none'} />
                            </button>
                            <button type="button" className="wsb-icon-btn" data-tip={tUi("截图")} aria-label={tUi("截图")} disabled={!tab?.url} onClick={() => void takeScreenshot()}>
                                <Camera {...ICON} />
                            </button>
                            <button type="button" className={`wsb-icon-btn${annotating ? ' is-active' : ''}`} data-tip={tUi("批注")} aria-label={tUi("批注")} disabled={!tab?.url} onClick={() => void toggleAnnotate()}>
                                <MessageSquarePlus {...ICON} />
                            </button>
                            <span className="wsb-divider" aria-hidden />
                            {utilityButtons}
                        </div>
                    </div>
                )}
            {panel === 'menu' ? (
                <div className="wsb-menu" data-wsb-chrome data-wsb-overlay>
                    <button type="button" className="wsb-menu-item" onClick={() => void openExternal()} disabled={!tab?.url}>{tUi("在外部浏览器打开")}</button>
                    <div className="wsb-menu-row">
                        <span>{tUi("缩放")}</span>
                        <div className="wsb-zoom-ctl">
                            <button type="button" onClick={() => changeZoom(zoom - 0.1)}><Minus size={13} /></button>
                            <em>{Math.round(zoom * 100)}%</em>
                            <button type="button" onClick={() => changeZoom(zoom + 0.1)}><Plus size={13} /></button>
                            <button type="button" title={tUi("重置")} onClick={() => changeZoom(1)}><RotateCw size={13} /></button>
                        </div>
                    </div>
                    <div className="wsb-menu-row">
                        <span>{tUi("设备预览")}</span>
                        <div className="wsb-device">
                            <button
                                type="button"
                                className={`node-dropdown-button wsb-device-btn${deviceMenu ? ' is-open' : ''}`}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    setDeviceMenu((open) => !open);
                                }}
                            >
                                <span>{tUi(DEVICE_OPTIONS.find((item) => item.id === device)?.label)}</span>
                                <ChevronDown size={12} />
                            </button>
                            {deviceMenu ? (
                                <div className={`node-dropdown-menu wsb-device-menu${isDark ? ' is-dark' : ''}`} data-wsb-overlay>
                                    {DEVICE_OPTIONS.map((item) => (
                                        <button
                                            key={item.id}
                                            type="button"
                                            className={device === item.id ? 'is-active' : ''}
                                            onClick={() => applyDevice(item.id)}
                                        >
                                            {tUi(item.label)}
                                        </button>
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    </div>
                    <button type="button" className="wsb-menu-item" onClick={() => void importChromeBookmarks()}>{tUi("从 Chrome 导入书签")}</button>
                    <button type="button" className="wsb-menu-item" onClick={importChrome}>{tUi("从 Chrome 导入 Cookie")}</button>
                    <button type="button" className="wsb-menu-item" onClick={() => togglePanel('bookmarks')}>
                        {tUi("书签")}<ChevronRight size={14} />
                    </button>
                    <button
                        type="button"
                        className="wsb-menu-item"
                        disabled={!tab?.created || tab.fallback}
                        onClick={async () => {
                            try { if (tab?.created) await browserBridge.clearData(tab.id); setPanel(null); toastSuccess('已清除 Cookie'); }
                            catch (error) { toastError(`清除失败：${String(error)}`); }
                        }}
                    >
                        {tUi("清除 Cookie")}</button>
                    <button
                        type="button"
                        className="wsb-menu-item"
                        disabled={!tab?.created || tab.fallback}
                        onClick={async () => {
                            try { if (tab?.created) await browserBridge.clearCache(tab.id); setPanel(null); toastSuccess('已清除缓存'); }
                            catch (error) { toastError(`清除失败：${String(error)}`); }
                        }}
                    >
                        {tUi("清除缓存")}</button>
                </div>
            ) : null}
            {panel === 'downloads' ? (
                <div className="wsb-panel" data-wsb-chrome data-wsb-overlay>
                    <div className="wsb-panel-head">
                        <span>{tUi("下载内容")}</span>
                        <button type="button" className="wsb-icon-btn" title={tUi("打开下载文件夹")} onClick={() => void openDownloadsFolder()}><Download size={14} /></button>
                        <button type="button" className="wsb-icon-btn" title={tUi("关闭")} onClick={() => setPanel(null)}><X size={14} /></button>
                    </div>
                    <div className="wsb-panel-empty">{tUi("暂无下载")}</div>
                </div>
            ) : null}
            {panel === 'bookmarks' ? (
                <div className="wsb-panel" data-wsb-chrome data-wsb-overlay>
                    <div className="wsb-panel-head">
                        <span>{bmEdit ? tUi("已选 {0}", bmPick.length) : tUi("书签")}</span>
                        {bookmarks.length > 0 ? (
                            <button
                                type="button"
                                className="wsb-icon-btn"
                                title={bmEdit ? tUi("完成") : tUi("批量删除")}
                                onClick={() => {
                                    setBmEdit((open) => !open);
                                    setBmPick([]);
                                }}
                            >
                                {bmEdit ? tUi("完成") : tUi("选择")}
                            </button>
                        ) : null}
                        <button type="button" className="wsb-icon-btn" title={tUi("关闭")} onClick={() => setPanel(null)}><X size={14} /></button>
                    </div>
                    {bookmarks.length === 0 ? (
                        <div className="wsb-panel-empty">{tUi("暂无书签")}</div>
                    ) : (
                        <>
                            <div className="wsb-panel-list">
                                {bookmarks.map((item) => {
                                    const picked = bmPick.includes(item.url);
                                    return (
                                        <button
                                            key={item.url}
                                            type="button"
                                            className={picked ? 'is-picked' : ''}
                                            onClick={() => {
                                                if (bmEdit) {
                                                    setBmPick((prev) => picked ? prev.filter((url) => url !== item.url) : [...prev, item.url]);
                                                    return;
                                                }
                                                if (tab) void openUrl(tab.id, item.url, item.title);
                                                setPanel(null);
                                            }}
                                        >
                                            {bmEdit ? <i className={`wsb-check${picked ? ' is-on' : ''}`} /> : (
                                                <span className="wsb-favicon wsb-mark" aria-hidden>{siteMark(item.title, item.url)}</span>
                                            )}
                                            <span>{item.title || item.url}</span>
                                        </button>
                                    );
                                })}
                            </div>
                            {bmEdit ? (
                                <div className="wsb-panel-actions">
                                    <button
                                        type="button"
                                        onClick={() => setBmPick(bmPick.length === bookmarks.length ? [] : bookmarks.map((item) => item.url))}
                                    >
                                        {bmPick.length === bookmarks.length ? tUi("取消全选") : tUi("全选")}
                                    </button>
                                    <button
                                        type="button"
                                        className="is-danger"
                                        disabled={bmPick.length === 0}
                                        onClick={() => {
                                            const drop = new Set(bmPick);
                                            setBookmarks((prev) => {
                                                const next = prev.filter((item) => !drop.has(item.url));
                                                saveBookmarks(next, scope, embedded);
                                                return next;
                                            });
                                            setBmPick([]);
                                            toastSuccess(`已删除 ${bmPick.length} 条书签`);
                                            if (bmPick.length >= bookmarks.length) setBmEdit(false);
                                        }}
                                    >
                                        <Trash2 size={13} />{tUi(" 删除")}</button>
                                </div>
                            ) : null}
                        </>
                    )}
                </div>
            ) : null}
            </header>
            <div className={`wsb-content${phonePreview ? ' is-mobile' : ''}`} ref={contentRef}>
                {tab?.url && (tab.status === 'error' || tab.status === 'slow' || showIframe) ? (
                    <div className="wsb-error" role={tab.status === 'error' ? 'alert' : 'status'} data-wsb-overlay>
                        <span>{tUi(tab.status === 'error' ? '浏览器未能打开网页。' : tab.status === 'slow' ? '网页加载时间较长，可以重试或使用外部浏览器。' : '部分网站不允许内嵌访问。若页面空白，请用外部浏览器打开。')}</span>
                        <div className="wsb-error-actions">
                            <button type="button" className="is-primary" onClick={() => void reloadTab()}>{tUi("重试")}</button>
                            <button type="button" onClick={() => void openExternal()}>{tUi("外部打开")}</button>
                        </div>
                    </div>
                ) : null}
                {tab?.status === 'loading' && tab.url ? <div className="wsb-progress" /> : null}
                {home && active ? (
                    <WorkspaceBrowserHome
                        isDark={isDark}
                        groups={groups}
                        bookmarks={bookmarks}
                        showSearch={!showBar}
                        inputRef={!showBar ? inputRef : undefined}
                        query={tab?.input ?? ''}
                        onQueryChange={(value) => tab && patchTab(tab.id, { input: value })}
                        onSubmit={() => tab && void openUrl(tab.id, tab.input)}
                        onShuffle={() => setGroups(pickInspirationGroups(1))}
                        onOpen={(url, title) => tab && void openUrl(tab.id, url, title)}
                    />
                ) : null}
                {phonePreview ? (
                    <div className="wsb-phone-stage">
                        <button type="button" className="wsb-phone-exit" onClick={() => applyDevice('adaptive')}>
                            {tUi("退出移动端")}</button>
                        <div className="wsb-phone">
                            <div className="wsb-phone-screen" ref={phoneScreenRef}>
                                {iframe}
                            </div>
                        </div>
                    </div>
                ) : iframe}
            </div>
        </section>
    );
}

export const WorkspaceBrowserHost = memo(function ScopedWorkspaceBrowser(props: { isDark: boolean }) {
    useUiLanguage();
    const browserScope = useStudioShellValue('browserScope');
    const activeCanvasId = useStudioShellValue('activeCanvasId');
    const browserUrl = useStudioShellValue('browserUrl');
    const scope = browserScope || `canvas:${activeCanvasId || 'unassigned'}`;
    return <WorkspaceBrowserHostComponent key={scope} {...props} scope={scope} initialUrl={browserScope ? browserUrl : ''} />;
});
