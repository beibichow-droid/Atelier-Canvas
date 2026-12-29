import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';
import { VideoFrameCapturePanel } from './VideoFrameCapturePanel';
import { extractFrameBlobFromVideo, persistExtractedFrameForInputImage } from '../../utils/videoFrameExtract';

const hooks = vi.hoisted(() => ({ states: [] as any[], refs: [] as any[], stateIndex: 0, refIndex: 0,
    collect: true, layouts: [] as Array<() => void>, effects: [] as Array<() => void | (() => void)> }));
vi.mock('react', async original => ({
    ...await original<object>(),
    useState: (initial: unknown) => {
        const index = hooks.stateIndex++;
        if (!(index in hooks.states)) hooks.states[index] = initial;
        return [hooks.states[index], (value: any) => { hooks.states[index] = typeof value === 'function' ? value(hooks.states[index]) : value; }];
    },
    useRef: (initial: unknown) => {
        const index = hooks.refIndex++;
        return hooks.refs[index] ??= { current: initial };
    },
    useLayoutEffect: (effect: () => void) => { if (hooks.collect) hooks.layouts.push(effect); },
    useEffect: (effect: () => void | (() => void)) => { if (hooks.collect) hooks.effects.push(effect); },
}));
vi.mock('../UI/FloatingPortalMenu', () => ({ FloatingPortalMenu: () => null }));
vi.mock('../../i18n/uiLanguage', () => ({ tUi: (value: string) => value }));
vi.mock('../../utils/nodeFactory', () => ({ createNode: (id: string, type: string, x: number, y: number, nodeName: string, settings: object) => ({ id, type, x, y, nodeName, settings }) }));
vi.mock('../../utils/videoFrameExtract', () => ({
    stabilizeBlobUrlForVideoExtraction: vi.fn(async () => ({ url: 'blob:stable', revoke: vi.fn() })),
    extractFrameFromVideo: vi.fn(async () => 'data:image/jpeg;base64,thumb'),
    extractFrameBlobFromVideo: vi.fn(async () => new Blob(['frame'])),
    persistExtractedFrameForInputImage: vi.fn(async (_blob: Blob, label: string) => ({ content: `asset:${label}`, settings: { _assetId: label } })),
}));

function elements(tree: any): any[] {
    if (!tree || typeof tree !== 'object') return [];
    if (Array.isArray(tree)) return tree.flatMap(elements);
    return [tree, ...elements(tree.props?.children)];
}
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };

describe('custom video frame capture session', () => {
    const source = { id: 'source', type: 'gen-video', x: 40, y: 80, width: 300, height: 170, nodeName: '测试视频' } as CanvasNode;
    let nodes: CanvasNode[];
    let cleanups: Array<() => void>;
    let video: any;
    let props: Parameters<typeof VideoFrameCapturePanel>[0];
    let id: number;

    beforeEach(async () => {
        vi.clearAllMocks();
        hooks.states = []; hooks.refs = []; hooks.layouts = []; hooks.effects = []; hooks.collect = true;
        nodes = [source]; cleanups = []; id = 0;
        video = { currentTime: 0, duration: 10, paused: true, ended: false, pause: vi.fn(), play: vi.fn(async () => {}), addEventListener: vi.fn(), removeEventListener: vi.fn() };
        vi.stubGlobal('document', { querySelector: () => ({ querySelector: () => video }) });
        vi.stubGlobal('CSS', { escape: (value: string) => value });
        vi.stubGlobal('window', { setTimeout: vi.fn(() => 1), clearTimeout: vi.fn() });
        vi.stubGlobal('cancelAnimationFrame', vi.fn());
        vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:frame-${id++}`);
        vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
        props = { node: source, videoUrl: 'blob:video', isDark: true,
            setNodes: vi.fn(update => { nodes = typeof update === 'function' ? update(nodes) : update; }),
            setSelectedNodeId: vi.fn(), generateId: () => `node-${id++}`, onClose: vi.fn() };
        render();
        hooks.layouts.forEach(effect => effect());
        hooks.effects.forEach(effect => { const cleanup = effect(); if (cleanup) cleanups.push(cleanup); });
        hooks.collect = false;
        await flush();
    });
    afterEach(() => { cleanups.splice(0).forEach(cleanup => cleanup()); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

    function render() {
        hooks.stateIndex = 0; hooks.refIndex = 0;
        return VideoFrameCapturePanel(props);
    }
    function button(label: string) {
        const result = elements(render()).find(item => item.type === 'button' && (item.props['aria-label'] === label || item.props.children === label));
        if (!result) throw new Error(`Missing button: ${label}`);
        return result.props;
    }
    async function capture(time: number) {
        video.currentTime = time;
        button('截取帧').onClick();
        await flush();
    }

    it('stages multiple full-resolution frames without writing nodes until confirmation', async () => {
        expect(button('确认').disabled).toBe(true);
        await capture(0);
        await capture(3.5);
        expect(nodes).toHaveLength(1);
        expect(persistExtractedFrameForInputImage).not.toHaveBeenCalled();
        expect(extractFrameBlobFromVideo).toHaveBeenLastCalledWith('blob:stable', 3.5, { preserveOriginal: true, quality: 0.95 });
        expect(button('确认').disabled).toBe(false);
        button('确认').onClick();
        await flush();
        expect(nodes.map(node => node.nodeName)).toEqual(['测试视频', '测试视频_截帧_1', '测试视频_截帧_2']);
        expect(nodes.slice(1).map(node => [node.x, node.y, node.content])).toEqual([[364, 80, 'asset:capture-1'], [688, 80, 'asset:capture-2']]);
        expect(props.setNodes).toHaveBeenCalledOnce();
        expect(props.onClose).toHaveBeenCalledOnce();
    });

    it('removes a staged frame, renumbers the remaining selection and releases its preview', async () => {
        await capture(1); await capture(2);
        button('删除截帧 1').onClick();
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:frame-0');
        expect(button('截帧 1, 2.00s')).toBeDefined();
        button('删除截帧 1').onClick();
        expect(button('确认').disabled).toBe(true);
        expect(nodes).toHaveLength(1);
    });

    it('cancels without saving or writing nodes', async () => {
        await capture(4);
        button('取消抽帧').onClick();
        cleanups.splice(0).forEach(cleanup => cleanup());
        expect(props.onClose).toHaveBeenCalledOnce();
        expect(persistExtractedFrameForInputImage).not.toHaveBeenCalled();
        expect(nodes).toHaveLength(1);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:frame-0');
    });

    it('retains the selection on partial persistence failure and reuses saved frames on retry', async () => {
        await capture(1); await capture(2);
        vi.mocked(persistExtractedFrameForInputImage)
            .mockResolvedValueOnce({ content: 'asset:first', settings: {} })
            .mockRejectedValueOnce(new Error('save failed'));
        button('确认').onClick(); await flush();
        expect(nodes).toHaveLength(1);
        expect(button('确认').disabled).toBe(false);
        expect(elements(render()).some(item => item.props?.role === 'alert' && item.props.children === 'save failed')).toBe(true);
        button('确认').onClick(); await flush();
        expect(persistExtractedFrameForInputImage).toHaveBeenCalledTimes(3);
        expect(nodes).toHaveLength(3);
        expect(nodes[1].content).toBe('asset:first');
    });

    it('blocks duplicate capture and confirmation while an async operation is pending', async () => {
        let complete!: (blob: Blob) => void;
        vi.mocked(extractFrameBlobFromVideo).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
        const click = button('截取帧').onClick;
        click(); click();
        expect(extractFrameBlobFromVideo).toHaveBeenCalledOnce();
        expect(button('确认').disabled).toBe(true);
        complete(new Blob(['frame'])); await flush();
        const confirm = button('确认').onClick;
        confirm(); confirm(); await flush();
        expect(props.setNodes).toHaveBeenCalledOnce();
    });

    it('does not write after unmount during persistence', async () => {
        await capture(2);
        let complete!: (value: { content: string; settings: object }) => void;
        vi.mocked(persistExtractedFrameForInputImage).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
        button('确认').onClick();
        cleanups.splice(0).forEach(cleanup => cleanup());
        complete({ content: 'asset:late', settings: {} }); await flush();
        expect(props.setNodes).not.toHaveBeenCalled();
        expect(nodes).toHaveLength(1);
    });

    it('does not append results if the source was removed before commit', async () => {
        await capture(2);
        nodes = [];
        button('确认').onClick(); await flush();
        expect(nodes).toHaveLength(0);
    });

    it('drives the node video from the timeline and clamps the end', () => {
        const range = elements(render()).find(item => item.type === 'input');
        range.props.onChange({ target: { value: '10' } });
        expect(video.currentTime).toBe(9.999);
        expect(video.pause).toHaveBeenCalled();
    });
});
