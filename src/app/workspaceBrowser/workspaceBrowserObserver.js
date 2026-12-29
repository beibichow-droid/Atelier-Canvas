(() => {
    if (window !== window.top || window.__atelierBrowserLog) return;
    const logs = { console: [], network: [] };
    Object.defineProperty(window, '__atelierBrowserLog', { value: logs, configurable: true });
    const clip = value => { try { return (typeof value === 'string' ? value : JSON.stringify(value) ?? String(value)).slice(0, 2000); } catch { return '[不可序列化]'; } };
    const push = (kind, entry) => { logs[kind].push({ time: Date.now(), ...entry }); if (logs[kind].length > 100) logs[kind].shift(); };
    const sourceUrl = value => { try { const url = new URL(String(value), location.href); return /^https?:$/.test(url.protocol) ? url.origin + url.pathname : url.protocol; } catch { return '[未知地址]'; } };
    for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
        const original = console[level];
        console[level] = function (...args) { push('console', { level, text: args.slice(0, 10).map(clip).join(' ').slice(0, 4000) }); return Reflect.apply(original, this, args); };
    }
    window.addEventListener('error', event => push('console', { level: 'error', text: clip(event.message), source: sourceUrl(event.filename) }));
    window.addEventListener('unhandledrejection', event => push('console', { level: 'error', text: clip(event.reason) }));
    if (window.fetch) {
        const original = window.fetch;
        window.fetch = function (...args) {
            const [input, init] = args;
            const entry = { url: sourceUrl(typeof input === 'string' || input instanceof URL ? input : input?.url), method: String(init?.method || input?.method || 'GET').slice(0, 16), pending: true };
            push('network', entry);
            const row = logs.network[logs.network.length - 1];
            return Reflect.apply(original, this, args).then(response => { Object.assign(row, { status: response.status, pending: false }); return response; }, error => { Object.assign(row, { error: clip(error?.message || error), pending: false }); throw error; });
        };
    }
    if (window.XMLHttpRequest) {
        const requests = new WeakMap();
        const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (method, url, ...rest) { const result = Reflect.apply(open, this, [method, url, ...rest]); requests.set(this, { method: String(method).slice(0, 16), url: sourceUrl(url) }); return result; };
        XMLHttpRequest.prototype.send = function (...args) {
            push('network', { ...requests.get(this), pending: true });
            const row = logs.network[logs.network.length - 1];
            this.addEventListener('loadend', () => Object.assign(row, { status: this.status, pending: false }), { once: true });
            try { return Reflect.apply(send, this, args); } catch (error) { Object.assign(row, { error: clip(error?.message || error), pending: false }); throw error; }
        };
    }
    if (window.PerformanceObserver) {
        new PerformanceObserver(list => {
            for (const entry of list.getEntries()) {
                if (['fetch', 'xmlhttprequest'].includes(entry.initiatorType)) continue;
                push('network', { url: sourceUrl(entry.name), initiator: entry.initiatorType, duration: Math.round(entry.duration), ...(entry.responseStatus ? { status: entry.responseStatus } : {}) });
            }
        }).observe({ type: 'resource', buffered: true });
    }
})();
