import { describe,it,expect,vi } from 'vitest';
import { createDoodleStrokeCommit } from '../doodleTool/doodleStrokeCommit';
import { eraserSplitStroke } from '../../utils/doodleGeometry';
import type { CanvasDoodleStroke } from '../canvasDoodle';

const source=():CanvasDoodleStroke=>({id:'stroke:中文',color:'blue',width:4,points:Array.from({length:11},(_,x)=>({x:x*10,y:0}))});
describe('eraser command identity and geometry',()=>{
    const command=(x:number,width=12)=>createDoodleStrokeCommit({mode:'eraser',points:[{x,y:0}],input:[{x,y:0,pressure:1}]},'red',3,width,()=> 'operation');
    it('keeps untouched stroke and document references',()=>{
        const previous=[source()];expect(command(500)(previous)).toBe(previous);
    });
    it('retains split geometry, style, and stable unique IDs on replay',()=>{
        const stroke=source(),previous=[stroke],apply=command(50),next=apply(previous);
        expect(next.map(s=>s.points)).toEqual(eraserSplitStroke(stroke.points,[{x:50,y:0}],6));
        expect(next).toHaveLength(2);expect(next.every(s=>s.width===4&&s.color==='blue')).toBe(true);
        expect(new Set(next.map(s=>s.id)).size).toBe(2);expect(apply(previous)).toEqual(next);
    });
    it('erases completely and applies to latest added strokes',()=>{
        expect(command(50,500)([source()])).toEqual([]);
        const latest={...source(),id:'latest',color:'green'};
        expect(command(50)([source(),latest])).toHaveLength(4);
    });
    it('allocates IDs outside the React updater',()=>{
        const generateId=vi.fn(()=> 'operation');
        const apply=createDoodleStrokeCommit({mode:'eraser',points:[{x:50,y:0}],input:[]},'red',3,12,generateId);
        apply([source()]);apply([source()]);expect(generateId).toHaveBeenCalledOnce();
    });
    it('does not grow child IDs with the length of their erased ancestor ID',()=>{
        const previous=[{...source(),id:'old-id'.repeat(1000)}];
        expect(command(50)(previous).every(stroke=>stroke.id.length<30)).toBe(true);
    });
});
