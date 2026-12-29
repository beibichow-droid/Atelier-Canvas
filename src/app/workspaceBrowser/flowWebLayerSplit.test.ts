import { beforeEach, expect, it, vi } from 'vitest';
import { runInNewContext } from 'node:vm';
import toolPage from './flowToolPage.js?raw';

const { evaluate, create, destroy } = vi.hoisted(() => ({ evaluate: vi.fn(), create: vi.fn(), destroy: vi.fn() }));
vi.mock('./workspaceBrowserBridge', () => ({ workspaceBrowserBridge: { native: true, scoped: () => ({ evaluate, create, destroy }) } }));
vi.mock('./workspaceBrowserAgent', () => ({ waitBrowser: async () => {} }));
import { splitLayersInFlow } from './flowWebLayerSplit';

const LAYER = btoa('layer-png-bytes');
const calls: Record<string, unknown>[] = [];
const args = (script: string) => JSON.parse(script.slice(script.lastIndexOf(')({') + 2, -1));

beforeEach(() => {
    calls.length = 0;
    create.mockReset();
    destroy.mockReset();
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ index: 0, tabs: [{ url: 'https://flow.google.com/project/demo' }] }) });
    evaluate.mockReset().mockImplementation(async (id: string, script: string) => {
        expect(id).toMatch(/^wsb-flow-job-/);
        const a = args(script);
        calls.push(a);
        if (a.action === 'call') {
            if (a.type === 'FLOW_COLLECTION_GET_OR_CREATE') return { ok: true, payload: { collectionId: 'col-1' } };
            if (a.type === 'FLOW_UPLOAD') return { ok: true, payload: { id: 'src-1', mediaId: 'src-1' } };
            if (a.type === 'FLOW_DECOMPOSE_IMAGE_LAYERS') {
                // The first poll is still running, like the ~40 s Flow job.
                return calls.filter(c => c.type === a.type).length === 1 ? { waiting: true } : { ok: true, payload: { layers: [{ mediaId: 'bg' }, { mediaId: 'fg' }] } };
            }
            if (a.type === 'FLOW_MEDIA_GET_BASE64') return { size: LAYER.length, mime: 'image/png' };
        }
        if (a.action === 'read') return { data: LAYER.slice(a.offset, a.offset + 512 * 1024) };
        return { ok: true };
    });
});

it('opens the tools page, uploads, decomposes, and returns each layer as a PNG blob', async () => {
    const blobs = await splitLayersInFlow({ scope: 'canvas:x', image: new Blob(['source'], { type: 'image/png' }) });
    expect(create.mock.calls[0][1]).toBe('https://flow.google.com/project/demo/tools');
    expect(blobs).toHaveLength(2);
    expect(blobs[0].type).toBe('image/png');
    expect(await blobs[1].text()).toBe('layer-png-bytes');
    const upload = calls.find(c => c.type === 'FLOW_UPLOAD')!;
    expect(upload.useUpload).toBe(true);
    expect(upload.payload).toMatchObject({ mimeType: 'image/png', collectionId: 'col-1', isHidden: true });
    expect(calls.find(c => c.type === 'FLOW_DECOMPOSE_IMAGE_LAYERS')!.payload).toEqual({ mediaId: 'src-1', collectionId: 'col-1' });
    expect(calls.filter(c => c.action === 'chunk').map(c => c.data).join('')).toBe(btoa('source'));
    expect(calls.at(-1)!.action).toBe('end');
    expect(destroy).toHaveBeenCalledTimes(1);
});

it('opens the Flow tool that matches the calling workspace', async () => {
    await splitLayersInFlow({ scope: 'canvas:x', image: new Blob(['source'], { type: 'image/png' }), tool: 'parallax-poster' });
    expect(calls.find(c => c.action === 'open')!.tools).toEqual(['Parallax Poster', 'Image Extract']);
    expect(calls.find(c => c.type === 'FLOW_COLLECTION_GET_OR_CREATE')!.payload).toEqual({ title: 'Parallax Poster' });
});

it('passes the user prompt to Flow and closes the tab on failure', async () => {
    const run = evaluate.getMockImplementation()!;
    evaluate.mockImplementation(async (id, script) => {
        const a = args(script);
        if (a.type === 'FLOW_DECOMPOSE_IMAGE_LAYERS') { calls.push(a); return { error: '图片生成服务不可用。请重试。' }; }
        return run(id, script);
    });
    await expect(splitLayersInFlow({ scope: 'canvas:x', image: new Blob(['s'], { type: 'image/png' }), prompt: '  拆出人物  ' }))
        .rejects.toThrow('图片生成服务不可用');
    expect(calls.find(c => c.type === 'FLOW_DECOMPOSE_IMAGE_LAYERS')!.payload).toMatchObject({ prompt: '拆出人物' });
    expect(calls.at(-1)!.action).toBe('end');
    expect(destroy).toHaveBeenCalledTimes(1);
});

it('stops when the caller aborts', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(splitLayersInFlow({ scope: 'canvas:x', image: new Blob(['s']), signal: controller.signal })).rejects.toThrow();
    expect(calls.find(c => c.action === 'call')).toBeUndefined();
});

/** Minimal Flow parent page: a MessagePort whose SDK handler answers requests. */
function flowPageContext(pathname: string) {
    class FakePort {
        sent: unknown[] = [];
        private handler: ((e: { data: unknown }) => void) | null = null;
        postMessage(message: unknown) { this.sent.push(message); }
    }
    Object.defineProperty(FakePort.prototype, 'onmessage', {
        configurable: true,
        get(this: { handler: unknown }) { return this.handler; },
        set(this: { handler: unknown }, fn) { this.handler = fn; },
    });
    (FakePort.prototype as unknown as { addEventListener: () => void }).addEventListener = () => {};
    const context: Record<string, unknown> = {
        MessagePort: FakePort,
        MessageEvent: class { data: unknown; constructor(_: string, init: { data: unknown }) { this.data = init.data; } },
        location: { origin: 'https://flow.google.com', pathname, href: 'https://flow.google.com' + pathname },
        document: { querySelector: () => null, querySelectorAll: () => [] },
        setTimeout, Date, Math, JSON, String, Object, Map, Set, Number, Error,
    };
    context.window = context;
    return { context, FakePort };
}

it('page script routes SDK calls to the Flow handler and keeps the replies from the tool iframe', async () => {
    const { context, FakePort } = flowPageContext('/project/demo/tools');
    const run = (a: Record<string, unknown>) =>
        runInNewContext(`(${toolPage})(${JSON.stringify({ project: '/project/demo', job: 'j1', ...a })})`, context) as Promise<Record<string, unknown>>;
    expect(await run({ action: 'begin' })).toEqual({ ok: true });

    // Flow wires up the tool's SDK port once the iframe connects.
    const port = new FakePort() as InstanceType<typeof FakePort> & { onmessage: unknown };
    const requests: { type: string; id: number; payload: Record<string, unknown> }[] = [];
    port.onmessage = (e: { data: { type: string; id: number; payload: Record<string, unknown> } }) => {
        if (e.data.type !== 'FLOW_CANCEL') requests.push(e.data);
    };
    (context.location as { pathname: string }).pathname = '/project/demo/tool/abc';
    expect(await run({ action: 'open' })).toEqual({ ok: true });

    await run({ action: 'chunk', data: 'QUJD' });
    expect(await run({ action: 'call', key: 'upload', type: 'FLOW_UPLOAD', payload: { mimeType: 'image/png' }, useUpload: true })).toEqual({ waiting: true });
    expect(requests[0]).toMatchObject({ type: 'FLOW_UPLOAD', payload: { mimeType: 'image/png', base64: 'QUJD' } });
    port.postMessage({ type: 'FLOW_RESPONSE', id: requests[0].id, payload: { id: 'm1' } });
    expect(port.sent).toEqual([]);
    expect(await run({ action: 'call', key: 'upload' })).toEqual({ ok: true, payload: { id: 'm1' } });

    await run({ action: 'call', key: 'layer-0', type: 'FLOW_MEDIA_GET_BASE64', payload: { mediaId: 'm1' } });
    port.postMessage({ type: 'FLOW_RESPONSE', id: requests[1].id, payload: { base64: 'AAAABBBB', mimeType: 'image/png' } });
    expect(await run({ action: 'call', key: 'layer-0' })).toEqual({ size: 8, mime: 'image/png' });
    expect(await run({ action: 'read', key: 'layer-0', offset: 4 })).toEqual({ data: 'BBBB' });

    // Messages the tool itself sends still go through.
    port.postMessage({ type: 'FLOW_RESPONSE', id: 7, payload: {} });
    expect(port.sent).toHaveLength(1);
    expect(await run({ action: 'end' })).toEqual({ ok: true });
});

it('page script reports an error when Flow answers a request with one', async () => {
    const { context, FakePort } = flowPageContext('/project/demo/tools');
    const run = (a: Record<string, unknown>) =>
        runInNewContext(`(${toolPage})(${JSON.stringify({ project: '/project/demo', job: 'j2', ...a })})`, context) as Promise<Record<string, unknown>>;
    expect(await run({ action: 'begin' })).toEqual({ ok: true });
    const port = new FakePort() as InstanceType<typeof FakePort> & { onmessage: unknown };
    let id = 0;
    port.onmessage = (e: { data: { type: string; id: number } }) => { if (e.data.type !== 'FLOW_CANCEL') id = e.data.id; };
    await run({ action: 'call', key: 'd', type: 'FLOW_DECOMPOSE_IMAGE_LAYERS', payload: { mediaId: 'm' } });
    port.postMessage({ type: 'FLOW_ERROR', id, error: '图片生成服务不可用。' });
    expect(await run({ action: 'call', key: 'd' })).toEqual({ error: '图片生成服务不可用。' });
});
