import page from './geminiWebPage.js?raw';
import imagePage from './geminiWebImagePage.js?raw';
import musicPage from './geminiWebMusicPage.js?raw';
import { geminiMusicControls } from '../../config/geminiWebMusic';
import { getStudioActiveCanvasId } from '../studioShell/studioShellStore';
import { geminiImageSettings, geminiVideoSettings, type GeminiWebMode } from '../../config/geminiWebModels';
import { waitBrowser } from './workspaceBrowserAgent';
import { workspaceBrowserBridge } from './workspaceBrowserBridge';

const home = 'https://gemini.google.com/app';
const fileExtensions: Record<string, string> = {
    'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/x-wav': 'wav', 'video/quicktime': 'mov',
};

export function geminiAccountHome(raw?: string): string | undefined {
    if (!raw) return;
    try {
        const url = new URL(raw);
        if (url.origin !== 'https://gemini.google.com' || url.username || url.password) return;
        const account = /^\/u\/(\d+)(?:\/|$)/.exec(url.pathname);
        if (account) return url.origin + '/u/' + account[1] + '/app';
        const authuser = url.searchParams.get('authuser');
        return authuser ? home + '?' + new URLSearchParams({ authuser }) : home;
    } catch { /* A blank or incomplete address is not a Gemini tab. */ }
}

function selectedHome(scope: string) {
    let saved: { tabs?: { url?: string }[]; index?: number } | null = null;
    try { saved = JSON.parse(localStorage.getItem('workspace-browser-session:' + scope) || 'null'); } catch { /* Default account. */ }
    const tabs = Array.isArray(saved?.tabs) ? saved.tabs : [];
    const current = geminiAccountHome(tabs[saved?.index ?? 0]?.url);
    if (current) return current;
    const accounts = new Set(tabs.map(tab => geminiAccountHome(tab?.url)).filter(Boolean));
    if (accounts.size > 1) throw new Error('请在内置浏览器选中要使用的 Gemini 账号，再回到画布。');
    if (accounts.size === 1) return [...accounts][0]!;
    // Reuse an unambiguous signed-in Gemini account from another browser scope (e.g. Home or another canvas).
    const shared = new Set<string>();
    try {
        for (const key of Object.keys(localStorage).filter(k => k.startsWith('workspace-browser-session:'))) {
            const other = JSON.parse(localStorage.getItem(key) || 'null');
            for (const tab of Array.isArray(other?.tabs) ? other.tabs : []) {
                const account = geminiAccountHome(tab?.url);
                if (account) shared.add(account);
            }
        }
    } catch { /* Fall back to default home. */ }
    return shared.size === 1 ? [...shared][0] : home;
}

function isTransientEvalError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error ?? '');
    return /页面操作失败|页面没有返回可读取的结果|page evaluation timeout|Runtime\.evaluate failed|Execution context|Cannot find context/i.test(message);
}

function conversationUrl(raw: string) {
    const url = new URL(raw);
    if (!geminiAccountHome(raw) || !/^\/(?:u\/\d+\/)?app\/[a-zA-Z0-9_-]+\/?$/.test(url.pathname)) throw new Error('原 Gemini 对话地址无效。');
    const account = url.searchParams.get('authuser');
    return url.origin + url.pathname + (account ? '?' + new URLSearchParams({ authuser: account }) : '');
}

type PageCall = (action: string, args?: Record<string, unknown>) => Promise<Record<string, unknown>>;

type GeminiMusicReceipt = import('../../config/geminiWebMusic').GeminiMusicReceipt;
type GeminiDownload = (arm?: boolean, media?: 'image' | 'music' | 'video') => Promise<string | null>;
async function withGeminiTab<T>(signal: AbortSignal, freshChat: boolean, run: (call: PageCall, download: GeminiDownload, receipt: GeminiMusicReceipt) => Promise<T>, canvasScope?: string, check?: () => void, resumeTab?: string, conversation?: { url: string; prompt: string }) {
    if (!workspaceBrowserBridge.native) throw new Error('Gemini 网页渠道需要 Windows 桌面版的内置浏览器。');
    signal.throwIfAborted();
    const scope = canvasScope ?? ('canvas:' + (getStudioActiveCanvasId() || 'unassigned'));
    const bridge = workspaceBrowserBridge.scoped(scope);
    const id = resumeTab || 'wsb-gemini-job-' + crypto.randomUUID();
    const call: PageCall = async (action, args = {}) => {
        signal.throwIfAborted();
        check?.();
        const script = action.startsWith('image') ? imagePage : action.startsWith('music') ? musicPage : page;
        const reply = await bridge.evaluate(id, `(${script})(${JSON.stringify({ action, ...args })})`);
        signal.throwIfAborted();
        if (reply.error) throw new Error(String(reply.error));
        return reply;
    };
    try {
        if (resumeTab) {
            await bridge.resumeGeminiMusicTab(resumeTab);
        } else {
            const targetUrl = conversation ? conversationUrl(conversation.url) : selectedHome(scope);
            await bridge.create(id, targetUrl, { x: 64000, y: 64000, width: 1280, height: 800 });
            const startedAt = Date.now();
            const deadline = startedAt + 60_000;
            let authSince = 0;
            let reloaded = false;
            let lastStage = '';
            while (true) {
                let reply: Record<string, unknown>;
                try {
                    reply = await call('ready', { freshChat, ...(conversation && { conversation }) });
                } catch (error) {
                    if (signal.aborted || !isTransientEvalError(error) || Date.now() >= deadline) throw error;
                    await waitBrowser(350, signal);
                    continue;
                }
                if (reply.ok) break;
                const stage = typeof reply.stage === 'string' ? reply.stage : '';
                lastStage = stage;
                if (stage === 'auth-interactive' || stage === 'sign-in' || stage === 'auth-redirect') {
                    authSince ||= Date.now();
                    const limit = stage === 'auth-redirect' ? 12_000 : 3_000;
                    if (Date.now() - authSince >= limit) {
                        throw new Error('请先在 Atelier 内置浏览器登录 Gemini，再回到画布。');
                    }
                } else {
                    authSince = 0;
                }
                if (!reloaded && Date.now() - startedAt >= 20_000 && stage !== 'auth-interactive' && stage !== 'sign-in') {
                    reloaded = true;
                    if (typeof bridge.navigate === 'function') {
                        await bridge.navigate(id, targetUrl).catch(() => undefined);
                    }
                }
                if (Date.now() >= deadline) throw new Error('Gemini 加载超时，请在内置浏览器检查登录状态。');
                await waitBrowser(350, signal);
            }
        }
        return await run(call, (arm, media) => media === 'video' ? bridge.geminiVideoDownload(id, arm) : media === 'image' ? bridge.geminiImageDownload(id, arm) : bridge.geminiMusicDownload(id, arm), { scope, tabId: id });
    } finally {
        await bridge.destroy(id).catch(error => console.warn('Gemini 工作标签关闭失败', error));
    }
}

export function readGeminiWebModels(signal: AbortSignal) {
    return withGeminiTab(signal, false, async call => (await call('catalog')).models as Partial<Record<GeminiWebMode, boolean>>);
}

type GeminiDraft = {
    prompt: string; signal: AbortSignal; references: () => Promise<Blob[]>; onStatus: (text: string) => void;
};

async function sendGeminiDraft(call: PageCall, { prompt, signal, references, onStatus }: GeminiDraft) {
    for (let i = 0; i < prompt.length; i += 8192) await call('prompt', { data: prompt.slice(i, i + 8192) });
    const files = await references();
    if (files.length) onStatus('正在上传 Gemini 参考素材…');
    for (const [index, file] of files.entries()) {
        if (!file?.size || !/^(image|video|audio)\//.test(file.type)) throw new Error(`参考素材 ${index + 1} 格式无法识别。`);
        for (let offset = 0; offset < file.size; offset += 48 * 1024) {
            const bytes = new Uint8Array(await file.slice(offset, offset + 48 * 1024).arrayBuffer());
            await call('chunk', { data: btoa(String.fromCharCode(...bytes)) });
        }
        const mime = file.type.split(';')[0];
        const extension = fileExtensions[mime] || mime.split('/')[1].split('+')[0];
        await call('file', { mime: file.type, name: `Atelier-${index + 1}.${extension}` });
    }
    await call('fill');
    const readyUntil = Date.now() + 120_000;
    while (!(await call('submit')).ok) {
        if (Date.now() >= readyUntil) throw new Error('Gemini 未确认草稿或附件已就绪，本次未发送。');
        await waitBrowser(400, signal);
    }
    onStatus('正在确认 Gemini 网页已收到消息…');
    let receiptUntil = Date.now() + 120_000;
    while (true) {
        const receipt = await call('receipt');
        if (receipt.ok) break;
        if (typeof receipt.notice === 'string') {
            onStatus('请在弹窗中确认 Gemini 的视频使用提醒…');
            const { ask } = await import('@tauri-apps/plugin-dialog');
            const accepted = await ask(receipt.notice, {
                title: 'Gemini 视频使用提醒', kind: 'info', okLabel: '同意并继续发送', cancelLabel: '取消发送',
            });
            if (!accepted) throw new Error('已取消本次 Gemini 视频发送。');
            await call('agreeVideoNotice', { data: receipt.notice });
            receiptUntil = Date.now() + 120_000;
            onStatus('正在确认 Gemini 网页已收到消息…');
        }
        if (Date.now() >= receiptUntil) throw new Error('未收到 Gemini 的发送回执，请在网页对话记录中核对本次消息。');
        await waitBrowser(400, signal);
    }
    onStatus('已发送，正在等待 Gemini 回复…');
}

export function generateGeminiWebText(options: GeminiDraft & {
    mode: GeminiWebMode; effort: string; onText: (text: string) => void;
}) {
    const { mode, effort, signal, onText, onStatus } = options;
    onStatus('正在连接 Gemini 网页…');
    return withGeminiTab(signal, true, async call => {
        await call('model', { mode });
        if (mode !== 'auto') await call('effort', { effort });
        await sendGeminiDraft(call, options);
        const deadline = Date.now() + 15 * 60_000;
        let previous = '';
        while (Date.now() < deadline) {
            const reply = await call('result');
            if (typeof reply.text === 'string' && reply.text) {
                if (reply.done && reply.text === previous) return reply.text;
                if (reply.text !== previous) { previous = reply.text; onText(previous); }
            }
            await waitBrowser(700, signal);
        }
        throw new Error('等待 Gemini 回复超时，请在 Gemini 网页历史中查看本次对话。');
    });
}

type GeminiVisualDraft = GeminiDraft & {
    scope: string; mode: GeminiWebMode; settings: Record<string, unknown>; check: () => void;
    conversation?: { url: string; prompt: string }; onSubmitted?: (url: string) => void;
};
export const generateGeminiWebImage = (options: GeminiVisualDraft) => generateGeminiWebVisual(options, 'image');
export const generateGeminiWebVideo = (options: GeminiVisualDraft) => generateGeminiWebVisual(options, 'video');

async function setupGeminiVisualTool(call: PageCall, format: string, signal: AbortSignal, afterModel: boolean) {
    const deadline = Date.now() + (afterModel ? 12_000 : 8_000);
    const maxAttempts = afterModel ? 8 : 6;
    let lastToolActive = false;
    let lastStage = '';
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
        const allowNoChips = lastToolActive && (attempt >= maxAttempts - 2 || Date.now() + 2_500 >= deadline);
        const reply = await call('imageSetup', allowNoChips ? { format, allowNoChips: true } : { format });
        if (reply.ok) return reply;
        if (reply.toolActive === true) lastToolActive = true;
        if (typeof reply.stage === 'string') lastStage = reply.stage;
        if (Date.now() >= deadline || attempt === maxAttempts - 1) break;
        await waitBrowser(400, signal);
    }
    if (lastToolActive) {
        return { ok: true, chipsReady: false, toolActive: true, hasRatioChip: false, hasFormatChip: false } as Record<string, unknown>;
    }
    if (lastStage === 'no-tools' || lastStage === 'no-tool-item') {
        throw new Error(`当前 Gemini 网页未显示「${format === 'video' ? '制作视频' : '制作图片'}」。`);
    }
    throw new Error('Gemini 未显示宽高比和格式选项。');
}

function generateGeminiWebVisual(options: GeminiVisualDraft, media: 'image' | 'video') {
    const { scope, mode, signal, onStatus, check } = options;
    const { ratio, format, effort } = media === 'video' ? geminiVideoSettings(options.settings) : geminiImageSettings(options.settings);
    const label = media === 'video' ? '视频' : '图片';
    onStatus('正在连接 Gemini 网页…');
    return withGeminiTab(signal, true, async (call, download) => {
        if (!options.conversation) {
            let setup = await setupGeminiVisualTool(call, format, signal, false);
            await call('model', { mode });
            if (mode !== 'auto') await call('effort', { effort });
            if (setup.chipsReady === false) {
                setup = await setupGeminiVisualTool(call, format, signal, true);
            }
            const applyVisualParam = async (action: 'imageFormat' | 'imageRatio', args: Record<string, unknown>) => {
                const first = await call(action, args);
                if (!first.needSetup) return;
                setup = await setupGeminiVisualTool(call, format, signal, true);
                if (action === 'imageFormat' && setup.hasFormatChip === false) {
                    if (format === 'gif') throw new Error('当前 Gemini 账号未提供 GIF 格式选项。');
                    return;
                }
                if (action === 'imageRatio' && setup.hasRatioChip === false && setup.toolActive === true) {
                    onStatus(`当前 Gemini 账号未显示宽高比选项，将继续制作${label}…`);
                    return;
                }
                const retry = await call(action, args);
                if (retry.needSetup) throw new Error(action === 'imageRatio' ? 'Gemini 未显示宽高比选项。' : 'Gemini 未显示格式选项。');
            };
            if (setup.hasFormatChip !== false) {
                await applyVisualParam('imageFormat', { format });
            } else if (format === 'gif') {
                throw new Error('当前 Gemini 账号未提供 GIF 格式选项。');
            }
            if (setup.hasRatioChip !== false) {
                await applyVisualParam('imageRatio', { ratio, format });
            } else if (setup.toolActive === true) {
                onStatus(`当前 Gemini 账号未显示宽高比选项，将继续制作${label}…`);
            } else {
                throw new Error('Gemini 未显示宽高比和格式选项。');
            }
            await sendGeminiDraft(call, options);
        }
        let savedConversation = !!options.conversation;
        onStatus(`Gemini 正在制作${label}…`);
        const deadline = Date.now() + 15 * 60_000;
        let textOnlySince = 0;
        while (Date.now() < deadline) {
            const image = await call('imageResult', { format });
            if (media === 'video' && !savedConversation && options.onSubmitted && typeof image.conversation === 'string') {
                options.onSubmitted(conversationUrl(image.conversation));
                savedConversation = true;
            }
            if (image.ready) {
                onStatus('正在从 Gemini 下载原文件…');
                await download(true, media);
                await call('imageDownload', { format });
                const downloadDeadline = Date.now() + 120_000;
                while (Date.now() < downloadDeadline) {
                    check();
                    signal.throwIfAborted();
                    const data = await download(false, media);
                    if (data) {
                        if (media === 'video' && !data.startsWith('data:video/mp4;')) throw new Error('Gemini 未返回 MP4 视频。');
                        if (format === 'gif' && !data.startsWith('data:image/gif;')) throw new Error('Gemini 未返回 GIF 文件。');
                        return data;
                    }
                    await waitBrowser(500, signal);
                }
                throw new Error('等待 Gemini 原文件下载超时，可在网页对话中下载。');
            }
            const reply = await call('result');
            if (!image.pending && reply.done && reply.text) {
                textOnlySince ||= Date.now();
                if (Date.now() - textOnlySince > (media === 'video' ? 90_000 : 12_000)) throw new Error('Gemini 本次仅返回文字：' + String(reply.text).slice(0, 220));
            } else textOnlySince = 0;
            await waitBrowser(1000, signal);
        }
        throw new Error(`等待 Gemini ${label}超时，可在网页的本次对话中查看。`);
    }, scope, check, undefined, options.conversation);
}

export function generateGeminiWebMusic(options: GeminiDraft & { settings: Record<string, unknown>; resume?: GeminiMusicReceipt; onSubmitted?: (receipt: GeminiMusicReceipt) => void }) {
    const { settings, signal, onStatus } = options;
    return withGeminiTab(signal, true, async (call, downloadMusic, receipt) => {
        if (!options.resume) {
            const controls = geminiMusicControls.map(({ key, label, english, options: choices }) => {
                const choice = choices.find(([value]) => value === settings[key]) || choices[0];
                return { labels: [label, english.toLowerCase()], values: choice.map(value => value.toLowerCase()) };
            });
            await call('musicSetup', { controls });
            await sendGeminiDraft(call, options);
            options.onSubmitted?.(receipt);
        }
        onStatus('Gemini 正在制作音乐…');
        const deadline = Date.now() + 15 * 60_000;
        while (Date.now() < deadline) {
            const track = await call('musicResult');
            if (track.ready) {
                onStatus('正在下载 Gemini MP3 音轨…');
                await downloadMusic(true);
                await call('musicDownload');
                const downloadDeadline = Date.now() + 120_000;
                while (Date.now() < downloadDeadline) {
                    signal.throwIfAborted();
                    const data = await downloadMusic();
                    if (data) {
                        const blob = await (await fetch(data, { signal })).blob();
                        return { blob, duration: typeof track.duration === 'number' ? track.duration : undefined };
                    }
                    await waitBrowser(500, signal);
                }
                throw new Error('Gemini 音乐已生成，等待 MP3 下载超时，可在网页对话中下载。');
            }
            await waitBrowser(1000, signal);
        }
        throw new Error('等待 Gemini 音乐超时，可在 Gemini 网页的本次对话中查看。');
    }, options.resume?.scope, undefined, options.resume?.tabId);
}
