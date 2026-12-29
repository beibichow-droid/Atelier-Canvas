// This worker owns code evaluation only. Every tool request returns to the host permission boundary.
const send = globalThis.postMessage.bind(globalThis);
const listen = globalThis.addEventListener.bind(globalThis);
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const functionPrototypes = [Function.prototype, AsyncFunction.prototype, Object.getPrototypeOf(function* () {}), Object.getPrototypeOf(async function* () {})];
const pending = new Map();
let sequence = 0;

// Remove network, storage, nested workers and alternate evaluators from this disposable worker.
for (const key of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'Worker', 'SharedWorker', 'BroadcastChannel', 'importScripts', 'indexedDB', 'caches', 'navigator', 'eval', 'Function', 'setTimeout', 'setInterval']) {
    try { Object.defineProperty(globalThis, key, { value: undefined, configurable: false, writable: false }); } catch { /* absent platform API */ }
}
for (const prototype of functionPrototypes) {
    Object.defineProperty(prototype, 'constructor', { value: undefined, configurable: false, writable: false });
}

listen('message', async ({ data }) => {
    if (data.kind === 'result') {
        const request = pending.get(data.id);
        pending.delete(data.id);
        if (data.error) request?.reject(new Error(data.error));
        else request?.resolve(data.value);
        return;
    }
    if (data.kind !== 'run') return;
    try {
        if (/\bimport\b/.test(data.code)) throw new Error('run_code 不支持 import；执行系统命令请调用 tools.run_command');
        const tools = Object.fromEntries(data.names.map(name => [name, (...args) => new Promise((resolve, reject) => {
            const id = ++sequence;
            pending.set(id, { resolve, reject });
            send({ kind: 'tool', id, name, args });
        })]));
        const log = (...args) => send({ kind: 'log', value: args.map(item => typeof item === 'string' ? item : JSON.stringify(item)).join(' ') });
        const fn = new AsyncFunction('tools', 'log', 'console', `'use strict'; const globalThis = undefined, self = undefined, postMessage = undefined;\n${data.code}`);
        const result = await fn(Object.freeze(tools), log, Object.freeze({ log, info: log, warn: log, error: log }));
        send({ kind: 'done', result });
    } catch (error) { send({ kind: 'error', error: error?.message || String(error) }); }
});
