import { Worker as NodeWorker } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runSessionCode } from '../sessionHarnessCode';

// Run the real disposable worker source on a separate thread, with browser message APIs.
const source = readFileSync(`${process.cwd()}/src/utils/sessionHarnessWorker.js`, 'utf8');
const workers: BrowserWorker[] = [];
class BrowserWorker {
    thread: NodeWorker;
    onmessage?: (event: { data: unknown }) => void;
    onerror?: (event: { message: string }) => void;
    terminated = false;
    lastMessage?: { kind: string; value?: string };
    constructor() {
        this.thread = new NodeWorker(`const { parentPort } = require('node:worker_threads');
            globalThis.postMessage = value => parentPort.postMessage(value);
            globalThis.addEventListener = (name, fn) => parentPort.on(name, data => fn({ data }));
            ${source}`, { eval: true });
        this.thread.on('message', data => { this.lastMessage = data; this.onmessage?.({ data }); });
        this.thread.on('error', error => this.onerror?.({ message: error.message }));
        workers.push(this);
    }
    postMessage(value: unknown) { this.thread.postMessage(value); }
    terminate() { this.terminated = true; void this.thread.terminate(); }
}
beforeEach(() => vi.stubGlobal('Worker', BrowserWorker));
afterEach(async () => { await Promise.all(workers.splice(0).map(worker => worker.thread.terminate())); vi.unstubAllGlobals(); });

it('batches actual worker calls through enabled host handlers and keeps logs', async () => {
    const read = vi.fn(async (input: unknown) => ({ content: (input as { path: string }).path }));
    await expect(runSessionCode('C:/workspace', `console.log('开始'); return await Promise.all(['a', 'b'].map(path => tools.read_file({path})))`, undefined, { read_file: read })).resolves.toEqual({ result: [{ content: 'a' }, { content: 'b' }], logs: ['开始'] });
    expect(read).toHaveBeenCalledTimes(2);
    expect(workers[0].terminated).toBe(true);
});
it('removes network and alternate evaluator APIs and rejects import', async () => {
    await expect(runSessionCode('', 'return [typeof fetch, typeof WebSocket, typeof indexedDB, typeof Function, typeof eval, (async()=>{}).constructor, (function*(){}).constructor, (async function*(){}).constructor, tools.read_file.constructor]', undefined, { read_file: async () => null })).resolves.toMatchObject({ result: ['undefined', 'undefined', 'undefined', 'undefined', 'undefined', undefined, undefined, undefined, undefined] });
    await expect(runSessionCode('', 'return await import("https://example.com/x.js")')).rejects.toThrow(/不支持 import/);
});
it('does not offer disabled tools and caps a worker at 64 host calls', async () => {
    const read = vi.fn(async () => 'ok');
    await expect(runSessionCode('', 'return tools.write_file({path:"x"})', undefined, { read_file: read })).rejects.toThrow();
    await expect(runSessionCode('', 'for(let i=0;i<65;i++) await tools.read_file({path:"a"})', undefined, { read_file: read })).rejects.toThrow(/64/);
    expect(read).toHaveBeenCalledTimes(64);
});
it('terminates an infinite loop on cancellation while the host remains responsive', async () => {
    const controller = new AbortController();
    const promise = runSessionCode('', 'console.log("loop started"); while(true) {}', controller.signal);
    const assertion = expect(promise).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(workers[0].lastMessage).toMatchObject({ kind: 'log', value: 'loop started' }));
    controller.abort();
    await assertion;
    expect(workers[0].terminated).toBe(true);
});
it('waits for cancellation and checkpointing of a host operation that was not awaited', async () => {
    let release!: () => void;
    const started = vi.fn();
    const cancel = vi.fn();
    let settled = false;
    const promise = runSessionCode('', 'tools.write_file({path:"x"}); return "queued";', undefined, { write_file: () => { started(); return new Promise(resolve => { release = () => resolve('checkpointed'); }); } }, cancel).finally(() => { settled = true; });
    await vi.waitFor(() => { expect(started).toHaveBeenCalledOnce(); expect(cancel).toHaveBeenCalledOnce(); });
    expect(settled).toBe(false);
    release();
    await expect(promise).resolves.toMatchObject({ result: 'queued' });
});
