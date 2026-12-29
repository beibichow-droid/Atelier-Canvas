// Real conversion matrix. Run with a fixture folder created by the acceptance fixture script.
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createWorker, targetsFor, extension } from '../electron/file-convert-worker.mjs';
const fixtures=path.resolve(process.argv[2]), report=path.resolve(process.argv[3]);
const root=process.argv[4] || path.join(process.env.LOCALAPPDATA,'com.qiaodoumayi.studio','file-convert');
const run=createWorker(root);
const health=await run({action:'health'});
const exe=id=>health.engines.find(e=>e.id===id && e.ready)?.path;
function processFile(binary,args,env={}) { const p=spawnSync(binary,args,{windowsHide:true,encoding:'utf8',timeout:90000,env:{...process.env,...env}}); if(p.status!==0) throw new Error(`${path.basename(binary)} ${p.error?.message || p.stderr || p.stdout}`); return p.stdout; }
const ffmpeg=exe('ffmpeg'), office=exe('libreoffice');
const ffprobe=ffmpeg && path.join(path.dirname(ffmpeg),'ffprobe.exe');
const basevideo=path.join(fixtures,'video.mp4');
if(!await fs.stat(basevideo).catch(()=>null)) processFile(ffmpeg,['-y','-v','error','-f','lavfi','-i','testsrc2=size=128x96:rate=10','-f','lavfi','-i','sine=frequency=440:sample_rate=44100','-t','1','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac',basevideo]);
for(const ext of ['mov','mkv','avi','webm']) { const p=path.join(fixtures,`video.${ext}`); if(!await fs.stat(p).catch(()=>null)) processFile(ffmpeg,['-y','-v','error','-i',basevideo,'-t','1',p]); }
for(const ext of ['mp3','wav','flac','aac','m4a','ogg']) { const p=path.join(fixtures,`audio.${ext}`); if(!await fs.stat(p).catch(()=>null)) processFile(ffmpeg,['-y','-v','error','-i',basevideo,'-vn','-t','1',p]); }
if(office) for(const [source,ext] of [['文档 test.docx','doc'],['演示.pptx','ppt'],['表格.xlsx','xls']]) {
  if(!await fs.stat(path.join(fixtures,`${path.parse(source).name}.${ext}`)).catch(()=>null)) processFile(office.replace(/\.exe$/,'.com'),['--headless',`-env:UserInstallation=${new URL('file:///'+path.join(fixtures,'office-profile').replaceAll('\\','/')).href}`,'--convert-to',ext,'--outdir',fixtures,path.join(fixtures,source)]);
}
// HEIC fixture uses the upstream writer, while verification below decodes through the normal conversion path.
const heic=path.join(fixtures,'picture.heic');
if(!await fs.stat(heic).catch(()=>null)) {
  const data=path.join(fixtures,'filee-fixture-data');await fs.mkdir(data,{recursive:true});
  await fs.writeFile(path.join(data,'settings.json'),JSON.stringify({engineOwnCopies:{ffmpeg:path.dirname(ffmpeg)}}));
  processFile(exe('filee'),['convert',path.join(fixtures,'picture.jpg'),'--to','heic','--output',fixtures,'--json'],{FILEE_DATA_DIR:data});
}
const cases=[];
if(!await fs.stat(path.join(fixtures,'archive.7z')).catch(()=>null)) {
  const prepared=await run({action:'convert',paths:[path.join(fixtures,'中文 archive.zip')],options:{target:'7z'}});
  const file=prepared.rows[0].outputs[0]; if(!file) throw new Error(JSON.stringify(prepared));
  await fs.copyFile(file.path,path.join(fixtures,'archive.7z'));
}
const inputNames=['picture.jpg','透明 图片.png','picture.webp','picture.bmp','picture.tiff','picture.ico','picture.heic','两页.pdf','文档 test.doc','文档 test.docx','表格.xls','表格.xlsx','数据.csv','数据.tsv','演示.ppt','演示.pptx',...['mp4','mov','mkv','avi','webm'].map(e=>`video.${e}`),...['mp3','wav','flac','aac','m4a','ogg'].map(e=>`audio.${e}`),'中文 archive.zip','archive.tar','archive.tar.gz'];
for(const name of ['archive.7z','archive.rar']) if(await fs.stat(path.join(fixtures,name)).catch(()=>null))inputNames.push(name);
for(const name of inputNames) for(const target of targetsFor(extension(name))) cases.push({name:`${name} → ${target}`,paths:[path.join(fixtures,name)],options:{target}});
for(const operation of ['merge-pdf','split-pdf','extract-pdf','compress-pdf','pack-zip']) cases.push({name:operation,paths:operation==='merge-pdf'?[path.join(fixtures,'两页.pdf'),path.join(fixtures,'picture.jpg')]:operation==='pack-zip'?[path.join(fixtures,'数据.csv'),path.join(fixtures,'picture.jpg')]:[path.join(fixtures,'两页.pdf')],options:{operation,...operation==='extract-pdf'?{pages:'2'}:{}}});
cases.push({name:'resize 64px',paths:[path.join(fixtures,'透明 图片.png')],options:{target:'png',width:64}});
cases.push({name:'partial failure',paths:[path.join(fixtures,'picture.jpg'),path.join(fixtures,'损坏.png')],options:{target:'png'},partial:true});
cases.push({name:'archive traversal',paths:[path.join(fixtures,'越界.zip')],options:{target:'folder'},failure:true});
const results=[];const digest=async p=>createHash('sha256').update(await fs.readFile(p)).digest('hex');
for(const c of cases) {
  const started=Date.now();let result,problem;
  const before=await Promise.all(c.paths.map(digest));
  try {
    result=await run({action:'convert',paths:c.paths,options:c.options});
    const passed=c.partial? result.rows.filter(r=>r.state==='completed').length===1 && result.rows.filter(r=>r.state==='failed').length===1 : c.failure? result.rows.every(r=>r.state==='failed') : result.rows.every(r=>r.state==='completed');
    if(!passed) throw new Error(JSON.stringify(result.rows));
    if(JSON.stringify(before)!==JSON.stringify(await Promise.all(c.paths.map(digest))))throw new Error('source was modified');
    for(const output of result.rows.flatMap(r=>r.outputs)) if(['video','audio'].includes(output.mediaType)) { const probe=JSON.parse(processFile(ffprobe,['-v','error','-show_format','-show_streams','-of','json',output.path])); if(!(Number(probe.format.duration)>0 && probe.streams.length>0))throw new Error('empty media'); }
  } catch(error) { problem=error.message; }
  results.push({...c,passed:!problem,error:problem,milliseconds:Date.now()-started,result});
  await fs.writeFile(report,JSON.stringify({createdAt:new Date().toISOString(),health,cases:results},null,2));
  console.log(`${problem?'FAIL':'PASS'} ${c.name}${problem?' '+problem.slice(0,160):''}`);
}
console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length}));
process.exitCode=results.every(r=>r.passed)?0:1;
