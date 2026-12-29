import { describe,it,expect,vi } from 'vitest';
import { createTextToolStore } from '../textTool/textToolStore';
import { createDrawnTextBox, textDraftRect } from '../textTool/textToolGeometry';
describe('text transient state and geometry',()=>{
    it('keeps stable snapshots for unchanged values and independent drag selection',()=>{
        const s=createTextToolStore(),listener=vi.fn(),off=s.subscribe(listener);
        const draft={startX:1,startY:2,endX:3,endY:4};s.setDraft(draft);s.setDraft({...draft});
        expect(s.getDraft()).toBe(draft);expect(listener).toHaveBeenCalledOnce();expect(s.getDraggingId()).toBeNull();
        s.setDraggingId('a');s.setDraft(null);expect(s.getDraggingId()).toBe('a');
        off();listener.mockClear();s.setDraggingId(null);expect(listener).not.toHaveBeenCalled();
    });
    it('normalizes reverse drawing independently from minimum document dimensions',()=>{
        const draft={startX:100,startY:90,endX:20,endY:40};
        expect(textDraftRect(draft)).toEqual({x:20,y:40,width:80,height:50});
        expect(createDrawnTextBox('id',draft,true)).toMatchObject({x:20,y:40,width:140,height:56,bold:false,underline:false,strike:false,italic:false});
    });
});
