import { describe, it, expect } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../types';
import { buildMediaSendNodes } from '../mediaSend/mediaSendNodes';
import { captureMediaSendRequest } from '../mediaSend/mediaSendRequest';
const drop = { content: 'preview', settings: { _localCacheAssetId: 'full', _ossRemoteUrl: 'original' }, mediaType: 'image' as const };
describe('preview insertion plan', () => {
    it.each([1, 2, 3, 4, 5, 9])('preserves grid layout for %i images', count => {
        const req = captureMediaSendRequest(['url'], null, [], { x: 1000, y: 800 });
        const nodes = buildMediaSendNodes(req, Array(count).fill(drop), Array.from({length:count}, (_, i) => String(i)), []);
        const cols = count <= 4 ? 2 : 3, rows = Math.ceil(count / cols);
        expect(nodes[0]).toMatchObject({x:1000-(count===1?320:cols*420-100)/2,y:800-(count===1?280:rows*380-100)/2,width:320,height:280});
        nodes.forEach((n,i) => { expect(n.x-nodes[0].x).toBe(i%cols*420); expect(n.y-nodes[0].y).toBe(Math.floor(i/cols)*380); });
    });
    it('names against latest source and all siblings, preserving original metadata and prompt', () => {
        const item = { type:'image', status:'completed', modelName:'test', sourceNodeId:'source', prompt:'prompt' } as HistoryItem;
        const source = {id:'source',nodeName:'最新来源',content:'new-result'} as CanvasNode;
        const nodes = buildMediaSendNodes(captureMediaSendRequest(['a','b'],item,[],{x:0,y:0}),[drop,drop],['a','b'],[source]);
        expect(nodes.map(n=>n.nodeName)).toEqual(['最新来源-1','最新来源-2']);
        expect(nodes[0]).toMatchObject({content:'preview',_contentAssetId:'full',prompt:'prompt',settings:{_ossRemoteUrl:'original',mediaType:'image'}});
        expect(source.content).toBe('new-result');
    });
    it('names each drop from its own history item when batch-sending', () => {
        const req = captureMediaSendRequest(['a','b'], null, [], {x:0,y:0});
        const nodes = buildMediaSendNodes(req, [
            { ...drop, history: { type:'image', status:'completed', modelName:'m', prompt:'角色A' } as HistoryItem },
            { ...drop, history: { type:'image', status:'completed', modelName:'m', prompt:'角色B' } as HistoryItem },
        ], ['a','b'], []);
        expect(nodes.map(n => n.nodeName)).toEqual(['角色A','角色B']);
        expect(nodes.map(n => n.prompt)).toEqual(['角色A','角色B']);
    });
    it('preserves poster and does not invent asset IDs for OSS-only drops', () => {
        const nodes = buildMediaSendNodes(captureMediaSendRequest(['a'],null,[],{x:0,y:0}),[{content:'remote',settings:{_ossUrlOnlyMode:true},mediaType:'video',videoPosterUrl:'poster'}],['a'],[]);
        expect(nodes[0]).toMatchObject({videoPosterUrl:'poster',settings:{mediaType:'video'}}); expect(nodes[0]._contentAssetId).toBeUndefined();
    });
    it('freezes invocation arrays and point and restricts upstream to generation nodes', () => {
        const urls=['a'], world={x:10,y:20}, gen={id:'gen',type:'gen-image'} as CanvasNode;
        const request = captureMediaSendRequest(urls,{type:'image',id:'gen',_assetId:'asset'},[gen],world);
        urls[0]='b'; world.x=999;
        expect(request).toMatchObject({urls:['a'],world:{x:10,y:20},sourceNode:gen,assetId:'asset'});
        expect(captureMediaSendRequest(['',' a '],null,[gen],world)).toMatchObject({urls:['a'],history:null,assetId:undefined,sourceNode:undefined});
    });
});
