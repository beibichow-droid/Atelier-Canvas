import page from './flowWebPage.js?raw';
import type { flowImageOptions, flowVideoOptions } from '../../config/flowWebModels';
import { waitBrowser } from './workspaceBrowserAgent';
import { workspaceBrowserBridge } from './workspaceBrowserBridge';

const matchingPrompts = new Map<string, Promise<void>>();

function imageMime(bytes: Uint8Array): string {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'image/webp';
    return 'image/png';
}

/** Empty bytes mean the download is still running. FileReader encodes off the main thread. */
export async function imageBytesToDataUrl(bytes: Uint8Array): Promise<string | null> {
    if (!bytes.length) return null;
    const blob = new Blob([bytes as unknown as BlobPart], { type: imageMime(bytes) });
    if (typeof FileReader === 'undefined') {
        let binary = '';
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return `data:${blob.type};base64,${btoa(binary)}`;
    }
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error ?? new Error('Flow 图片读取失败。'));
        reader.readAsDataURL(blob);
    });
}

export function flowProjectPath(url: string): string | undefined {
    try {
        const u = new URL(url);
        if (u.origin === 'https://flow.google.com' && /^\/project\/[\w-]+\/?$/.test(u.pathname)) return u.pathname.replace(/\/$/, '');
    } catch { /* Empty tab or address draft. */ }
}

export function selectedFlowProject(scope: string): string {
    let saved: { tabs?: { url: string }[]; index?: number } = {};
    try { saved = JSON.parse(localStorage.getItem('workspace-browser-session:' + scope) || '{}'); } catch { /* Ignore stale session. */ }
    const tabs: { url: string }[] = Array.isArray(saved.tabs) ? saved.tabs : [];
    const current = tabs[saved.index ?? 0];
    if (current && flowProjectPath(current.url)) return current.url;
    const projects = [...new Map(tabs.filter(t => flowProjectPath(t.url)).map(t => [flowProjectPath(t.url), t.url])).values()];
    if (projects.length === 1) return projects[0];
    if (projects.length > 1) throw new Error('请在内置浏览器选中要使用的 Flow 项目，再回到画布。');
    // Background generation surfaces may not own a browser tab. Only reuse an unambiguous project.
    const shared = new Map<string, string>();
    for (const key of Object.keys(localStorage).filter(k => k.startsWith('workspace-browser-session:'))) {
        try {
            for (const tab of JSON.parse(localStorage.getItem(key) || '{}').tabs || []) {
                const path = flowProjectPath(tab.url);
                if (path) shared.set(path, tab.url);
            }
        } catch { /* Ignore stale sessions. */ }
    }
    if (shared.size === 1) return [...shared.values()][0];
    throw new Error('请先在当前画布的内置浏览器登录 Flow 并打开一个项目。');
}

type Options = {
    scope: string;
    kind: 'image' | 'video';
    prompt: string;
    image?: ReturnType<typeof flowImageOptions>;
    video?: ReturnType<typeof flowVideoOptions>;
    frameSlots?: ('start' | 'end')[];
    recoverOnly?: boolean;
    receipt?: { project: string; mediaId: string; prompt: string };
    onMatched?: (receipt: { project: string; mediaId: string; prompt: string }) => void;
    references: () => Promise<Blob[]>;
    check: () => void;
    progress: (message: string) => void;
};

export async function generateInFlow({ scope, kind, prompt, image, video, frameSlots, references, check, progress, recoverOnly, receipt, onMatched }: Options): Promise<string> {
    if (!workspaceBrowserBridge.native) throw new Error('Flow 需要 Windows 桌面版的内置浏览器。');
    if (!prompt.trim()) throw new Error('请先填写 Flow 提示词。');
    const savedUrl = recoverOnly && receipt ? 'https://flow.google.com' + receipt.project : '';
    const url = savedUrl && flowProjectPath(savedUrl) === receipt?.project ? savedUrl : selectedFlowProject(scope);
    const project = flowProjectPath(url)!;
    const key = JSON.stringify([project, kind, prompt.replace(/\s+/g, ' ').trim()]);
    const previous = matchingPrompts.get(key);
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    matchingPrompts.set(key, pending);
    const job = crypto.randomUUID();
    const tabId = 'wsb-flow-job-' + job;
    const bridge = workspaceBrowserBridge.scoped(scope);
    let created = false;
    let end: (() => Promise<unknown>) | undefined;
    let submitted = false;
    try {
        check();
        progress('正在连接 Flow 项目');
        if (previous) { progress('等待同项目中的相同提示词完成'); await previous; check(); }
        created = true;
        await bridge.create(tabId, url, { x: 64000, y: 64000, width: 1280, height: 800 });
        const call = async (action: string, args: Record<string, unknown> = {}) => {
            const reply = await bridge.evaluate(tabId, `(${page})(${JSON.stringify({ job, project, kind, action, ...args })})`);
            if (reply.error) throw new Error(String(reply.error));
            return reply;
        };
        check();
        const isTransientEvalError = (error: unknown) =>
            /页面操作失败|页面没有返回可读取的结果|page evaluation timeout|Runtime\.evaluate failed|Execution context|Cannot find context/i.test(
                error instanceof Error ? error.message : String(error ?? ''),
            );
        const beginStarted = Date.now();
        const beginDeadline = beginStarted + 60_000;
        let ready = false;
        let authSince = 0;
        let redirectSince = 0;
        let reloaded = false;
        for (let i = 0; i < 240 && !ready && Date.now() < beginDeadline; i++) {
            check();
            let reply: Record<string, unknown>;
            try {
                reply = await call('begin', { recoverOnly });
            } catch (error) {
                if (!isTransientEvalError(error) || Date.now() >= beginDeadline) throw error;
                await waitBrowser(300);
                continue;
            }
            if (reply.ok === true) {
                ready = true;
                break;
            }
            const stage = typeof reply.stage === 'string' ? reply.stage : '';
            if (stage === 'auth-interactive' || stage === 'flow-signin') {
                authSince ||= Date.now();
                if (Date.now() - authSince >= 4_000) {
                    throw new Error('Flow 登录已失效，请在内置浏览器重新登录 Google 账号后重试。');
                }
            } else if (stage === 'auth-redirect') {
                authSince ||= Date.now();
                if (Date.now() - authSince >= 15_000) {
                    throw new Error('Flow 账号验证超时，请在内置浏览器检查登录状态。');
                }
            } else {
                authSince = 0;
            }
            if (stage === 'flow-redirect') {
                redirectSince ||= Date.now();
                if (!reloaded && Date.now() - redirectSince >= 8_000 && typeof bridge.navigate === 'function') {
                    reloaded = true;
                    await bridge.navigate(tabId, url).catch(() => undefined);
                } else if (Date.now() - redirectSince >= 16_000) {
                    throw new Error('Flow 项目未能打开，请在内置浏览器检查登录状态并重新打开该项目。');
                }
            } else {
                redirectSince = 0;
            }
            if (!reloaded && Date.now() - beginStarted >= 20_000 && stage !== 'auth-interactive' && stage !== 'flow-signin') {
                reloaded = true;
                if (typeof bridge.navigate === 'function') {
                    await bridge.navigate(tabId, url).catch(() => undefined);
                }
            }
            await waitBrowser(250);
        }
        if (!ready) throw new Error('Flow 项目加载超时，请在内置浏览器检查登录状态。');
        end = () => call('end');
        if (recoverOnly) {
            progress('正在核对 Flow 项目中已完成的作品');
            const savedId = receipt?.project === project && receipt.prompt === prompt ? receipt.mediaId : undefined;
            for (;;) {
                check();
                if ((await call('recover', { prompt, savedId })).ok) break;
                await waitBrowser(250);
            }
        } else {
            const modeName = kind === 'image' ? '图片模式' : '视频模式';
            progress('正在确认 Flow ' + modeName + '和生成数量');
            const settingsDeadline = Date.now() + 15_000;
            for (;;) {
                check();
                const result = await call('settings', { image, video });
                if (result.ok === true) break;
                if (Date.now() >= settingsDeadline) {
                    const directCommand = kind === 'image' ? '/image' : video?.frames ? '/animate' : '/video';
                    const missing = result.pending === 'count' ? '单次生成数量（×1）' : result.pending === 'direct-command' ? `直接生成命令（${directCommand}）` : modeName;
                    throw new Error(`Flow 网页未确认${missing}，请在内置浏览器打开该项目的生成设置，检查对应选项。`);
                }
                await waitBrowser(250);
            }
            progress('正在发送提示词和参考素材');
            const files = await references();
            for (const [i,file] of files.entries()) {
                if (!/^(image|video)\//.test(file.type) || !file.size) throw new Error('参考素材格式无法识别。');
                // Rust's workspace_browser_evaluate caps the whole script (page + JSON payload) at 100,000 bytes.
                const uploadChunk = 32 * 1024;
                for (let start=0; start<file.size; start+=uploadChunk) {
                    check();
                    const part = new Uint8Array(await file.slice(start,start+uploadChunk).arrayBuffer());
                    await call('chunk',{data:btoa(String.fromCharCode(...part))});
                }
                await call('file',{mime:file.type,name:`Flow-${job.slice(0,8)}-${i+1}.${file.type.split('/')[1].split(';')[0]}`});
            }
            check();
            await call('fill',{prompt, frameSlots: video?.frames ? frameSlots : undefined});
            const readyUntil = Date.now() + 90_000;
            for (let index=0; index<files.length; index++) {
                for (;;) {
                    check();
                    if (Date.now() >= readyUntil) throw new Error('Flow 未将参考素材加入提示框，请检查网页草稿。');
                    if ((await call('attach',{index})).ok) break;
                    await waitBrowser(600);
                }
            }
            while (!submitted) {
                check();
                if (Date.now() >= readyUntil) throw new Error('Flow 未确认提示词或参考素材，请检查网页草稿。');
                const reply = await call('submit',{prompt});
                if (reply.ok === true) {
                    check();
                    submitted = true;
                    await bridge.press(tabId, 'Enter');
                } else await waitBrowser(600);
            }
            progress('已操作 Flow 生成按钮，正在等待网页回执');
        }
        const deadline = Date.now() + 20*60_000;
        const hdVideo = video?.resolution === '1080p';
        const download = video ? (hdVideo ? '1080p' : 'original-video') : image?.size;
        let lastProgress: number | undefined;
        while (Date.now() < deadline) {
            check();
            const result = await call('result',{prompt, download});
            if (typeof result.mediaId === 'string') onMatched?.({ project, mediaId: result.mediaId, prompt });
            if (result.downloadReady === true && (image || video)) {
                if (video) await bridge.flowDownload(tabId, true, undefined, true);
                else await bridge.flowDownload(tabId, true, image?.size);
                const selection = await call('download', { download });
                if (selection.pressEnter) { check(); await bridge.press(tabId, 'Enter'); }
                progress(hdVideo ? 'Flow 正在高清处理并下载 1080p 视频' : video ? 'Flow 正在下载原始视频' : `Flow 正在下载 ${image?.size} 图片`);
                const downloadDeadline = Date.now() + (hdVideo || download === '4K' || download === '8K' ? 20 : 5) * 60_000;
                let useLegacyDownload = false;
                while (Date.now() < downloadDeadline) {
                    check();
                    // Images come back as raw bytes: an 8K original is too large for a base64 string over IPC.
                    // 若当前桌面端二进制尚未编译 workspace_browser_flow_download_bytes，则自动回退到旧版 flowDownload。
                    let data: string | null;
                    if (video) {
                        data = await bridge.flowDownload(tabId, false, undefined, true);
                    } else if (useLegacyDownload) {
                        data = await bridge.flowDownload(tabId, false, undefined, false);
                    } else {
                        try {
                            data = await imageBytesToDataUrl(await bridge.flowDownloadBytes(tabId));
                        } catch (downloadErr) {
                            const msg = downloadErr instanceof Error ? downloadErr.message : String(downloadErr);
                            if (/not allowed|Command not found/i.test(msg)) {
                                useLegacyDownload = true;
                                data = await bridge.flowDownload(tabId, false, undefined, false);
                            } else {
                                throw downloadErr;
                            }
                        }
                    }
                    if (data) {
                        if (hdVideo) {
                            const { dataUrlToBlobUrlSync } = await import('../../utils/blobSerialization');
                            const { getVideoMetadata } = await import('../../utils/image');
                            const url = dataUrlToBlobUrlSync(data);
                            try {
                                const { w, h } = await getVideoMetadata(url);
                                if (Math.min(w, h) < 1080) throw new Error(`Flow 返回了 ${w} × ${h} 视频，尚未达到 1080p。`);
                            } finally { URL.revokeObjectURL(url); }
                        }
                        return data;
                    }
                    await waitBrowser(800);
                }
                throw new Error(hdVideo ? '等待 Flow 1080p 高清视频下载超时，可稍后取回成品。' : video ? '等待 Flow 原始视频下载超时。' : `等待 Flow 的 ${image?.size} 下载超时。`);
            }
            if (typeof result.percent === 'number' && result.percent !== lastProgress) {
                lastProgress = result.percent;
                progress(`Flow 正在生成 · ${lastProgress}%`);
            }
            if (typeof result.size === 'number' && typeof result.mime === 'string') {
                const chunks: string[] = [];
                const chunkSize = 384 * 1024;
                for (let offset = 0; offset < result.size; offset += chunkSize) {
                    check();
                    const {data} = await call('read',{offset});
                    const bytes = Math.min(chunkSize, result.size - offset);
                    if (typeof data !== 'string' || data.length !== 4 * Math.ceil(bytes / 3)) {
                        throw new Error('Flow 媒体传输不完整，请在原项目中查看成品。');
                    }
                    chunks.push(data);
                }
                check();
                return `data:${result.mime};base64,${chunks.join('')}`;
            }
            await waitBrowser(1200);
        }
        throw new Error('等待本次作品超时。');
    } catch (error) {
        if (submitted) throw new Error(`${error instanceof Error ? error.message : String(error)} 请在原 Flow 项目核对生成记录。`);
        throw error;
    } finally {
        try { await end?.(); } catch { /* Tab closed or navigated away. */ }
        try { if (created) await bridge.destroy(tabId); } catch (error) {
            console.warn('Flow 工作标签关闭失败', error);
        } finally {
            release();
            if (matchingPrompts.get(key) === pending) matchingPrompts.delete(key);
        }
    }
}
