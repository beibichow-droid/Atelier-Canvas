import { describe, it, expect } from 'vitest';
import type { CanvasNode, HistoryItem } from '../../types';
import type { LightboxItem } from '../../components/UI/Lightbox';
import { legacyPrepare, legacyEnrich } from './fixtures/legacyLightboxPresentation';
import { healLightboxOriginal } from '../lightboxPresentation/healLightboxOriginal';
import { enrichLightboxItem } from '../lightboxPresentation/enrichLightboxItem';
import {
    acceptLightboxOriginal,
    hasDisplayableLightboxOriginal,
    hasReadyLightboxOriginal,
    markPendingOssLightboxIfNeeded,
} from '../lightboxPresentation/lightboxOriginalPolicy';
import { normalizeLightboxResolution, patchPresentedHistory, patchRecoveredHistory, recoveredLightbox } from '../lightboxPresentation/lightboxRecoveryPatches';
const base='https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/';
const original=base+'images/original.png',newer=base+'images/newer.png',thumb=base+'thumbnails/original-list.webp',video=base+'videos/movie.mp4';
const image=(extra:Partial<LightboxItem>={}):LightboxItem=>({id:'h',type:'image',url:'blob:local',...extra});
const node=(settings:Record<string,unknown>={},extra:Partial<CanvasNode>={}):CanvasNode=>({id:'h',type:'input-image',content:'blob:local',settings,x:0,y:0,width:100,height:100,...extra} as CanvasNode);
describe('shot clip lightbox presentation', () => {
    const clips = [
        node({ shotBreakdownClipStart: 0, shotBreakdownClipEnd: 1.8 }, { id: 'clip-a', content: video }),
        node({ shotBreakdownClipStart: 5, shotBreakdownClipEnd: 7.8 }, { id: 'clip-b', content: video }),
    ];
    it('uses the clicked node identity when multiple clips share the original video URL', () => {
        const saved = JSON.parse(JSON.stringify(clips)) as CanvasNode[];
        const item = enrichLightboxItem({ id: 'clip-b', type: 'video', url: video, _ossRemoteUrl: video,
            _globalOssUrlOnly: true }, saved);
        expect(item).toMatchObject({ type: 'video', url: video, clipStartSec: 5, clipEndSec: 7.8 });
        expect(enrichLightboxItem({ id: 'clip-a', type: 'video', url: video }, saved))
            .toMatchObject({ clipStartSec: 0, clipEndSec: 1.8 });
    });
    it('does not apply a clip window to the full source video or an unrelated history item', () => {
        for (const id of ['source', 'history']) {
            const item = { id, type: 'video' as const, url: video };
            expect(enrichLightboxItem(item, [...clips, node({}, { id: 'source', content: video })])).toEqual(item);
        }
    });
});
const cases:Array<[string,LightboxItem|null,CanvasNode[]]>=[
 ['closed/null',null,[]],['unmatched local',image(),[]],
 ['existing asset wins',image({_assetId:'own'}),[node({_assetId:'node'})]],
 ['local cache priority',image(),[node({_localCacheAssetId:'cache',_contentAssetId:'content',_assetId:'asset'})]],
 ['settings content ID',image(),[node({_contentAssetId:'content',_assetId:'asset'})]],
 ['node content ID',image(),[node({}, {_contentAssetId:'top'})]],
 ['content matching',image({id:'other'}),[node({_assetId:'matched'})]],
 ['color adjustment local',image({_globalOssUrlOnly:true,_ossRemoteUrl:original}),[node({colorAdjustOriginal:'blob:edited',colorAdjustLocalAssetId:'edited'})]],
 ['color adjustment direct',image(),[node({colorAdjustOriginal:'blob:edited'})]],
 ['video stays media',image({type:'video'}),[node({_assetId:'image'})]],
 ['compact original wins stale source',image({_globalOssUrlOnly:true,preferDisplayUrls:true,_ossRemoteUrl:original}),[node({_ossUrlOnlyMode:true,_ossRemoteUrl:newer})]],
 ['history original wins latest',image({_globalOssUrlOnly:true,_ossRemoteUrl:original,originalUrl:original}),[node({_ossUrlOnlyMode:true,_ossRemoteUrl:newer})]],
 ['OSS input local display',image(),[node({_ossUrlOnlyMode:true,_ossRemoteUrl:original})]],
 ['OSS input thumbnail',image({url:thumb}),[node({_ossUrlOnlyMode:true,_ossRemoteUrl:original},{content:thumb})]],
 ['own video original',image({type:'video',_globalOssUrlOnly:true,_ossRemoteUrl:video}),[]],
 ['video poster rejected',image({type:'video',_globalOssUrlOnly:true,_ossRemoteUrl:original,url:thumb}),[]],
 ['missing OSS original',image({_globalOssUrlOnly:true,url:'',_ossRemoteUrl:''}),[]],
 ['MJ distinct',image({_globalOssUrlOnly:true,mjImages:[original,newer],selectedMjImageIndex:1,url:thumb}),[]],
 ['MJ shared composite',image({_globalOssUrlOnly:true,mjImages:[original,original],url:thumb}),[]],
 ['pending failure',image({_globalOssUrlOnly:true,url:'pending-oss://failed'}),[]],
];
describe('lightbox synchronous extraction parity',()=>{
    it.each(cases)('%s matches both frozen legacy stages',(label,item,nodes)=>{
        expect(item ? healLightboxOriginal(item,nodes,true).item : null).toEqual(legacyPrepare(item,true,nodes));
        expect(enrichLightboxItem(item,nodes)).toEqual(legacyEnrich(item,nodes));
    });
});
describe('original acceptance and safe patching',()=>{
    it.each([thumb,base+'images/original-list.webp','https://bucket.oss-cn-hangzhou.aliyuncs.com/Generation%20History/images/fake','blob:local'])('rejects non-original %s',url=>{
        expect(acceptLightboxOriginal(url,'image')).toBe(false);
    });
    it('video never considers an image cover ready and accepts a playable original',()=>{
        expect(hasReadyLightboxOriginal(image({type:'video',_ossRemoteUrl:original}))).toBe(false);
        expect(hasReadyLightboxOriginal(image({type:'video',_ossRemoteUrl:video}))).toBe(true);
        expect(normalizeLightboxResolution({url:original,item:image() as HistoryItem},image({type:'video'}))).toBeNull();
        expect(normalizeLightboxResolution({url:video,item:image({_ossRemoteUrl:original}) as HistoryItem},image({type:'video'}))?.item._ossRemoteUrl).toBe(video);
    });
    it('keeps the existing MJ shared-composite readiness rule',()=>{
        expect(hasReadyLightboxOriginal(image({mjImages:[original,newer]}))).toBe(true);
        expect(hasReadyLightboxOriginal(image({mjImages:[original,original]}))).toBe(true);
        expect(hasReadyLightboxOriginal(image({mjImages:[original,newer,'']}))).toBe(false);
    });
    it('merges recovered media without replacing current prompt/progress and clears pending',()=>{
        const prev=image({prompt:'edited',progress:90,_ossLightboxPending:true}),result={url:original,item:image({prompt:'old',progress:10}) as HistoryItem};
        expect(recoveredLightbox(prev,result)).toMatchObject({url:original,originalUrl:original,prompt:'edited',progress:90,_ossLightboxPending:false,_assetId:undefined});
    });
    it('preserves latest history content and list cover during original writeback',()=>{
        const h={...image({url:thumb,prompt:'latest',progress:99}),id:'h'} as HistoryItem;
        const untouched={...h,id:'other'};
        const result=patchRecoveredHistory([h,untouched],'h',{url:original,item:{...h,prompt:'stale',mjImages:[original,newer]}});
        expect(result[0]).toMatchObject({url:thumb,_ossRemoteUrl:original,originalUrl:original,prompt:'latest',progress:99,mjImages:[original,newer]});
        expect(result[1]).toBe(untouched);
        expect(patchPresentedHistory(result,image({_globalOssUrlOnly:true,_ossRemoteUrl:original}))).toBe(result);
        expect(patchPresentedHistory(result,image({type:'video',_globalOssUrlOnly:true,_ossRemoteUrl:thumb}))).toBe(result);
    });
    it('normalizes a server-scaled source before writing the history original',()=>{
        const previous=[image() as HistoryItem];
        const patched=patchPresentedHistory(previous,image({_globalOssUrlOnly:true,_ossRemoteUrl:original+'?x-oss-process=image/resize,w_512'}));
        expect(patched[0]._ossRemoteUrl).toBe(original);
    });
});
describe('pending OSS thumbnail lightbox guard', () => {
    it('marks an open OSS-only item with only a thumbnails/ cover as pending instead of letting Lightbox fail', () => {
        const earlyThumb = image({
            id: '598880-3-e4t0hhxno',
            url: thumb,
            _globalOssUrlOnly: true,
            _ossThumbnailUrl: thumb,
            ossUploaded: false,
            preferDisplayUrls: undefined,
        });
        expect(hasDisplayableLightboxOriginal(earlyThumb)).toBe(false);
        const presented = markPendingOssLightboxIfNeeded(earlyThumb, true);
        expect(presented).toMatchObject({
            id: '598880-3-e4t0hhxno',
            url: thumb,
            thumbnailUrl: thumb,
            _ossLightboxPending: true,
        });
    });

    it('clears pending once an acceptable images/ original is present and never blocks failed or closed items', () => {
        const ready = image({ _globalOssUrlOnly: true, url: original, _ossRemoteUrl: original });
        expect(markPendingOssLightboxIfNeeded(ready, true)).toBe(ready);

        const failedPending = image({ _globalOssUrlOnly: true, url: 'pending-oss://failed', _ossLightboxPending: false });
        expect(markPendingOssLightboxIfNeeded(failedPending, true)).toBe(failedPending);

        const failedTask = image({ _globalOssUrlOnly: true, url: thumb, status: 'failed' });
        expect(markPendingOssLightboxIfNeeded(failedTask, true)).toBe(failedTask);

        const closed = image({ _globalOssUrlOnly: true, url: thumb });
        expect(markPendingOssLightboxIfNeeded(closed, false)).toBe(closed);

        const local = image({ url: 'blob:local' });
        expect(markPendingOssLightboxIfNeeded(local, true)).toBe(local);
    });

    it('checks the active MJ slot and allows direct vendor video playback without blocking', () => {
        const readySlot = image({ _globalOssUrlOnly: true, mjImages: [original, ''], selectedMjImageIndex: 0, url: thumb });
        expect(markPendingOssLightboxIfNeeded(readySlot, true)).toBe(readySlot);

        const missingSlot = image({ _globalOssUrlOnly: true, mjImages: [original, ''], selectedMjImageIndex: 1, url: thumb });
        expect(markPendingOssLightboxIfNeeded(missingSlot, true)?._ossLightboxPending).toBe(true);

        const vendorVideo = image({ type: 'video', _globalOssUrlOnly: true, url: 'https://cdn.example.com/clip.mp4' });
        expect(markPendingOssLightboxIfNeeded(vendorVideo, true)).toBe(vendorVideo);

        const coverOnlyVideo = image({ type: 'video', _globalOssUrlOnly: true, url: thumb, _ossRemoteUrl: original });
        expect(markPendingOssLightboxIfNeeded(coverOnlyVideo, true)?._ossLightboxPending).toBe(true);
    });
});
