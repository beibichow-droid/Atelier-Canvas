import { expect, it } from 'vitest';
import { collectProjectMemoryEvidence, selectProjectMemorySourceSession } from './collectProjectMemoryEvidence';
import type { ChatSession } from '../types';
import type { ProductionRecipe } from '../utils/productionRecipe';
it('keeps distinct image attachments in the same message and filters transient thumbnail URLs',()=>{
 const session={id:'chat',messages:[{id:'m',content:'reference',files:[{isImage:true,name:'a.png',preview:'blob:transient',url:'https://test/a'},{isImage:true,name:'b.png',preview:'data:transient',url:'https://test/b'}]}]} as ChatSession;
 const evidence=collectProjectMemoryEvidence({currentProjectId:'p',nodes:[],history:[],productionRecipes:[],projectMemorySourceSession:session});
 expect(evidence.map(e=>e.id)).toEqual(['evidence-chat-m-1','evidence-chat-m-2']);
 expect(evidence.map(e=>e.thumbnailUrl)).toEqual(['https://test/a','https://test/b']);
});
it('limits recipes to the current project and deduplicates source identities',()=>{
 const recipes=[{id:'other',projectId:'q',name:'other'},{id:'a',projectId:'p',name:'a'},{id:'a',projectId:'p',name:'duplicate'},{id:'b',projectId:'p',name:'b'}] as ProductionRecipe[];
 expect(collectProjectMemoryEvidence({currentProjectId:'p',nodes:[],history:[],productionRecipes:recipes}).map(e=>e.sourceId)).toEqual(['a','b']);
});
it('keeps only the three most recent visual messages in reverse order',()=>{
 const session={id:'s',messages:[1,2,3,4].map(id=>({id:String(id),content:'x',files:[{isImage:true,name:'x.png',url:'https://test/x'}]}))} as ChatSession;
 expect(collectProjectMemoryEvidence({currentProjectId:null,nodes:[],history:[],productionRecipes:[],projectMemorySourceSession:session}).map(e=>e.sourceId)).toEqual(['4','3','2']);
});

it('prefers the current contextual session then the last matching project agent',()=>{
 const sessions=[{id:'a',mode:'agent',projectId:'p',agentContextLog:[]},{id:'b',mode:'agent',projectId:'q',agentContextLog:[]},{id:'c',mode:'agent',projectId:'p',agentContextLog:[]}] as unknown as ChatSession[];
 expect(selectProjectMemorySourceSession(sessions,'a','p')).toBe(sessions[0]);
 expect(selectProjectMemorySourceSession(sessions,'missing','p')).toBe(sessions[2]);
 expect(selectProjectMemorySourceSession(sessions,'missing','none')).toBeUndefined();
});
