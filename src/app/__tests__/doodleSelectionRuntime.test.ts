import { describe, it, expect, vi } from 'vitest';
import { createDoodleSelectionRuntime } from '../doodleSelection/doodleSelectionRuntime';
import { selectionBounds } from '../doodleSelection/doodleSelectionGeometry';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { mapPointsToNewBox, resizeBoundsByHandle } from '../../utils/doodleGeometry';
import type { DoodleSelectionBindings } from '../doodleSelection/doodleSelectionTypes';
import type { CanvasDoodleStroke } from '../canvasDoodle';

const event=(x=100,y=50,extra={})=>({clientX:x,clientY:y,button:0,buttons:1,ctrlKey:false,metaKey:false,preventDefault:vi.fn(),stopPropagation:vi.fn(),...extra}) as MouseEvent;
const stroke=(id='a',x=0):CanvasDoodleStroke=>({id,color:'blue',width:4,points:[{x,y:0},{x:x+20,y:20}]});
function setup(){
    const document=createGenerationDocumentSession();document.commit('A',false);
    const view={x:100,y:50,zoom:2},queue=new Map<number,FrameRequestCallback>();let frameId=0;
    const r:DoodleSelectionBindings={document,canvasRef:{current:{} as HTMLDivElement},activeTool:'doodle',subTool:'select',strokes:[stroke(),stroke('b',100)],selectedIds:['a'],
        setStrokes:vi.fn(),setSelectedIds:vi.fn(),toWorld:vi.fn((x,y)=>({x:(x-view.x)/view.zoom,y:(y-view.y)/view.zoom}))};
    const frames={request:vi.fn((cb:FrameRequestCallback)=>{queue.set(++frameId,cb);return frameId;}),cancel:vi.fn((id:number)=>{queue.delete(id);})};
    const runtime=createDoodleSelectionRuntime(()=>r,frames);runtime.activate();document.subscribe(runtime.cancel);
    const frame=()=>{const callbacks=[...queue.values()];queue.clear();callbacks.forEach(cb=>cb(0));};
    const apply=(previous=r.strokes)=>(vi.mocked(r.setStrokes).mock.calls.at(-1)![0] as (p:CanvasDoodleStroke[])=>CanvasDoodleStroke[])(previous);
    const ids=(previous=r.selectedIds)=>(vi.mocked(r.setSelectedIds).mock.calls.at(-1)![0] as (p:string[])=>string[])(previous);
    return {r,view,queue,frames,runtime,frame,apply,ids};
}
describe('doodle selection transactions',()=>{
    it('coalesces 200 moves and publishes only selected geometry, without document writes',()=>{
        const s=setup();s.runtime.beginMove(event(),['a']);const first=s.runtime.store.getPoints('a');
        for(let i=0;i<200;i++)s.runtime.move(event(200+i,150));
        expect(s.frames.request).toHaveBeenCalledOnce();expect(s.r.setStrokes).not.toHaveBeenCalled();expect(s.r.setSelectedIds).not.toHaveBeenCalled();
        s.frame();expect(s.runtime.store.getPoints('a')![0]).toEqual({x:149.5,y:50});expect(s.runtime.store.getPoints('b')).toBeUndefined();
        expect(first![0]).toEqual({x:0,y:0});expect(s.r.strokes[0].points[0]).toEqual({x:0,y:0});
    });
    it('commits actual mouseup before RAF exactly once, preserving concurrent styles',()=>{
        const s=setup();s.runtime.beginMove(event(),['a']);s.runtime.move(event(200,100));
        s.r.strokes=s.r.strokes.map(stroke=>({...stroke,color:'red'}));s.runtime.finish(event(300,250,{buttons:0}));s.runtime.finish(event(800,800));s.frame();
        expect(s.r.setStrokes).toHaveBeenCalledOnce();expect(s.apply()[0]).toMatchObject({color:'red',points:[{x:100,y:100},{x:120,y:120}]});
        expect(s.apply()[1]).toBe(s.r.strokes[1]);expect(s.runtime.store.getPoints('a')).toBeUndefined();
    });
    it('uses current pan/zoom and retains a no-op document reference',()=>{
        const s=setup();s.runtime.beginMove(event(),['a']);s.runtime.finish(event());expect(s.apply()).toBe(s.r.strokes);
        s.runtime.beginMove(event(),['a']);s.view.x=200;s.view.zoom=4;s.runtime.finish(event(280,90));
        expect(s.apply()[0].points[0]).toEqual({x:20,y:10});
    });
    it.each(['nw','ne','se','sw'] as const)('retains %s resize geometry, padding and minimum bounds',handle=>{
        const s=setup();const bounds=selectionBounds([s.r.strokes[0]])!;
        s.runtime.beginResize(event(),handle,['a'],bounds);s.runtime.move(event(180,110));s.frame();
        const expected=mapPointsToNewBox(s.r.strokes[0].points,bounds,resizeBoundsByHandle(bounds,handle,40,30));
        expect(s.runtime.store.getPoints('a')).toEqual(expected);s.runtime.finish(event(180,110));expect(s.apply()[0].points).toEqual(expected);expect(s.apply()[0].width).toBe(4);
    });
    it('does not resize a handle click with no movement',()=>{
        const s=setup();s.runtime.beginResize(event(109,59),'nw',['a'],selectionBounds([s.r.strokes[0]])!);s.runtime.finish(event(109,59));expect(s.apply()).toBe(s.r.strokes);
    });
    it('supports reverse marquee, latest strokes, Ctrl/Meta union and tiny background clicks',()=>{
        const s=setup();s.r.selectedIds=['b'];s.runtime.beginMarquee(event(160,110,{metaKey:true}));s.runtime.move(event(80,30));s.frame();
        expect(s.r.setSelectedIds).not.toHaveBeenCalled();expect(s.runtime.store.getSnapshot().marquee).toEqual({x0:30,y0:30,x1:-10,y1:-10});
        s.r.strokes=[...s.r.strokes,stroke('new',10)];s.runtime.finish(event(80,30));expect(s.ids()).toEqual(['b','a','new']);
        s.runtime.beginMarquee(event());s.runtime.finish(event(102,51));expect(s.ids()).toEqual([]);
        vi.mocked(s.r.setSelectedIds).mockClear();s.runtime.beginMarquee(event(100,50,{ctrlKey:true}));s.runtime.finish(event(102,51));expect(s.r.setSelectedIds).not.toHaveBeenCalled();
    });
    it.each(['project','unmount','hidden','tool','subtool','selection','deleted','geometry','width','lost-buttons','cancel'] as const)('rolls back preview on %s',kind=>{
        const s=setup();s.runtime.beginMove(event(),['a']);s.runtime.move(event(200,150));s.frame();
        if(kind==='project')s.r.document.replace('B',false);
        if(kind==='unmount')s.runtime.dispose();
        if(kind==='hidden')s.r.canvasRef={current:null};
        if(kind==='tool')s.r.activeTool='select';
        if(kind==='subtool')s.r.subTool='brush';
        if(kind==='selection')s.r.selectedIds=['b'];
        if(kind==='deleted')s.r.strokes=s.r.strokes.slice(1);
        if(kind==='geometry')s.r.strokes=[{...s.r.strokes[0],points:[{x:999,y:999}]},s.r.strokes[1]];
        if(kind==='width')s.r.strokes=[{...s.r.strokes[0],width:20},s.r.strokes[1]];
        if(kind==='lost-buttons')s.runtime.move(event(200,100,{buttons:0}));
        if(kind==='cancel')s.runtime.cancel();
        s.runtime.reconcile();s.runtime.finish(event(300,300));s.frame();expect(s.runtime.isActive()).toBe(false);expect(s.runtime.store.getPoints('a')).toBeUndefined();expect(s.r.setStrokes).not.toHaveBeenCalled();
    });
    it('guards deferred writes, preserves latest additions, and never resurrects geometry',()=>{
        const s=setup();s.runtime.beginMove(event(),['a']);s.runtime.finish(event(200,100));
        expect(s.apply([...s.r.strokes,stroke('new')])).toHaveLength(3);
        const conflict=[{...s.r.strokes[0],points:[{x:500,y:500}]}];expect(s.apply(conflict)).toBe(conflict);
        s.r.document.replace('B',false);expect(s.apply()).toBe(s.r.strokes);
    });
    it('completed commits survive a new ordinary gesture and are replay-stable',()=>{
        const s=setup();s.runtime.beginMove(event(),['a']);s.runtime.finish(event(200,100));const first=s.apply();
        s.runtime.beginMove(event(400,400),['a']);expect(s.apply()).toEqual(first);expect(s.apply()).toEqual(s.apply());
    });
    it('rejects missing IDs, invalid handles, duplicate starts, unready projects and right clicks',()=>{
        const s=setup();expect(s.runtime.beginMove(event(),['missing'])).toBe(false);expect(s.runtime.beginMove(event(0,0,{button:2}),['a'])).toBe(false);
        expect(s.runtime.beginResize(event(),'invalid',['a'],selectionBounds(s.r.strokes)!)).toBe(false);
        s.r.document.replace('B',true);expect(s.runtime.beginMarquee(event())).toBe(false);s.r.document.commit('B',false);
        expect(s.runtime.beginMove(event(),['a'])).toBe(true);expect(s.runtime.beginMarquee(event())).toBe(false);
    });
    it('owns pointer identity and ignores compatibility mouse events',()=>{
        const s=setup();const pen=event(100,50,{pointerId:7});s.runtime.beginMarquee(pen);
        s.runtime.move(event(500,500,{pointerId:8}));s.runtime.finish(event(500,500,{pointerId:8}));s.runtime.cancelPointer(event(0,0,{pointerId:8}) as PointerEvent);
        s.runtime.move(event(300,300));expect(s.queue.size).toBe(0);expect(s.runtime.isActive()).toBe(true);
        s.runtime.finish(event(180,120,{pointerId:7}));expect(s.ids()).toEqual(['a']);
    });
    it('does not commit the last preview when final coordinate conversion fails',()=>{
        const s=setup();s.runtime.beginMove(event(),['a']);s.runtime.move(event(200,100));s.frame();vi.mocked(s.r.toWorld).mockReturnValue(null);
        s.runtime.finish(event(500,500));expect(s.r.setStrokes).not.toHaveBeenCalled();expect(s.runtime.isActive()).toBe(false);
    });
    it('does not rescan an unchanged large document during native pointer movement',()=>{
        const s=setup();s.r.strokes=Array.from({length:1000},(_,i)=>stroke(String(i),i*100));s.r.selectedIds=s.r.strokes.map(stroke=>stroke.id);
        s.runtime.beginMove(event(),s.r.selectedIds);
        const map=vi.spyOn(s.r.strokes,'map'),find=vi.spyOn(s.r.strokes,'find'),filter=vi.spyOn(s.r.strokes,'filter');
        for(let i=1;i<=200;i++)s.runtime.move(event(100+i,50+i));
        expect(map).not.toHaveBeenCalled();expect(find).not.toHaveBeenCalled();expect(filter).not.toHaveBeenCalled();
        map.mockRestore();find.mockRestore();filter.mockRestore();
    });
});
