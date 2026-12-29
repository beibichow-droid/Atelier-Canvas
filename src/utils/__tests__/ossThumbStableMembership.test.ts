import { expect, it } from 'vitest';
import type { CanvasNode } from '../../types';
import { collectThumbnailForceVisibleIds } from '../../app/canvasNodes/useCanvasThumbnailVisibility';
import { reuseOssThumbZoneMap, type OssThumbZone } from '../ossThumbViewport';

const options = { nodes: [{ id: 'a', isGenerating: true }] as CanvasNode[], forceIncludeNodeIds: new Set(['a']),
    selectedNodeIds: new Set(['s']), dragNodeId: null, resizingNodeId: null };
it('普通回填和来源集合重建不传播新的强制可见引用', () => {
    const before = collectThumbnailForceVisibleIds(options);
    const after = collectThumbnailForceVisibleIds({...options, nodes: [{...options.nodes[0],content:'新结果'}],
        forceIncludeNodeIds:new Set(['a']),selectedNodeIds:new Set(['s'])}, before);
    expect(after).toBe(before);
    expect([...before]).toEqual(['a','s']);
});
it('任务结束后其他保留理由仍生效，最后一个理由消失才释放', () => {
    const before = collectThumbnailForceVisibleIds(options);
    const done = {...options,nodes:[{...options.nodes[0],isGenerating:false}]};
    expect(collectThumbnailForceVisibleIds(done,before)).toBe(before);
    const released = collectThumbnailForceVisibleIds({...done,forceIncludeNodeIds:new Set()},before);
    expect(released).not.toBe(before); expect([...released]).toEqual(['s']);
    expect(collectThumbnailForceVisibleIds({...done,forceIncludeNodeIds:new Set(),dragNodeId:'new'},released)).toContain('new');
});
it('集合顺序和其他工作状态不会改变 isGenerating 的原有判定', () => {
    const before = collectThumbnailForceVisibleIds(options);
    const same = collectThumbnailForceVisibleIds({...options,forceIncludeNodeIds:new Set(['s','a'])},before);
    expect(same).toBe(before);
    const other = collectThumbnailForceVisibleIds({...options,forceIncludeNodeIds:new Set(),
        nodes:[{id:'a',isGenerating:false,settings:{isGenerating:true}}] as CanvasNode[]},before);
    expect(other.has('a')).toBe(false);
});
it('分区值相同保留引用；第一次结果、边界变化和删除仍发布', () => {
    const before = new Map<string,OssThumbZone>([['a','off'],['b','visible']]);
    expect(reuseOssThumbZoneMap(before,new Map([['b','visible'],['a','off']]))).toBe(before);
    for (const next of [new Map<string,OssThumbZone>([['a','visible'],['b','visible']]),
        new Map<string,OssThumbZone>([['a','off'],['b','preload']]),new Map<string,OssThumbZone>([['a','off']])]) {
        expect(reuseOssThumbZoneMap(before,next)).toBe(next);
    }
});
