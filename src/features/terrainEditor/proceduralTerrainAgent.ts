import { prepareTerrainAssets } from './terrainAssets';
import { fetchTerrainResource } from './proceduralTerrainNetwork';
import { PROCEDURAL_TERRAIN_CHANNEL as channel, type ProceduralTerrainCapture } from './proceduralTerrain';

/** An isolated engine instance; never reads, mutates, or mounts the user's React tool workspace. */
export async function runProceduralTerrain(project: Blob | undefined, kind: 'image' | 'model', signal: AbortSignal, settings: { preset?: string; seed?: number; heightScale?: number; seaLevel?: number; noiseScale?: number } = {}): Promise<ProceduralTerrainCapture> {
    const source = await prepareTerrainAssets(signal), origin = window.location.origin;
    const frame = document.createElement('iframe');
    frame.title = '后台地形工具'; frame.setAttribute('aria-hidden', 'true');
    // WebGL needs a non-zero viewport. display:none would prevent reliable captures.
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1024px;height:768px;border:0;pointer-events:none';
    const resources = new Map<string, AbortController>();
    const pending = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
    const post = (value: object) => frame.contentWindow?.postMessage({ channel, ...value }, origin);
    const request = (action: string, data: object = {}) => new Promise<unknown>((resolve, reject) => {
        const id = crypto.randomUUID(), timer = setTimeout(() => { pending.delete(id); reject(new Error(`地形 ${action} 超时`)); }, 180000);
        pending.set(id, { resolve, reject, timer }); post({ action, id, ...data });
    });
    let readyResolve: () => void, readyReject: (error: Error) => void;
    const ready = new Promise<void>((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    const timeout = setTimeout(() => readyReject(new Error('地形原版引擎加载超时；需要可用WebGL与完整地形资源')), 90000);
    const abort = () => { readyReject(new DOMException('地形任务中止', 'AbortError')); for (const reply of pending.values()) reply.reject(new DOMException('地形任务中止', 'AbortError')); };
    const onMessage = (event: MessageEvent) => {
        if (event.source !== frame.contentWindow || event.origin !== origin || event.data?.channel !== channel) return;
        const message = event.data;
        if (message.type === 'mounted') post({ action: 'active', active: true });
        if (message.type === 'ready') readyResolve();
        if (message.type === 'response') {
            const reply = pending.get(message.id); if (!reply) return;
            clearTimeout(reply.timer); pending.delete(message.id); message.error ? reply.reject(new Error(message.error)) : reply.resolve(message.result);
        }
        if (message.type === 'resource-cancel') resources.get(message.id)?.abort();
        if (message.type === 'resource' && typeof message.id === 'string' && typeof message.url === 'string') {
            const controller = new AbortController(); resources.set(message.id, controller);
            const timer = setTimeout(() => controller.abort(), 20000);
            void fetchTerrainResource(message.url, controller.signal).then(blob => post({ action: 'resource-result', id: message.id, blob }), error => post({ action: 'resource-result', id: message.id, error: String(error) })).finally(() => { clearTimeout(timer); resources.delete(message.id); });
        }
    };
    window.addEventListener('message', onMessage); signal.addEventListener('abort', abort, { once: true });
    frame.src = source; document.body.append(frame);
    try {
        signal.throwIfAborted(); await ready; clearTimeout(timeout);
        await request('init', { blob: project });
        if (Object.keys(settings).length) await request('configure', { settings });
        // Stop autosave in this isolated instance; explicit capture still uses the original exporter.
        await request('active', { active: false });
        const output = await request('capture', { kind }) as ProceduralTerrainCapture;
        if (!(output?.project instanceof Blob) || !(output?.preview instanceof Blob) || kind === 'model' && !(output.model instanceof Blob)) throw new Error('地形引擎没有返回完整真实产物');
        return output;
    } finally {
        post({ action: 'dispose' }); clearTimeout(timeout); window.removeEventListener('message', onMessage); signal.removeEventListener('abort', abort);
        for (const value of pending.values()) clearTimeout(value.timer);
        for (const controller of resources.values()) controller.abort();
        frame.remove();
    }
}
