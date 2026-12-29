import { describe, it, expect, vi } from 'vitest';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { createDoodleToolRuntime } from '../doodleTool/doodleToolRuntime';
import { buildDoodleBrushStrokesFromInput, type CanvasDoodleStroke } from '../canvasDoodle';
import type { DoodleToolBindings, DoodleFrames } from '../doodleTool/doodleToolTypes';

const mouse = (x=100,y=50,extra={}) => ({clientX:x,clientY:y,button:0,buttons:1,...extra}) as MouseEvent;
const pen = (x=100,y=50,pressure=0.5,extra={}) => ({...mouse(x,y),pointerType:'pen',pointerId:7,pressure,...extra}) as PointerEvent;
function setup() {
    const document=createGenerationDocumentSession();document.commit('A',false);let id=0,fid=0;
    const view={x:100,y:50,zoom:2}, queue=new Map<number,FrameRequestCallback>();
    const frames:DoodleFrames={request:vi.fn(cb=>{queue.set(++fid,cb);return fid;}),cancel:vi.fn(id=>{queue.delete(id);})};
    const r:DoodleToolBindings={document,canvasRef:{current:{} as HTMLDivElement},activeTool:'doodle',subTool:'brush',brushColor:'#123456',brushWidth:3,eraserWidth:18,
        zoom:()=>view.zoom,toWorld:vi.fn((x,y)=>({x:(x-view.x)/view.zoom,y:(y-view.y)/view.zoom})),setStrokes:vi.fn(),generateId:vi.fn(()=>`id-${++id}`)};
    const runtime=createDoodleToolRuntime(()=>r,frames);runtime.activate();document.subscribe(runtime.cancel);
    const frame=()=>{const callbacks=[...queue.values()];queue.clear();callbacks.forEach(cb=>cb(0));};
    const update=() => vi.mocked(r.setStrokes).mock.calls.at(-1)![0] as (p:CanvasDoodleStroke[])=>CanvasDoodleStroke[];
    return {runtime,r,queue,frames,view,frame,update};
}
describe('doodle brush/eraser session',()=>{
    it('collects every sample but publishes at most one draft snapshot per frame',()=>{
        const s=setup();s.runtime.begin(mouse());const original=s.runtime.store.getDraft()!;
        const notify=vi.fn();s.runtime.store.subscribeDraft(notify);
        for(let i=1;i<=200;i++)s.runtime.move(mouse(100+i*2,50));
        expect(s.r.setStrokes).not.toHaveBeenCalled();expect(s.frames.request).toHaveBeenCalledOnce();expect(notify).not.toHaveBeenCalled();
        s.frame();expect(notify).toHaveBeenCalledOnce();expect(s.runtime.store.getDraft()!.input).toHaveLength(201);
        expect(original.input).toHaveLength(1);s.runtime.move(mouse(600,50));expect(s.runtime.store.getDraft()!.input).toHaveLength(201);
    });
    it('preserves pressure/coalesced samples and ignores compatibility mouse input',()=>{
        const s=setup();s.runtime.begin(pen(100,50,.2));
        const samples=[pen(110,50,.3),pen(120,60,.9)];
        s.runtime.move(pen(120,60,.9,{getCoalescedEvents:()=>samples}));s.runtime.move(mouse(900,900));s.frame();
        const draft=s.runtime.store.getDraft()!;expect(draft.input.map(p=>p.pressure)).toEqual([.2,.3,.9]);
        s.runtime.finish(mouse());expect(s.r.setStrokes).not.toHaveBeenCalled();
        s.runtime.finish(pen(120,60,0,{buttons:0}));
        expect(s.update()([]).map(({id,...rest})=>rest)).toEqual(buildDoodleBrushStrokesFromInput(draft.input,s.r.brushColor,3).map(({id,...rest})=>rest));
        expect(s.r.setStrokes).toHaveBeenCalledOnce();expect(s.queue.size).toBe(0);
    });
    it('falls back to the event when WebView coalesced samples are empty',()=>{
        const s=setup();s.runtime.begin(pen());s.runtime.move(pen(120,80,.8,{getCoalescedEvents:()=>[]}));s.frame();
        expect(s.runtime.store.getDraft()!.input.at(-1)).toEqual({x:10,y:15,pressure:.8});
    });
    it('filters other pointers including their release/cancel',()=>{
        const s=setup();s.runtime.begin(pen());const other=pen(900,900,1,{pointerId:8});
        s.runtime.move(other);s.runtime.finish(other);s.runtime.cancelPointer(other);s.frame();
        expect(s.runtime.store.getDraft()!.input).toHaveLength(1);expect(s.runtime.isActive()).toBe(true);expect(s.r.setStrokes).not.toHaveBeenCalled();
    });
    it('commits mouseup endpoint before the frame, exactly once, using latest style',()=>{
        const s=setup();s.runtime.begin(mouse());s.runtime.move(mouse(130,50));s.r.brushColor='red';s.r.brushWidth=9;
        s.runtime.finish(mouse(160,50,{buttons:0}));s.runtime.finish(mouse(500,50));s.frame();
        expect(s.update()([])[0]).toMatchObject({color:'red',width:9,points:[{x:0,y:0},{x:15,y:0},{x:30,y:0}]});
        expect(s.r.setStrokes).toHaveBeenCalledOnce();expect(s.runtime.store.getDraft()).toBeNull();
    });
    it('retains the existing single-click dot dimensions',()=>{
        const s=setup();s.runtime.begin(mouse());s.runtime.finish(mouse());
        expect(s.update()([])[0]).toMatchObject({width:3,points:[{x:0,y:0},{x:.8,y:0}]});
    });
    it('uses current viewport conversion and original zoom-dependent sampling tolerance',()=>{
        const s=setup();s.runtime.begin(mouse());s.runtime.move(mouse(100.5,50));s.frame();expect(s.runtime.store.getDraft()!.input).toHaveLength(1);
        s.view.x=200;s.view.zoom=4;s.runtime.move(mouse(240,50));s.frame();expect(s.runtime.store.getDraft()!.input.at(-1)?.x).toBe(10);
    });
    it('replays commits without generating new IDs or losing concurrently added strokes',()=>{
        const s=setup();s.runtime.begin(mouse());s.runtime.finish(mouse(200,50));const update=s.update();
        const before=vi.mocked(s.r.generateId).mock.calls.length;
        const previous=[{id:'concurrent',points:[{x:0,y:100},{x:100,y:100}],width:2,color:'blue'}];
        expect(update(previous)).toEqual(update(previous));expect(update(previous)[0]).toBe(previous[0]);expect(s.r.generateId).toHaveBeenCalledTimes(before);
        s.runtime.begin(mouse(400,50));expect(update(previous)).toHaveLength(2);
    });
    it.each(['cancel','project','unmount','hidden','tool','lost-buttons','pointercancel'] as const)('cancels without writing on %s',kind=>{
        const s=setup();s.runtime.begin(pen());s.runtime.move(pen(150,70));
        if(kind==='cancel')s.runtime.cancel();
        if(kind==='project')s.r.document.replace('B',false);
        if(kind==='unmount')s.runtime.dispose();
        if(kind==='hidden'){s.r.canvasRef={current:null};s.runtime.reconcile();}
        if(kind==='tool'){s.r.activeTool='select';s.runtime.reconcile();}
        if(kind==='lost-buttons')s.runtime.move(pen(150,70,.5,{buttons:0}));
        if(kind==='pointercancel')s.runtime.cancelPointer(pen());
        s.frame();s.runtime.finish(pen());expect(s.runtime.isActive()).toBe(false);expect(s.runtime.store.getDraft()).toBeNull();expect(s.r.setStrokes).not.toHaveBeenCalled();
    });
    it('finishes the old mode on subtool switch even after pen input',()=>{
        const s=setup();s.runtime.begin(pen());s.runtime.move(pen(150,70));s.r.subTool='eraser';s.runtime.reconcile();
        expect(s.r.setStrokes).toHaveBeenCalledOnce();expect(s.update()([]).length).toBeGreaterThan(0);expect(s.runtime.isActive()).toBe(false);
    });
    it('rejects deferred commit after a project switch or dispose/reactivation',()=>{
        for(const dispose of [false,true]){
            const s=setup();s.runtime.begin(mouse());s.runtime.finish(mouse());const update=s.update();
            if(dispose){s.runtime.dispose();s.runtime.activate();}else s.r.document.replace('B',false);
            const previous:CanvasDoodleStroke[]=[];expect(update(previous)).toBe(previous);
        }
    });
    it('rejects unavailable documents, hidden canvas, selection tool and duplicate starts',()=>{
        const s=setup();s.r.document.replace('B',true);expect(s.runtime.begin(mouse())).toBe(false);
        s.r.document.commit('B',false);s.r.canvasRef={current:null};expect(s.runtime.begin(mouse())).toBe(false);
        s.r.canvasRef={current:{} as HTMLDivElement};s.r.subTool='select';expect(s.runtime.begin(mouse())).toBe(false);
        s.r.subTool='brush';expect(s.runtime.begin(mouse())).toBe(true);expect(s.runtime.begin(mouse())).toBe(false);
    });
});
