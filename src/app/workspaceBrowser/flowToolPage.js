// Runs on flow.google.com in a hidden worker tab. Image Extract's Flow SDK calls are served by
// this parent page over a MessagePort, so requests go to that handler and never touch the iframe.
(async ({ project, job, action, key, type, payload, useUpload, data, offset, tools }) => {
    const isAuthBounce = origin => /^https:\/\/(?:accounts|consent|myaccount)\.google\.com$/i.test(origin || '');
    const path = location.pathname.replace(/\/$/, '');
    if (action === 'begin') {
        if (location.href === 'about:blank') return { waiting: true, stage: 'blank' };
        if (isAuthBounce(location.origin)) {
            const interactive = !!document.querySelector('input[type="email"],input[type="password"],[data-identifier]');
            return { waiting: true, stage: interactive ? 'auth-interactive' : 'auth-redirect' };
        }
        if (location.origin === 'https://flow.google.com' && path !== project + '/tools') {
            const hasSignIn = !![...document.querySelectorAll('a,button')].find(el =>
                /^(?:sign in|log in|登录|登入)$/i.test((el.innerText || el.getAttribute('aria-label') || '').trim()));
            return { waiting: true, stage: hasSignIn ? 'flow-signin' : 'flow-redirect' };
        }
    }
    if (location.origin !== 'https://flow.google.com' || !(path === project || path.startsWith(project + '/')))
        return { error: 'Flow 项目已切换，请重新拆分。' };

    // The tool's SDK handler is attached when the iframe connects, so the hook must exist before opening it.
    const hooks = window.__atelierFlowToolHooks ??= (() => {
        const shared = { handler: null, replies: new Map() };
        const proto = MessagePort.prototype;
        const isSdkHandler = fn => typeof fn === 'function' && /FLOW_CANCEL/.test(String(fn));
        const onmessage = Object.getOwnPropertyDescriptor(proto, 'onmessage');
        Object.defineProperty(proto, 'onmessage', {
            configurable: true,
            get() { return onmessage.get.call(this); },
            set(fn) { if (isSdkHandler(fn)) shared.handler = { port: this, fn }; onmessage.set.call(this, fn); },
        });
        const addEventListener = proto.addEventListener;
        proto.addEventListener = function (kind, fn, options) {
            if (kind === 'message' && isSdkHandler(fn)) shared.handler = { port: this, fn };
            return addEventListener.call(this, kind, fn, options);
        };
        const postMessage = proto.postMessage;
        proto.postMessage = function (message, ...rest) {
            // Replies to our own requests stay on this page; the tool UI never sees them.
            if (message && typeof message.id === 'number' && shared.replies.has(message.id)) {
                shared.replies.get(message.id)(message);
                shared.replies.delete(message.id);
                return;
            }
            return postMessage.call(this, message, ...rest);
        };
        return shared;
    })();

    let state = window.__atelierFlowTool;
    if (action === 'begin') {
        if (state && state.job !== job && Date.now() - state.touched < 10 * 60_000) return { error: '此 Flow 标签正在拆图，请稍后再试。' };
        state = window.__atelierFlowTool = { job, touched: Date.now(), chunks: [], calls: {}, pending: new Set() };
        return { ok: true };
    }
    if (!state || state.job !== job) return { error: 'Flow 网页已刷新或拆图已结束，请重新拆分。' };
    state.touched = Date.now();

    if (action === 'end') {
        const handler = hooks.handler;
        for (const id of state.pending) {
            hooks.replies.delete(id);
            try { handler?.fn.call(handler.port, new MessageEvent('message', { data: { type: 'FLOW_CANCEL', id } })); } catch { /* Tool already gone. */ }
        }
        delete window.__atelierFlowTool;
        return { ok: true };
    }
    if (action === 'open') {
        if (hooks.handler && path.startsWith(project + '/tool/')) return { ok: true };
        if (path !== project + '/tools') return { waiting: true };
        // Open the tool that matches the calling workspace; fall back to the next name in the list.
        const names = Array.isArray(tools) && tools.length ? tools : ['Image Extract'];
        const all = [...document.querySelectorAll('flow-applet-card')];
        const nameOf = card => (card.querySelector('.applet-name')?.textContent || '').trim();
        const cards = all.filter(card => nameOf(card) === names.find(n => all.some(c => nameOf(c) === n)));
        // Prefer the user's own copy so opening the tool does not create another one.
        const card = cards.find(c => /您|\byou\b/i.test(c.innerText)) || cards[0];
        state.listSince ??= Date.now();
        if (!card) {
            return Date.now() - state.listSince > 20_000
                ? { error: `未在当前 Flow 项目的工具列表中找到 ${names[0]}，请先在内置浏览器打开一次该工具。` }
                : { waiting: true };
        }
        if (!state.openedAt || Date.now() - state.openedAt > 15_000) {
            state.openedAt = Date.now();
            (card.querySelector('.applet-card') || card).click();
        }
        return { waiting: true };
    }
    if (action === 'chunk') { state.chunks.push(data); return { ok: true }; }
    if (action === 'call') {
        let call = state.calls[key];
        if (!call) {
            const handler = hooks.handler;
            if (!handler) return { error: 'Flow 工具未就绪，请重试。' };
            const id = 1_000_000_000 + Math.floor(Math.random() * 1_000_000_000);
            const body = { ...payload };
            if (useUpload) { body.base64 = state.chunks.join(''); state.chunks = []; }
            call = state.calls[key] = { done: false };
            state.pending.add(id);
            hooks.replies.set(id, reply => {
                state.pending.delete(id);
                call.done = true;
                if (reply.error || reply.type !== 'FLOW_RESPONSE') call.error = String(reply.error || 'Flow 工具返回了错误。');
                else call.payload = reply.payload;
            });
            try {
                handler.fn.call(handler.port, new MessageEvent('message', { data: { type, id, payload: body } }));
            } catch (e) {
                hooks.replies.delete(id); state.pending.delete(id);
                return { error: String(e?.message || e) };
            }
        }
        if (!call.done) return { waiting: true };
        if (call.error) return { error: call.error };
        const result = call.payload || {};
        // Layer images are large; keep the base64 here and let the caller read it in slices.
        if (typeof result.base64 === 'string') return { size: result.base64.length, mime: result.mimeType || 'image/png' };
        return { ok: true, payload: result };
    }
    if (action === 'read') {
        const base64 = state.calls[key]?.payload?.base64;
        if (typeof base64 !== 'string') return { error: 'Flow 图层数据已失效。' };
        return { data: base64.slice(offset, offset + 512 * 1024) };
    }
    return { error: '未知 Flow 工具操作' };
})
