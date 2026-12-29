import { describe, it, expect, vi } from 'vitest';
import type { CanvasTextBox } from '../canvasDoodle';
import { createGenerationDocumentSession } from '../generation/generationDocumentSession';
import { createTextToolRuntime } from '../textTool/textToolRuntime';
import { createDrawnTextBox } from '../textTool/textToolGeometry';
import type { TextToolBindings, TextFrameServices } from '../textTool/textToolTypes';
const box=():CanvasTextBox=>createDrawnTextBox('old',{startX:50,startY:60,endX:200,endY:130},true);
function setup(){
    const document=createGenerationDocumentSession();document.commit('A',false);let id=0;
    const view={x:100,y:50,zoom:2};
    const r:TextToolBindings={document,canvasRef:{current:{} as HTMLDivElement},boxes:[box()],activeTool:'text-create',dark:true,selectedId:'old',editingId:null,
        setBoxes:vi.fn(),setSelectedId:vi.fn(),setEditingId:vi.fn(),setActiveTool:vi.fn(),skipClick:{current:false},generateId:vi.fn(()=> 'n'+ ++id),
        toWorld:vi.fn((x,y)=>({x:(x-view.x)/view.zoom,y:(y-view.y)/view.zoom}))};
    const queue=new Map<number,FrameRequestCallback>();let fid=0;
    const frames:TextFrameServices={request:vi.fn(cb=>{queue.set(++fid,cb);return fid;}),cancel:vi.fn(id=>{queue.delete(id);})};
    const runtime=createTextToolRuntime(()=>r,frames);runtime.activate();document.subscribe(runtime.cancel);
    const frame=()=>{const list=[...queue.values()];queue.clear();list.forEach(fn=>fn(0));};
    const apply=(prev=r.boxes)=>(vi.mocked(r.setBoxes).mock.calls.at(-1)![0] as (p:CanvasTextBox[])=>CanvasTextBox[])(prev);
    const element={style:{left:'50px',top:'60px',transform:'',willChange:''}} as unknown as HTMLDivElement;
    return {r,view,frames,queue,runtime,frame,apply,element};
}
describe('text tool transaction and frame boundary',()=>{
    it('coalesces hundreds of creation moves without document or selection writes',()=>{
        const s=setup();s.runtime.beginCreate({x:300,y:250});vi.clearAllMocks();
        for(let i=0;i<200;i++)s.runtime.move({x:400+i,y:300+i});
        expect(s.frames.request).toHaveBeenCalledOnce();expect(s.r.setBoxes).not.toHaveBeenCalled();expect(s.r.setSelectedId).not.toHaveBeenCalled();
        s.frame();expect(s.runtime.store.getDraft()).toEqual({startX:100,startY:100,endX:249.5,endY:224.5});
    });
    it('commits terminal mouseup coordinates once even before the queued frame runs',()=>{
        const s=setup();s.runtime.beginCreate({x:500,y:450});s.runtime.move({x:300,y:250});
        expect(s.runtime.finish({x:100,y:50},true)).toBe(true);expect(s.runtime.finish({x:900,y:900})).toBe(false);
        expect(s.queue.size).toBe(0);expect(s.apply().at(-1)).toMatchObject({id:'n1',x:0,y:0,width:200,height:200,fontSize:48,color:'#f4f4f5'});
        expect(s.r.setBoxes).toHaveBeenCalledOnce();expect(s.r.generateId).toHaveBeenCalledOnce();expect(s.r.skipClick.current).toBe(true);
        expect(s.runtime.store.getDraft()).toBeNull();
    });
    it('preserves minimum size/light theme and stable ID under React updater replay',()=>{
        const s=setup();s.r.dark=false;s.runtime.beginCreate({x:300,y:250});s.runtime.finish({x:300,y:250});
        expect(s.apply().at(-1)).toMatchObject({width:140,height:56,color:'#111111',text:'',fontFamily:'sans',align:'left'});
        expect(s.apply()).toEqual(s.apply());expect(s.r.generateId).toHaveBeenCalledOnce();
    });
    it('does not discard a completed queued creation when another gesture starts',()=>{
        const s=setup();s.runtime.beginCreate({x:300,y:250});s.runtime.finish({x:400,y:350});
        const update=vi.mocked(s.r.setBoxes).mock.calls[0][0] as (p:CanvasTextBox[])=>CanvasTextBox[];
        s.runtime.beginCreate({x:700,y:700});expect(update([])).toHaveLength(1);
    });
    it('moves DOM only and commits coordinates over the latest document text',()=>{
        const s=setup();s.r.activeTool='select';s.runtime.beginDrag(box(),s.element,{x:300,y:250});s.runtime.move({x:500,y:450});s.frame();
        expect(s.element.style.transform).toBe('translate3d(100px, 100px, 0)');expect(s.r.setBoxes).not.toHaveBeenCalled();
        s.runtime.finish({x:600,y:450});
        expect(s.apply([{...box(),text:'latest edit',bold:true}])[0]).toMatchObject({x:200,y:160,text:'latest edit',bold:true});
        expect(s.element.style.transform).toBe('');expect(s.runtime.store.getDraggingId()).toBeNull();
    });
    it('accounts for viewport pan/zoom changes during dragging',()=>{
        const s=setup();s.r.activeTool='select';s.runtime.beginDrag(box(),s.element,{x:300,y:250});
        s.view.x=200;s.view.y=100;s.view.zoom=4;s.runtime.finish({x:800,y:900});
        expect(s.apply()[0]).toMatchObject({x:100,y:160});
    });
    it('avoids rewriting the document for a click without movement',()=>{
        const s=setup();s.r.activeTool='select';s.runtime.beginDrag(box(),s.element,{x:300,y:250});s.runtime.finish({x:300,y:250});
        expect(s.apply()).toBe(s.r.boxes);
    });
    it.each(['cancel','project','unmount','canvas_removed','tool_changed'] as const)('rolls back dragging and discards work on %s',action=>{
        const s=setup();s.r.activeTool='select';s.runtime.beginDrag(box(),s.element,{x:300,y:250});s.runtime.move({x:500,y:450});s.frame();
        if(action==='cancel')s.runtime.cancel();
        if(action==='project')s.r.document.replace('B',false);
        if(action==='unmount')s.runtime.dispose();
        if(action==='canvas_removed'){s.r.canvasRef={current:null};s.runtime.reconcile();}
        if(action==='tool_changed'){s.r.activeTool='doodle';s.runtime.reconcile();}
        expect(s.runtime.isActive()).toBe(false);expect(s.element.style.transform).toBe('');expect(s.r.setBoxes).not.toHaveBeenCalled();expect(s.queue.size).toBe(0);
    });
    it('guards completed but deferred document and selection updaters after project switch',()=>{
        const s=setup();s.runtime.beginCreate({x:300,y:250});s.runtime.finish({x:400,y:350});s.r.document.replace('B',false);
        expect(s.apply()).toBe(s.r.boxes);
        const selected=vi.mocked(s.r.setSelectedId).mock.calls[0][0] as (s:string)=>string;expect(selected('new')).toBe('new');
    });
    it('cancels rather than committing a stale endpoint when coordinate conversion fails',()=>{
        const s=setup();s.runtime.beginCreate({x:300,y:250});vi.mocked(s.r.toWorld).mockReturnValue(null);
        s.runtime.finish({x:400,y:350});expect(s.r.setBoxes).not.toHaveBeenCalled();expect(s.runtime.isActive()).toBe(false);
    });
    it('rejects unavailable documents and removed text boxes',()=>{
        const s=setup();s.r.document.replace('B',true);expect(s.runtime.beginCreate({x:0,y:0})).toBe(false);
        s.r.document.commit('B',false);s.r.boxes=[];expect(s.runtime.beginDrag(box(),s.element,{x:0,y:0})).toBe(false);
    });
});
