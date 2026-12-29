// Local-only bridge to the pinned PhotoCraft engine; no remote editor or media upload.
import init, { atelier_request } from './engine/photocraft_web.js';
let sequence = 0;
const pending = new Map();
window.addEventListener('pagehide', () => {
    for (const waiter of pending.values()) waiter.reject(new Error('PS 编辑器已重新载入，旧请求已停止'));
    pending.clear();
});
// PS shortcuts belong to the editor: stop WebView2 defaults (Ctrl+J downloads, Ctrl+P print, F5 reload, Alt+← back…)
// without stopping propagation, so the engine still receives every key. Copy/cut/paste keep their native clipboard events.
const clipboardKeys = new Set(['KeyC', 'KeyV', 'KeyX', 'Insert']);
window.addEventListener('keydown', event => {
    const modified = event.ctrlKey || event.metaKey;
    const functionKey = /^F([1-9]|1[01])$/.test(event.key);
    const navigation = event.altKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home');
    if ((modified && !clipboardKeys.has(event.code)) || functionKey || navigation || event.key === 'BrowserBack' || event.key === 'BrowserForward') event.preventDefault();
}, true);
let resolveReady, rejectReady;
const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
// React may attach after startup; keep a rejected startup promise handled meanwhile.
ready.catch(() => {});
window.atelierReply = (id, ok, metadata, image, project) => {
    if (id === 0) { resolveReady(); return; }
    const waiter = pending.get(id);
    if (!waiter) return;
    pending.delete(id);
    const info = JSON.parse(metadata);
    if (ok) waiter.resolve({ ...info, image: image.slice(), ...(waiter.action === 'fillSnapshot' ? { mask: project.slice(), project: new Uint8Array() } : { project: project.slice() }) });
    else waiter.reject(new Error(info.error || '编辑操作失败'));
};
window.atelier = {
    ready,
    async request(action, payload = {}, bytes = new Uint8Array()) {
        await ready;
        return new Promise((resolve, reject) => {
            const id = ++sequence;
            pending.set(id, { resolve, reject, action });
            try { atelier_request(id, action, JSON.stringify({ pixelRatio: window.devicePixelRatio || 1, ...payload }), bytes); }
            catch (error) { pending.delete(id); reject(error); }
        });
    },
};
window.atelierDownload = (filename, mime, bytes) => {
    if (!window.atelier.saveFile) return false;
    // WASM owns the incoming view; keep the bytes alive while the user chooses a location.
    void window.atelier.saveFile(bytes.slice(), filename, mime);
    return true;
};
const timeout = setTimeout(() => rejectReady(new Error('编辑器载入超时，请重新打开 PS 工作区')), 120000);
ready.finally(() => clearTimeout(timeout)).catch(() => {});
try {
    const response = await fetch('./engine/photocraft_web_bg.wasm');
    if (!response.ok) throw new Error('本地 PS 引擎文件缺失');
    await init({ module_or_path: response });
    await ready;
    const font = await fetch('./fonts/NotoSansSC.ttf');
    if (!font.ok) throw new Error('中文字体文件缺失');
    await window.atelier.request('font', {}, new Uint8Array(await font.arrayBuffer()));
} catch (error) {
    rejectReady(error);
    const loading = document.getElementById('photocraft_loading');
    if (loading) loading.textContent = `编辑器载入失败：${error.message}`;
    console.error('PhotoCraft startup failed', error);
}
