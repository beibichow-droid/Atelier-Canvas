import { beforeEach,afterEach,describe,it,expect,vi } from 'vitest';
import { attachTextToolEvents, isTextEditableTarget } from '../textTool/textToolEvents';
const listeners=()=>{const map=new Map<string,EventListener>();return {map,addEventListener:vi.fn((name,fn)=>map.set(name,fn)),removeEventListener:vi.fn((name)=>map.delete(name))};};
describe('text tool event routing',()=>{
    beforeEach(()=>{vi.stubGlobal('window',listeners());vi.stubGlobal('document',{...listeners(),hidden:false});vi.stubGlobal('Node',class {});});
    afterEach(()=>vi.unstubAllGlobals());
    function setup(){
        const r={selectedId:'text',editingId:null,canvasRef:{current:{contains:()=>false}},setBoxes:vi.fn(),setSelectedId:vi.fn()};
        const runtime={isActive:vi.fn(()=>true),cancel:vi.fn(),move:vi.fn(),finish:vi.fn(),guard:()=>()=>true};
        const detach=attachTextToolEvents(()=>r as any,runtime as any);
        const emit=(name:string,e:unknown)=>(window as any).map.get(name)(e);return {r,runtime,detach,emit};
    }
    it('routes movement/release outside the canvas and cancels lost buttons',()=>{
        const s=setup();s.emit('mousemove',{buttons:1,clientX:10,clientY:20});expect(s.runtime.move).toHaveBeenCalledWith({x:10,y:20});
        s.emit('mouseup',{button:0,clientX:20,clientY:30,target:null});expect(s.runtime.finish).toHaveBeenCalledWith({x:20,y:30},false);
        s.emit('mousemove',{buttons:0});expect(s.runtime.cancel).toHaveBeenCalledOnce();
    });
    it.each(['INPUT','TEXTAREA','SELECT'])('protects native editing in %s',tagName=>{
        const s=setup(),event={key:'Delete',target:{tagName},preventDefault:vi.fn(),stopPropagation:vi.fn()};
        s.emit('keydown',event);expect(s.r.setBoxes).not.toHaveBeenCalled();expect(event.preventDefault).not.toHaveBeenCalled();
    });
    it('protects contenteditable and deletes only the selected annotation',()=>{
        expect(isTextEditableTarget({isContentEditable:true} as any)).toBe(true);
        const s=setup(),event={key:'Delete',target:{tagName:'DIV'},preventDefault:vi.fn(),stopPropagation:vi.fn()};
        s.emit('keydown',event);expect(event.preventDefault).toHaveBeenCalledOnce();
        expect(s.r.setBoxes.mock.calls[0][0]([{id:'text'},{id:'other'}])).toEqual([{id:'other'}]);
    });
    it('cleans listeners and handles escape, blur, pointer cancellation, visibility',()=>{
        const s=setup(),event={key:'Escape',preventDefault:vi.fn(),stopPropagation:vi.fn()};
        s.emit('keydown',event);s.emit('blur',{});s.emit('pointercancel',{});(document as any).hidden=true;(document as any).map.get('visibilitychange')();
        expect(s.runtime.cancel).toHaveBeenCalledTimes(4);s.detach();expect((window as any).map.size).toBe(0);expect((document as any).map.size).toBe(0);
    });
});
