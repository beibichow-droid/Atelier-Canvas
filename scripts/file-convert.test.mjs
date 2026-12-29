import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, readdir, stat, mkdir, symlink, copyFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createWorker, buildPreset, validateOptions, targetsFor, requiredEngines, extension, ENGINES } from '../electron/file-convert-worker.mjs';

test('conversion contract maps published Filee presets and rejects unsafe/unknown options', () => {
  const o = validateOptions({ operation:'extract-pdf', pages:'1-3,5', width:800 });
  assert.equal(o.target,'pdf');
  assert.deepEqual(buildPreset(o).image, {quality:90,resize:'Width',width:800,customSize:{width:800,height:16384,lockAspect:true}});
  assert.equal(buildPreset(validateOptions({operation:'pack-zip'})).archive.combineIntoOne,true);
  assert.equal(buildPreset(validateOptions({operation:'split-pdf'})).pdf.splitPages,true);
  assert.equal(buildPreset(validateOptions({operation:'compress-pdf'})).pdf.compression,'Ebook');
  for(const input of [{quality:0},{width:999999},{operation:'shell'},{target:'exe'},{command:'calc'},{pages:'0'},{pages:'3-1'},{operation:'extract-pdf'},{pages:'1; calc'}]) assert.throws(()=>validateOptions(input));
});
test('finite format catalog and dependency selection', () => {
  assert.equal(extension('文档.TAR.GZ'),'tgz'); assert.equal(extension('image.JPEG'),'jpg');
  assert.deepEqual(targetsFor('heic'),['jpg','png']); assert.deepEqual(targetsFor('exe'),[]);
  assert.deepEqual(requiredEngines([{extension:'docx'}],validateOptions({target:'pdf'})),['filee','libreoffice']);
  assert.deepEqual(requiredEngines([{extension:'mp4'}],validateOptions({target:'mp3'})),['filee','ffmpeg']);
  assert.deepEqual(requiredEngines([{extension:'docx'}],validateOptions({operation:'pack-zip'})),['filee']);
  for(const engine of Object.values(ENGINES)) { assert.match(engine.url,/^https:\/\//); assert.match(engine.sha256,/^[a-f0-9]{64}$/); }
});
test('pinned Office installer uses an official release archive that survives stable mirror rotation', () => {
  const { url, version } = ENGINES.libreoffice;
  const archive = new URL(url);
  const build = archive.pathname.split('/')[3];
  assert.equal(archive.origin, 'https://downloadarchive.documentfoundation.org');
  assert.equal(build.split('.').slice(0, -1).join('.'), version);
  assert.equal(archive.pathname, `/libreoffice/old/${build}/win/x86_64/LibreOffice_${build}_Win_x86-64.msi`);
});
test('native boundary refuses folders, relative paths, arbitrary exports and missing engines', async () => {
  const root=await mkdtemp(path.join(tmpdir(),'atelier-convert-test-'));
  try {
    const run=createWorker(root);const input=path.join(root,'中文 文件.png');await writeFile(input,'fixture');
    await assert.rejects(run({action:'inspect',paths:['relative.png']}),/路径/);
    await assert.rejects(run({action:'inspect',paths:[root]}),/文件夹/);
    assert.equal((await run({action:'inspect',paths:[input,input]})).length,1);
    await assert.rejects(run({action:'export',source:input,destination:path.join(root,'copy.png')}),/只能导出/);
    await assert.rejects(run({action:'convert',paths:[input],options:{target:'webp'}}),/先安装/);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('installer rejects tampered downloads and zip traversal without leaving a ready marker', async () => {
  // Stored ZIP containing ../outside-should-not-exist.txt. Never extracted outside the test root.
  const malicious = Buffer.from('UEsDBBQAAAAAAMCEYV1uA8/yBgAAAAYAAAAfAAAALi4vb3V0c2lkZS1zaG91bGQtbm90LWV4aXN0LnR4dHVuc2FmZVBLAQIUABQAAAAAAMCEYV1uA8/yBgAAAAYAAAAfAAAAAAAAAAAAAACAAQAAAAAuLi9vdXRzaWRlLXNob3VsZC1ub3QtZXhpc3QudHh0UEsFBgAAAAABAAEATQAAAEMAAAAAAA==', 'base64');
  const pin = { ...ENGINES.filee };
  const server = createServer((_, response) => response.end(malicious));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const root = await mkdtemp(path.join(tmpdir(), 'atelier-install-test-'));
  try {
    Object.assign(ENGINES.filee, { url: `http://127.0.0.1:${server.address().port}`, bytes: malicious.length, sha256: '0'.repeat(64) });
    const run = createWorker(root);
    await assert.rejects(run({ action:'install', engine:'filee' }), /校验失败/);
    assert.equal((await run({action:'health'})).engines[0].ready, false);
    assert.deepEqual(await readdir(path.join(root,'downloads')), []);
    ENGINES.filee.sha256 = createHash('sha256').update(malicious).digest('hex');
    await assert.rejects(run({ action:'install', engine:'filee' }), /解压失败/);
    assert.deepEqual(await readdir(path.join(root,'engines')), []);
    assert.equal(await stat(path.join(root,'engines','outside-should-not-exist.txt')).catch(()=>null), null);
    assert.equal((await run({action:'health'})).engines[0].ready, false);
  } finally {
    Object.assign(ENGINES.filee, pin);
    server.closeAllConnections();await new Promise(resolve => server.close(resolve));
    await rm(root,{recursive:true,force:true});
  }
});

test('packaged entry point works through a Windows directory junction', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'atelier-entry-test-'));
  try {
    const actual = path.join(root, 'actual'), alias = path.join(root, 'alias');
    await mkdir(actual);await copyFile(new URL('../electron/file-convert-worker.mjs', import.meta.url), path.join(actual,'worker.mjs'));
    await symlink(actual, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const child = spawn(process.execPath, [path.join(alias,'worker.mjs'),path.join(root,'data')], { windowsHide:true, env:{...process.env,PATH:'',ProgramFiles:'','ProgramFiles(x86)':''} });
    let stdout='',stderr='';child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
    child.stdout.on('data',chunk=>{stdout+=chunk;if(stdout.includes('\n'))child.stdin.end();});child.stderr.on('data',chunk=>stderr+=chunk);
    child.stdin.write(JSON.stringify({action:'history'})+'\n');
    const timer=setTimeout(()=>child.kill(),10000);
    const code=await new Promise(resolve=>child.on('close',resolve));clearTimeout(timer);
    assert.equal(code,0,stderr);assert.deepEqual(JSON.parse(stdout.trim()),{type:'result',result:[]});
  } finally { await rm(root,{recursive:true,force:true}); }
});
