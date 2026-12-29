import { readFile } from '@tauri-apps/plugin-fs';
import { readLocalSkillImageFile, readLocalSkillVideoFile, readLocalSkillAudioFile, resolveInsideLocalSkillRoot, toLocalSkillRelPath } from '../../utils/localSkillWorkspace';
import { repairCanvas, repairBlob } from '../../features/cutoutRepair/repairMedia';
import { transparentizeLayer } from '../../services/oneClickLayerSplitRuntime';
import { saveHarnessWorkspaceFile } from '../../utils/harnessWorkspaceArtifacts';
import { getVideoMetadata } from '../../utils/image';

type UiLayer = { id: string; box: number[]; polygons?: number[][][]; ellipses?: number[][]; mask_path?: string };
export function validateUiLayer(layer: UiLayer) {
    if (!/^[\w-]{1,64}$/.test(layer.id || '') || !Array.isArray(layer.box) || layer.box.length !== 4 || layer.box.some(v=>!Number.isFinite(v)||v<0||v>1) || layer.box[2]<=layer.box[0] || layer.box[3]<=layer.box[1]) throw new Error('UI图层须提供固定id及0–1范围有效裁剪框');
    const point = (p:number[]) => Array.isArray(p) && p.length===2 && p.every(v=>Number.isFinite(v)&&v>=0&&v<=1);
    if (layer.polygons && (!layer.polygons.length || layer.polygons.some(poly=>poly.length<3||poly.some(p=>!point(p))))) throw new Error('UI轮廓点须在裁剪框内，范围0–1');
    if (layer.ellipses?.some(e=>e.length!==4||e.some(v=>!Number.isFinite(v)||v<0||v>1)||e[2]<=0||e[3]<=0)) throw new Error('UI椭圆须提供框内中心及正半径，范围0–1');
    if (layer.mask_path !== undefined && (typeof layer.mask_path !== 'string' || !layer.mask_path.trim() || layer.polygons || layer.ellipses)) throw new Error('本地蒙版须填独立PNG路径，不与轮廓点混用');
}

/** Preserve source RGB; only the local cutout/explicit shape supplies alpha. */
export async function extractBotUiLayers(root:string, outputDir:string, input:{path:string;shot_id:string;layers:UiLayer[]},signal:AbortSignal) {
    if (!/^[\w-]{1,64}$/.test(input.shot_id||'') || !Array.isArray(input.layers) || !input.layers.length || input.layers.length>80 || new Set(input.layers.map(l=>l.id)).size!==input.layers.length) throw new Error('每镜提供1–80个不重复UI图层');
    input.layers.forEach(validateUiLayer);
    const file=await readLocalSkillImageFile(root,input.path), source=await createImageBitmap(file);
    const artifacts:string[]=[], layers=[];
    try {
        for (const layer of input.layers) {
            signal.throwIfAborted();
            const x=Math.floor(layer.box[0]*source.width), y=Math.floor(layer.box[1]*source.height), width=Math.ceil(layer.box[2]*source.width)-x, height=Math.ceil(layer.box[3]*source.height)-y;
            const {canvas,ctx}=repairCanvas(width,height);ctx.drawImage(source,-x,-y);
            const original=ctx.getImageData(0,0,width,height), mask=repairCanvas(width,height);
            if (layer.mask_path) {
                const cut=await createImageBitmap(await readLocalSkillImageFile(root,layer.mask_path));
                try {if(cut.width!==width||cut.height!==height)throw new Error(`${layer.id}蒙版尺寸须等于裁剪框${width}×${height}`);mask.ctx.drawImage(cut,0,0);} finally {cut.close();}
            } else if (layer.polygons || layer.ellipses) {
                mask.ctx.fillStyle='#fff'; mask.ctx.beginPath();
                for (const polygon of layer.polygons||[]) { polygon.forEach((p,i)=>i?mask.ctx.lineTo(p[0]*width,p[1]*height):mask.ctx.moveTo(p[0]*width,p[1]*height));mask.ctx.closePath(); }
                for (const [cx,cy,rx,ry] of layer.ellipses||[]) {mask.ctx.moveTo((cx+rx)*width,cy*height);mask.ctx.ellipse(cx*width,cy*height,rx*width,ry*height,0,0,Math.PI*2);}
                mask.ctx.fill();
            } else {
                const cut=await createImageBitmap(await transparentizeLayer(await repairBlob(canvas),'subject'));
                mask.ctx.drawImage(cut,0,0,width,height);cut.close();
            }
            signal.throwIfAborted();
            const alpha=mask.ctx.getImageData(0,0,width,height).data;
            let visible=0, transparent=0;
            for (let i=3;i<original.data.length;i+=4) {original.data[i]=Math.round(original.data[i]*alpha[i]/255); if(original.data[i]>32)visible++;if(original.data[i]<16)transparent++;}
            if (!visible || transparent<width*height*.001) throw new Error(`${layer.id}未获得有效透明边界；请调整框、提供准确轮廓或选择抠图方式，不能用不透明截图冒充透明UI`);
            ctx.putImageData(original,0,0);
            const path=await saveHarnessWorkspaceFile(root,`${outputDir}/ui/${input.shot_id}/${layer.id}.png`,new Uint8Array(await (await repairBlob(canvas)).arrayBuffer()));
            artifacts.push(path);layers.push({id:layer.id,path,x,y,width,height,sourceWidth:source.width,sourceHeight:source.height,visiblePixels:visible,transparentPixels:transparent});
        }
        const manifest=await saveHarnessWorkspaceFile(root,`${outputDir}/ui/${input.shot_id}/layers.json`,new TextEncoder().encode(JSON.stringify({source:input.path,shotId:input.shot_id,layers},null,2)));
        return {details:{manifest,layers,note:'PNG保留原图RGB，仅改变alpha；位置按原视频画幅记录，供后期拼装。未补全被遮挡内容。'},artifacts:[...artifacts,manifest]};
    } finally {source.close();}
}

type AssetShot = {shot_id:string;start:number;end:number;video_path:string;ui_paths:string[];ui_background?:'green'|'blue'|'transparent';voice_path?:string};
export async function decodeBotAudioDuration(file:Blob):Promise<number> {
    const context=new AudioContext();
    try {const {duration}=await context.decodeAudioData(await file.arrayBuffer());if(!Number.isFinite(duration)||duration<=0)throw new Error('音频未得到有效解码时长');return duration;}
    finally {void context.close();}
}
export async function packageBotVideoAssets(root:string,outputDir:string,input:{shots:AssetShot[];narration_path?:string;documents?:string[]},signal:AbortSignal) {
    if (!Array.isArray(input.shots)||!input.shots.length||input.shots.length>100) throw new Error('请提供实际分镜素材');
    const files=new Set(input.documents||[]), shots=[];let previous=0;
    if(input.narration_path)files.add(input.narration_path);
    for(const shot of input.shots) {
        signal.throwIfAborted();
        if(!/^[\w-]{1,64}$/.test(shot.shot_id||'')||!Number.isFinite(shot.start)||!Number.isFinite(shot.end)||Math.abs(shot.start-previous)>.1||shot.end<=shot.start||!Array.isArray(shot.ui_paths)||!['green','blue','transparent'].includes(shot.ui_background||'transparent'))throw new Error('每镜须有连续时间、真实视频及UI路径清单；无UI时清单可为空');
        previous=shot.end;
        const video=URL.createObjectURL(await readLocalSkillVideoFile(root,shot.video_path));let meta;
        try {meta=await getVideoMetadata(video);if(meta.duration+.1<shot.end-shot.start)throw new Error(`${shot.shot_id}视频短于分镜，不能静默拉伸`);} finally{URL.revokeObjectURL(video);}
        for(const path of shot.ui_paths) {
            const bitmap=await createImageBitmap(await readLocalSkillImageFile(root,path)),{ctx}=repairCanvas(bitmap.width,bitmap.height);ctx.drawImage(bitmap,0,0);bitmap.close();const data=ctx.getImageData(0,0,ctx.canvas.width,ctx.canvas.height).data;
            let clear=0,solid=0,key=0;const channel=shot.ui_background==='green'?1:2;
            for(let i=0;i<data.length;i+=4){if(data[i+3]<16)clear++;if(data[i+3]>32)solid++;if(data[i+3]>240&&data[i+channel]>220&&data[i]<40&&data[i+(channel===1?2:1)]<40)key++;}
            if(shot.ui_background==='green'||shot.ui_background==='blue') {
                if(key<data.length/4*.1||solid-key<data.length/4*.001)throw new Error(`${path}未检测到有效${shot.ui_background==='green'?'绿':'蓝'}幕和UI内容，请检查整屏UI背景`);
            } else if(!clear||!solid)throw new Error(`${path}没有有效透明UI`);
            files.add(path);
        }
        if(!input.narration_path&&!shot.voice_path)throw new Error(`${shot.shot_id}缺少旁白文件`);
        if(shot.voice_path)files.add(shot.voice_path);files.add(shot.video_path);shots.push({...shot,videoDuration:meta.duration,width:meta.w,height:meta.h});
    }
    const audioDurations:Record<string,number>={};
    for(const path of [...new Set([input.narration_path,...input.shots.map(s=>s.voice_path)].filter((p):p is string=>!!p))]) {
        audioDurations[path]=await decodeBotAudioDuration(await readLocalSkillAudioFile(root,path));
    }
    const {default:JSZip}=await import('jszip');const zip=new JSZip();let total=0;
    for(const path of files){signal.throwIfAborted();const absolute=resolveInsideLocalSkillRoot(root,path);const bytes=await readFile(absolute);total+=bytes.length;if(total>200*1024*1024)throw new Error('素材包超过200MB，请分批交付');zip.file(toLocalSkillRelPath(root,absolute),bytes);}
    const manifest={shots,narration:input.narration_path,audioDurations,files:[...files],note:'独立素材交付；整屏UI按ui_background指定绿幕/蓝幕抠像，透明图层位置见其坐标清单。片段按start/end裁切；整段旁白交后期自行剪辑，清单时序仅作参考。'};
    const json=new TextEncoder().encode(JSON.stringify(manifest,null,2));zip.file('manifest.json',json);
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',json))).map(n=>n.toString(16).padStart(2,'0')).join('').slice(0,16);
    const archive=await saveHarnessWorkspaceFile(root,`${outputDir}/assets-${digest}.zip`,await zip.generateAsync({type:'uint8array',compression:'STORE'}));
    const savedArchive=await readFile(resolveInsideLocalSkillRoot(root,archive));
    await JSZip.loadAsync(savedArchive,{checkCRC32:true});
    const index=await saveHarnessWorkspaceFile(root,`${outputDir}/assets-${digest}.json`,json);
    return {details:{archive,manifest:index,shotCount:shots.length,fileCount:files.size,bytes:total,archiveVerified:true,validated:'已回读落盘ZIP并校验CRC；实际视频时长、UI透明通道或声明的幕色区域、旁白音频均已读取'},artifacts:[archive,index]};
}

export const botAdAssetTools=[
    {name:'extract_ui_layers',description:'仅在用户明确要求逐项抠图时，从原片真实帧提取UI透明PNG，保留原图像素和布局坐标。通常应生成整屏绿幕/蓝幕UI交后期，不调用本工具。圆形/不规则硬边可传精确轮廓；复杂字幕先本地保存透明PNG蒙版再传mask_path，只读alpha。只裁剪/抠图，不生成或重绘UI；须回读检查遗漏和残留。',properties:{path:{type:'string'},shot_id:{type:'string'},layers:{type:'array',items:{type:'object',properties:{id:{type:'string'},box:{type:'array',items:{type:'number'},description:'原帧归一化[left,top,right,bottom]'},polygons:{type:'array',items:{type:'array',items:{type:'array',items:{type:'number'}}},description:'裁剪框内归一化轮廓点，多多边形取并集'},ellipses:{type:'array',items:{type:'array',items:{type:'number'}},description:'框内归一化[cx,cy,rx,ry]；可多个圆头像'},mask_path:{type:'string',description:'可选本地透明PNG，尺寸须等于裁剪框；只读其alpha，不替换原图RGB。与轮廓点二选一。'}},required:['id','box']}}},required:['path','shot_id','layers']},
    {name:'package_video_assets',description:'验证逐镜视频、整屏绿幕/蓝幕UI和旁白真实存在且可解码，打包独立素材ZIP及时间清单，交给人后期拼装。已回读落盘ZIP并校验CRC，可直接登记交付，不必再用read_file读取二进制ZIP。若后续脚本使回读证据失效，最后重跑同参数打包即可，只重存不生成。不会额外生成或合成。默认只交一条完整长旁白narration_path，不按镜分段。每镜ui_paths列整屏UI；没有UI需求可为空。同一界面可在多镜共用。旧透明图层仍可用transparent，不声明ui_background沿用透明校验。',properties:{shots:{type:'array',items:{type:'object',properties:{shot_id:{type:'string'},start:{type:'number'},end:{type:'number'},video_path:{type:'string'},ui_paths:{type:'array',items:{type:'string'}},ui_background:{type:'string',enum:['green','blue','transparent'],description:'整屏UI实际幕色；green纯绿、blue纯蓝、transparent透明图层'},voice_path:{type:'string',description:'仅用户明确要求逐镜配音时填写'}},required:['shot_id','start','end','video_path','ui_paths']}},narration_path:{type:'string',description:'默认的一条完整旁白，供后期自行剪辑'},documents:{type:'array',items:{type:'string'}}},required:['shots']},
].map(tool=>({type:'function' as const,function:{name:tool.name,description:tool.description,parameters:{type:'object',properties:tool.properties,required:tool.required,additionalProperties:false}}}));
