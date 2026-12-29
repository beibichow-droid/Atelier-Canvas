import {expect,it,vi} from 'vitest';
import {validateUiLayer,decodeBotAudioDuration,packageBotVideoAssets} from './studioBotAdAssets';
const f=vi.hoisted(()=>({pixels:new Uint8ClampedArray(),saved:new Map<string,Uint8Array>(),corruptArchive:false}));
vi.mock('@tauri-apps/plugin-fs',()=>({readFile:async(path:string)=>path.endsWith('.zip')&&f.corruptArchive?new Uint8Array([0]):f.saved.get(path)||new Uint8Array([1,2,3])}));
vi.mock('../../utils/localSkillWorkspace',()=>({readLocalSkillImageFile:async()=>new Blob(),readLocalSkillVideoFile:async()=>new Blob(),readLocalSkillAudioFile:async()=>new Blob([new Uint8Array([1])]),resolveInsideLocalSkillRoot:(_r:string,p:string)=>p,toLocalSkillRelPath:(_r:string,p:string)=>p}));
vi.mock('../../features/cutoutRepair/repairMedia',()=>({repairCanvas:()=>({ctx:{canvas:{width:10,height:1},drawImage:()=>{},getImageData:()=>({data:f.pixels})}})}));
vi.mock('../../services/oneClickLayerSplitRuntime',()=>({transparentizeLayer:vi.fn()}));
vi.mock('../../utils/image',()=>({getVideoMetadata:async()=>({duration:6.1,w:832,h:480})}));
vi.mock('../../utils/harnessWorkspaceArtifacts',()=>({saveHarnessWorkspaceFile:async(_root:string,path:string,bytes:Uint8Array)=>{f.saved.set(path,bytes);return path;}}));
it('decodes local narration bytes without routing a blob URL through the remote-only duration probe',async()=>{
    const close=vi.fn(),decode=vi.fn().mockResolvedValueOnce({duration:4.295719}).mockRejectedValueOnce(new Error('corrupt')).mockResolvedValueOnce({duration:NaN});
    vi.stubGlobal('AudioContext',class{close=close;decodeAudioData=decode;});
    try {
        const file=new Blob([new Uint8Array([73,68,51])],{type:'audio/mpeg'});
        expect(await decodeBotAudioDuration(file)).toBe(4.295719);expect(decode.mock.calls[0][0]).toBeInstanceOf(ArrayBuffer);
        await expect(decodeBotAudioDuration(file)).rejects.toThrow('corrupt');await expect(decodeBotAudioDuration(file)).rejects.toThrow('有效解码');expect(close).toHaveBeenCalledTimes(3);
    } finally {vi.unstubAllGlobals();}
});
it('accepts source crop and precise UI contours but refuses escaped and malformed masks',()=>{
    expect(()=>validateUiLayer({id:'roster',box:[.1,.1,.5,.6],ellipses:[[.5,.5,.45,.45]]})).not.toThrow();
    expect(()=>validateUiLayer({id:'controls',box:[0,0,1,1],polygons:[[[0,0],[.5,.1],[.9,.9]]]})).not.toThrow();
    expect(()=>validateUiLayer({id:'subtitle',box:[0,0,1,1],mask_path:'outputs/mask.png'})).not.toThrow();
    expect(()=>validateUiLayer({id:'subtitle',box:[0,0,1,1],mask_path:' '})).toThrow();
    expect(()=>validateUiLayer({id:'subtitle',box:[0,0,1,1],mask_path:'outputs/mask.png',ellipses:[[.5,.5,.4,.4]]})).toThrow();
    for(const layer of [{id:'../escape',box:[0,0,1,1]},{id:'bad',box:[0,0,2,1]},{id:'bad',box:[.5,0,.4,1]},{id:'bad',box:[0,0,1,1],polygons:[[[0,0],[2,1],[1,0]]]},{id:'bad',box:[0,0,1,1],ellipses:[[.5,.5,0,.5]]}])expect(()=>validateUiLayer(layer)).toThrow();
});
it.each(['green','blue','transparent','none'] as const)('packages %s whole-screen UI and one shared narration without forcing per-shot audio',async mode=>{
    f.saved.clear();f.corruptArchive=false;f.pixels=new Uint8ClampedArray(Array.from({length:10},(_,i)=>i===9?[255,255,255,255]:mode==='green'?[0,255,0,255]:mode==='blue'?[0,0,255,255]:[0,0,0,0]).flat());
    const decode=vi.fn(async()=>({duration:11.5}));
    vi.stubGlobal('AudioContext',class{close=vi.fn();decodeAudioData=decode;});
    vi.stubGlobal('createImageBitmap',async()=>({width:10,height:1,close:()=>{}}));
    vi.stubGlobal('URL',{createObjectURL:()=> 'blob:local-video',revokeObjectURL:()=>{}});
    vi.stubGlobal('crypto',{subtle:{digest:async()=>new Uint8Array(32).buffer}});
    try {
        const ui=mode==='none'?[]:['ui.png'];const ui_background=mode==='none'?undefined:mode;
        const result=await packageBotVideoAssets('root','out',{narration_path:'narration.mp3',shots:[{shot_id:'intro',start:0,end:6,video_path:'intro.mp4',ui_paths:ui,ui_background},{shot_id:'reveal',start:6,end:12,video_path:'reveal.mp4',ui_paths:ui,ui_background}]},new AbortController().signal);
        const manifest=JSON.parse(new TextDecoder().decode(f.saved.get(result.details.manifest)));
        expect(result.details.archiveVerified).toBe(true);expect(manifest.narration).toBe('narration.mp3');expect(decode).toHaveBeenCalledTimes(1);expect(manifest.files.filter((p:string)=>p.endsWith('.mp3'))).toEqual(['narration.mp3']);expect(manifest.shots).toHaveLength(2);
        const {default:JSZip}=await import('jszip');const archive=await JSZip.loadAsync(f.saved.get(result.details.archive)!);expect(Object.keys(archive.files)).toContain('narration.mp3');expect(manifest.shots[0].ui_background).toBe(ui_background);
        if(mode==='green') {
            await expect(packageBotVideoAssets('root','out',{narration_path:'narration.mp3',shots:[{shot_id:'wrong',start:0,end:6,video_path:'intro.mp4',ui_paths:ui,ui_background:'blue'}]},new AbortController().signal)).rejects.toThrow('蓝幕');
            f.pixels=new Uint8ClampedArray(Array(10).fill([0,255,0,255]).flat());
            await expect(packageBotVideoAssets('root','out',{narration_path:'narration.mp3',shots:[{shot_id:'blank',start:0,end:6,video_path:'intro.mp4',ui_paths:ui,ui_background:'green'}]},new AbortController().signal)).rejects.toThrow('UI内容');
        }
        if(mode==='none') {
            f.corruptArchive=true;
            await expect(packageBotVideoAssets('root','out',{narration_path:'narration.mp3',shots:[{shot_id:'corrupt',start:0,end:6,video_path:'intro.mp4',ui_paths:[]}]},new AbortController().signal)).rejects.toThrow();
        }
    } finally {vi.unstubAllGlobals();}
});
