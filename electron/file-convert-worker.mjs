// Filee 2.2.0 adapter. Engines live in app data, never in the distributed application.
import * as fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { pipeline } from 'node:stream/promises';

export const ENGINES = {
  filee: { name: '基础转换组件', version: '2.2.0', bytes: 157977572, sha256: '3e181d39a298105bef381b3fea64e6a08ff4d93416196517a21c22d65b5e6ac7', url: 'https://github.com/KnifeLemon/Filee/releases/download/v2.2.0/Filee-2.2.0-win-Portable.zip', file: 'filee.zip', executable: 'filee-cli.exe' },
  ffmpeg: { name: '音视频组件', version: '9.0.2', bytes: 99899672, sha256: '8d31e162f1616e37aab3fa2db991b97e1b8dbeb1c8465fd81a81be16ff91b328', url: 'https://github.com/GyanD/codexffmpeg/releases/download/9.0.2/ffmpeg-9.0.2-full_build-shared.zip', file: 'ffmpeg.zip', executable: 'ffmpeg.exe' },
  libreoffice: { name: 'Office 文档组件', version: '26.2.6', bytes: 373252096, sha256: 'f9877032fd908beb9c0ddf06df4af5c2e85f419c42e14876c4cce5aae5fb2660', url: 'https://downloadarchive.documentfoundation.org/libreoffice/old/26.2.6.3/win/x86_64/LibreOffice_26.2.6.3_Win_x86-64.msi', file: 'libreoffice.msi', executable: 'soffice.exe' },
};
const IMAGE = ['jpg', 'png', 'webp', 'bmp', 'tiff', 'ico'];
const VIDEO = ['mp4', 'mov', 'mkv', 'avi', 'webm'];
const AUDIO = ['mp3', 'wav', 'flac', 'aac', 'm4a', 'ogg'];
const ARCHIVE = ['zip', '7z', 'rar', 'tar', 'tgz'];
export function extension(file) {
  const name = file.toLowerCase();
  if (name.endsWith('.tar.gz')) return 'tgz';
  const ext = path.extname(name).slice(1);
  return ({ jpeg: 'jpg', tif: 'tiff', heif: 'heic' })[ext] || ext;
}
export function targetsFor(ext) {
  if (IMAGE.includes(ext)) return [...IMAGE, 'pdf'];
  if (ext === 'heic') return ['jpg', 'png'];
  if (ext === 'pdf') return ['pdf', 'png', 'jpg', 'txt', 'docx'];
  if (ext === 'doc') return ['pdf', 'docx'];
  if (ext === 'docx') return ['pdf'];
  if (['xls', 'xlsx', 'csv', 'tsv'].includes(ext)) return ['xlsx', 'csv', 'tsv', 'pdf'].filter(t => t !== ext);
  if (['ppt', 'pptx'].includes(ext)) return ['pdf', 'png', 'jpg'];
  if (VIDEO.includes(ext)) return ['mp4', 'webm', 'gif', 'mp3', 'wav'];
  if (AUDIO.includes(ext)) return ['mp3', 'wav', 'flac', 'm4a', 'ogg'];
  if (ARCHIVE.includes(ext)) return ['folder', 'zip', '7z'];
  return [];
}
export function validateOptions(raw = {}) {
  const defaults = { operation: 'convert', target: 'png', quality: 90, width: 0, dpi: 150, pages: '', compression: 'Ebook', maxHeight: 0, mediaQuality: 'Balanced', audioBitrate: 192 };
  const o = { ...defaults, ...raw };
  for (const key of Object.keys(raw)) if (!(key in defaults)) throw new Error(`不支持参数：${key}`);
  if (!['convert', 'merge-pdf', 'split-pdf', 'extract-pdf', 'compress-pdf', 'pack-zip'].includes(o.operation)) throw new Error('未知转换操作');
  if (![...IMAGE, 'pdf', 'txt', 'docx', 'xlsx', 'csv', 'tsv', 'mp4', 'webm', 'gif', 'mp3', 'wav', 'flac', 'm4a', 'ogg', 'folder', 'zip', '7z'].includes(o.target)) throw new Error('不支持的目标格式');
  for (const [key, min, max] of [['quality', 1, 100], ['width', 0, 16384], ['dpi', 36, 600], ['maxHeight', 0, 4320], ['audioBitrate', 32, 320]]) if (!Number.isInteger(o[key]) || o[key] < min || o[key] > max) throw new Error(`${key} 超出范围`);
  if (!['Ebook', 'Screen', 'Print'].includes(o.compression) || !['Balanced', 'High', 'Small'].includes(o.mediaQuality)) throw new Error('未知质量档位');
  if (typeof o.pages !== 'string' || o.pages.length > 200 || (o.pages && !/^\d+(?:-\d+)?(?:\s*,\s*\d+(?:-\d+)?)*$/.test(o.pages))) throw new Error('页码格式应为 1-3,5');
  for (const part of o.pages.split(',').filter(Boolean)) { const [a, b = a] = part.trim().split('-').map(Number); if (a < 1 || b < a || b > 100000) throw new Error('页码范围无效'); }
  if (o.operation === 'extract-pdf' && !o.pages) throw new Error('请输入提取页码');
  if (o.operation.endsWith('-pdf')) o.target = 'pdf';
  if (o.operation === 'pack-zip') o.target = 'zip';
  return o;
}
export function buildPreset(o) {
  return { id: 'atelier-convert', name: 'Atelier', targetFormat: o.target,
    image: { quality: o.quality, resize: o.width ? 'Width' : 'None', width: o.width || 1200, ...(o.width >= 16 ? { customSize: { width: o.width, height: 16384, lockAspect: true } } : {}) },
    pdf: { mergeIntoSingle: o.operation === 'merge-pdf', splitPages: o.operation === 'split-pdf', pageRange: o.pages, renderDpi: o.dpi, compression: o.operation === 'compress-pdf' ? o.compression : 'None' },
    media: { quality: o.mediaQuality, maxHeight: o.maxHeight, audioBitrateKbps: o.audioBitrate, videoCodec: 'Default' },
    archive: { combineIntoOne: o.operation === 'pack-zip' },
    output: { location: 'CustomFolder', conflict: 'Rename', fileNamePattern: '{name}', replaceOriginal: false },
  };
}
export function requiredEngines(files, o) {
  const required = new Set(['filee']);
  for (const f of files) {
    if (o.operation === 'pack-zip') continue;
    if (VIDEO.includes(f.extension) || AUDIO.includes(f.extension)) required.add('ffmpeg');
    if (['doc', 'docx', 'ppt', 'pptx'].includes(f.extension) || (['xls', 'xlsx', 'csv', 'tsv'].includes(f.extension) && o.target === 'pdf')) required.add('libreoffice');
  }
  return [...required];
}
const exists = async p => !!await fs.stat(p).catch(() => null);
const inside = (root, p) => { const rel = path.relative(path.resolve(root), path.resolve(p)); return rel !== '' && !rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel); };
async function removeOwned(root, p) { if (!inside(root, p)) throw new Error('拒绝清理非任务目录'); await fs.rm(p, { recursive: true, force: true }); }
async function regular(p) { const s = await fs.lstat(p); if (s.isSymbolicLink()) throw new Error('结果包含链接，已停止处理'); return s; }
async function findFile(dir, name, depth = 4) {
  if (depth < 0) return null;
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (e.isFile() && e.name.toLowerCase() === name.toLowerCase()) return path.join(dir, e.name);
    if (e.isDirectory()) { const found = await findFile(path.join(dir, e.name), name, depth - 1); if (found) return found; }
  }
  return null;
}
async function sha256(file) { const hash = createHash('sha256'); for await (const chunk of createReadStream(file)) hash.update(chunk); return hash.digest('hex'); }
async function verified(file, pin) { return (await fs.stat(file).catch(() => null))?.size === pin.bytes && await sha256(file) === pin.sha256; }

export function createWorker(root, emit = () => {}, signal = new AbortController().signal) {
  root = path.resolve(root);
  const enginesRoot = path.join(root, 'engines');
  async function run(executable, args, env = {}, timeout = 30 * 60 * 1000) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const child = spawn(executable, args, { env: { ...process.env, ...env }, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      let stdout = '', stderr = '', problem;
      const stop = error => { problem = error; if (child.pid && process.platform === 'win32') spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => child.kill()); else child.kill(); };
      const abort = () => stop(new Error('已取消'));
      signal.addEventListener('abort', abort, { once: true });
      const timer = setTimeout(() => stop(new Error('转换超时')), timeout);
      child.stdout.on('data', b => { if (stdout.length < 4_000_000) stdout += b.toString(); else stop(new Error('转换结果过大')); });
      child.stderr.on('data', b => { if (stderr.length < 16000) stderr += b.toString(); });
      const clean = () => { clearTimeout(timer); signal.removeEventListener('abort', abort); };
      child.on('error', e => { clean(); reject(e); });
      child.on('close', code => { clean(); if (problem) reject(problem); else resolve({ code, stdout, stderr }); });
    });
  }
  async function locate(id) {
    const pin = ENGINES[id], dir = path.join(enginesRoot, `${id}-${pin.version}`);
    const marker = await fs.readFile(path.join(dir, '.atelier-engine.json'), 'utf8').then(JSON.parse).catch(() => null);
    if (marker?.sha256 === pin.sha256) { const exe = await findFile(dir, pin.executable); if (exe) return { executable: exe, source: 'download', version: pin.version }; }
    if (id === 'filee') return null; // Keep the preset/CLI contract pinned even when another Filee is installed.
    const candidates = [];
    if (id === 'ffmpeg') candidates.push('C:\\ffmpeg\\ffmpeg.exe', 'C:\\ffmpeg\\bin\\ffmpeg.exe');
    if (id === 'libreoffice') for (const prefix of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean)) candidates.push(path.join(prefix, 'LibreOffice', 'program', 'soffice.exe'));
    for (const dir of (process.env.PATH || '').split(path.delimiter)) candidates.push(path.join(dir, pin.executable));
    for (const exe of candidates) {
      if (!await exists(exe) || (id === 'ffmpeg' && !await exists(path.join(path.dirname(exe), 'ffprobe.exe')))) continue;
      const check = await run(id === 'libreoffice' && await exists(exe.replace(/\.exe$/i, '.com')) ? exe.replace(/\.exe$/i, '.com') : exe, id === 'ffmpeg' ? ['-version'] : ['--headless', '--version'], {}, 15000).catch(() => null);
      if (check?.code === 0) return { executable: exe, source: 'system', version: check.stdout.trim().split('\n')[0].slice(0,120) };
    }
    return null;
  }
  async function health() {
    const engines = [];
    for (const [id, pin] of Object.entries(ENGINES)) { const found = await locate(id); engines.push({ id, name: pin.name, bytes: pin.bytes, ready: !!found, version: found?.version || pin.version, source: found?.source || '', path: found?.executable || '' }); }
    return { engines, root };
  }
  async function install(id) {
    if (!Object.hasOwn(ENGINES, id)) throw new Error('未知组件');
    const found = await locate(id); if (found) return health();
    const pin = ENGINES[id], downloads = path.join(root, 'downloads'), archive = path.join(downloads, pin.file);
    const dest = path.join(enginesRoot, `${id}-${pin.version}`), staging = path.join(enginesRoot, `.install-${randomUUID()}`);
    await fs.mkdir(downloads, { recursive: true }); await fs.mkdir(enginesRoot, { recursive: true });
    try {
      emit({ phase: 'checking', message: `正在校验${pin.name}`, bytesTotal: pin.bytes });
      if (!await verified(archive, pin)) {
        const partial = archive + '.partial';
        const download = new AbortController();
        const abort = () => download.abort(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        let idle = setTimeout(() => download.abort(new Error('下载连接超时，请重试')), 30000);
        try {
          signal.throwIfAborted();
          const response = await fetch(pin.url, { signal: download.signal });
          if (!response.ok || !response.body) throw new Error(`下载失败 HTTP ${response.status}`);
          let bytes = 0, last = 0;
          await pipeline(response.body, async function* (source) { for await (const chunk of source) { clearTimeout(idle); idle = setTimeout(() => download.abort(new Error('下载中断，请重试')), 30000); signal.throwIfAborted(); bytes += chunk.length; if (bytes > pin.bytes) throw new Error('下载大小不符'); if (Date.now() - last > 250) { last = Date.now(); emit({ phase: 'downloading', message: `正在下载${pin.name}`, bytesDone: bytes, bytesTotal: pin.bytes }); } yield chunk; } }, createWriteStream(partial), { signal: download.signal });
          if (!await verified(partial, pin)) throw new Error('下载校验失败，请重试');
          await fs.rename(partial, archive);
        } finally {
          clearTimeout(idle); signal.removeEventListener('abort', abort); await fs.rm(partial, { force: true });
        }
      }
      signal.throwIfAborted();
      emit({ phase: 'extracting', message: `正在安装${pin.name}` });
      let unpack;
      if (id === 'libreoffice') {
        unpack = await run('msiexec.exe', ['/a', archive, '/qn', `TARGETDIR=${staging}`, '/l*v', path.join(downloads, 'libreoffice-extract.log')]);
      } else {
        unpack = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', fileURLToPath(new URL('./file-convert-extract.ps1', import.meta.url))], { ATELIER_CONVERT_TARGET: staging, ATELIER_CONVERT_ARCHIVE: archive });
      }
      if (unpack.code !== 0) throw new Error(`组件解压失败 (${unpack.code}) ${unpack.stderr.slice(-500)}`);
      const exe = await findFile(staging, pin.executable);
      if (!exe) throw new Error('组件缺少可执行文件');
      const testExe = id === 'libreoffice' && await exists(exe.replace(/\.exe$/i, '.com')) ? exe.replace(/\.exe$/i, '.com') : exe;
      const test = await run(testExe, id === 'filee' ? ['version'] : id === 'ffmpeg' ? ['-version'] : ['--headless', '--version'], {}, 30000);
      if (test.code !== 0 || (id === 'filee' && !test.stdout.includes(pin.version))) throw new Error('组件启动验证失败');
      signal.throwIfAborted();
      await fs.writeFile(path.join(staging, '.atelier-engine.json'), JSON.stringify({ version: pin.version, sha256: pin.sha256 }));
      if (await exists(dest)) await removeOwned(enginesRoot, dest);
      await fs.rename(staging, dest);
      emit({ phase: 'ready', message: `${pin.name}已就绪` });
      return health();
    } finally { await removeOwned(enginesRoot, staging); }
  }
  async function inspect(paths) {
    if (!Array.isArray(paths) || !paths.length || paths.length > 200) throw new Error('请选择 1–200 个文件');
    const files = [];
    for (const p of [...new Set(paths)]) {
      if (typeof p !== 'string' || !path.isAbsolute(p)) throw new Error('文件路径无效');
      const s = await fs.stat(p); if (!s.isFile()) throw new Error('请选择文件，不支持直接添加文件夹');
      files.push({ path: path.resolve(p), name: path.basename(p), bytes: s.size, extension: extension(p), targets: targetsFor(extension(p)) });
    }
    return files;
  }
  async function describe(p, allowEmpty = false) {
    const s = await regular(p);
    if (s.isDirectory()) { let bytes = 0; for (const e of await fs.readdir(p)) bytes += (await describe(path.join(p, e), true)).bytes; return { path: p, name: path.basename(p), bytes, directory: true, mediaType: 'file', mimeType: 'application/octet-stream' }; }
    if (!s.isFile() || (!allowEmpty && s.size === 0)) throw new Error('转换输出为空');
    const ext = extension(p);
    const mime = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', ico: 'image/x-icon', tiff: 'image/tiff', mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac', ogg: 'audio/ogg', pdf: 'application/pdf' }[ext] || 'application/octet-stream';
    const mediaType = ['jpg', 'png', 'webp', 'gif', 'bmp', 'ico'].includes(ext) ? 'image' : ['mp4', 'webm'].includes(ext) ? 'video' : AUDIO.includes(ext) ? 'audio' : 'file';
    return { path: p, name: path.basename(p), bytes: s.size, directory: false, mediaType, mimeType: mime };
  }
  async function convert(request) {
    const o = validateOptions(request.options), files = await inspect(request.paths);
    const enginePaths = {};
    for (const id of requiredEngines(files, o)) { const found = await locate(id); if (!found) throw new Error(`请先安装${ENGINES[id].name}`); enginePaths[id] = found.executable; }
    const id = randomUUID(), work = path.join(root, 'jobs', id), resultRoot = path.join(root, 'results', id);
    await fs.mkdir(work, { recursive: true }); await fs.mkdir(resultRoot, { recursive: true });
    const data = path.join(work, 'data'); await fs.mkdir(data);
    await fs.writeFile(path.join(data, 'presets.json'), JSON.stringify([buildPreset(o)]));
    await fs.writeFile(path.join(data, 'settings.json'), JSON.stringify({ engineOwnCopies: Object.fromEntries(Object.entries(enginePaths).filter(([k]) => k !== 'filee').map(([k,v]) => [k, path.dirname(v)])), libreOfficeForDocuments: true, libreOfficeForSlides: true, libreOfficeForSheets: true }));
    const merged = ['merge-pdf', 'pack-zip'].includes(o.operation);
    const groups = merged ? [files] : files.map(f => [f]);
    const rows = []; let cancelled = false;
    async function convertFiles(sources, options, outputDir) {
      await fs.writeFile(path.join(data, 'presets.json'), JSON.stringify([buildPreset(options)]));
      const reply = await run(enginePaths.filee, ['convert', ...sources, '--preset', 'atelier-convert', '--output', outputDir, '--json'], { FILEE_DATA_DIR: data });
      let parsed; try { parsed = JSON.parse(reply.stdout.replace(/^\uFEFF/, '').trim()); } catch { throw new Error(reply.stderr.trim() || '转换组件返回无效结果'); }
      const failures = parsed.files?.filter(f => f.state !== 'done') || [];
      if (reply.code !== 0 || failures.length || !parsed.files?.length) throw new Error(failures.map(f => f.error || f.state).join('；') || reply.stderr || '转换未完成');
      for (const p of parsed.files.flatMap(f => f.outputs || [])) if (!inside(outputDir, p)) throw new Error('转换输出目录无效');
      return parsed;
    }
    try {
      for (const [i, group] of groups.entries()) {
        if (signal.aborted) { cancelled = true; for (const left of groups.slice(i)) rows.push({ sources: left.map(f => f.path), state: 'cancelled', outputs: [], error: '已取消' }); break; }
        const sources = group.map(f => f.path);
        emit({ phase: 'running', message: `正在转换 ${i + 1}/${groups.length} · ${group[0].name}`, completed: i, total: groups.length, rows });
        const outputDir = path.join(work, `output-${i}`);
        try {
          for (const f of group) {
            if (o.operation === 'pack-zip') continue;
            if (!f.targets.includes(o.target) || (o.operation === 'merge-pdf' && f.extension !== 'pdf' && !IMAGE.includes(f.extension)) || (['split-pdf', 'extract-pdf', 'compress-pdf'].includes(o.operation) && f.extension !== 'pdf')) throw new Error(`${f.name} 不支持此操作`);
          }
          await fs.mkdir(outputDir);
          let parsed;
          try { parsed = await convertFiles(sources, o, outputDir); }
          catch (error) {
            // Filee removes repeated headers. A header-only PDF needs per-page extraction to retain its text.
            if (o.target !== 'txt' || !error.message.includes('PDF contains no text')) throw error;
            const splitDir = path.join(work, `text-pages-${i}`); await fs.mkdir(splitDir);
            const split = await convertFiles(sources, { ...o, target: 'pdf', operation: 'split-pdf' }, splitDir);
            const texts = [];
            for (const [page, input] of split.files.flatMap(f => f.outputs || []).entries()) {
              const textDir = path.join(work, `text-${i}-${page}`); await fs.mkdir(textDir);
              try { const result = await convertFiles([input], o, textDir); texts.push(await fs.readFile(result.files[0].outputs[0], 'utf8')); }
              catch (pageError) { if (!pageError.message.includes('PDF contains no text')) throw pageError; }
            }
            if (!texts.length) throw new Error('PDF 没有可提取的文字，暂不支持扫描件 OCR');
            const output = path.join(outputDir, `${path.parse(sources[0]).name}.txt`);
            await fs.writeFile(output, '\uFEFF' + texts.map(t => t.replace(/^\uFEFF/, '').trim()).join('\n\n'));
            parsed = { files: [{ state: 'done', outputs: [output], notice: '已按页提取可识别文字；重复页眉和页码可能被省略。' }] };
          }
          const paths = [...new Set(parsed.files.flatMap(f => f.outputs || []))];
          if (!paths.length) throw new Error('转换没有生成文件');
          for (const p of paths) { if (!inside(outputDir, p)) throw new Error('转换输出目录无效'); await describe(p); }
          signal.throwIfAborted();
          const finalDir = path.join(resultRoot, String(i)); await fs.rename(outputDir, finalDir);
          const outputs = await Promise.all(paths.map(p => describe(path.join(finalDir, path.relative(outputDir, p)))));
          const notices = parsed.files.flatMap(f => [f.notice, f.missingFonts?.length ? `缺少字体：${f.missingFonts.join('、')}` : '']).filter(Boolean);
          rows.push({ sources, state: 'completed', outputs, notice: notices.join('；') });
        } catch (error) { cancelled ||= signal.aborted; rows.push({ sources, state: cancelled ? 'cancelled' : 'failed', outputs: [], error: cancelled ? '已取消' : error.message }); }
        emit({ phase: 'running', message: `已处理 ${i + 1}/${groups.length}`, completed: i + 1, total: groups.length, rows });
      }
    } finally { await removeOwned(root, work); }
    const result = { id, createdAt: Date.now(), options: o, state: cancelled ? 'cancelled' : rows.some(r => r.state === 'failed') ? 'partial' : 'completed', rows };
    await fs.writeFile(path.join(resultRoot, 'receipt.json'), JSON.stringify(result));
    return result;
  }
  async function exportResult(source, destination) {
    if (typeof source !== 'string' || !inside(path.join(root, 'results'), source)) throw new Error('只能导出本工具的结果');
    const actual = await fs.realpath(source); if (!inside(path.join(root, 'results'), actual)) throw new Error('结果路径无效');
    await describe(actual);
    if (typeof destination !== 'string' || !path.isAbsolute(destination) || path.resolve(destination).toLowerCase() === actual.toLowerCase() || inside(actual, destination)) throw new Error('导出位置无效');
    const parent = await fs.realpath(path.dirname(destination));
    destination = path.join(parent, path.basename(destination));
    let dest = destination, index = 2; const parsed = path.parse(destination);
    while (await exists(dest)) dest = path.join(parsed.dir, `${parsed.name} (${index++})${parsed.ext}`);
    await fs.cp(actual, dest, { recursive: true, force: false, errorOnExist: true });
    return describe(dest);
  }
  async function history() {
    const receipts = [];
    for (const e of await fs.readdir(path.join(root, 'results'), { withFileTypes: true }).catch(() => [])) if (e.isDirectory()) { const r = await fs.readFile(path.join(root, 'results', e.name, 'receipt.json'), 'utf8').then(JSON.parse).catch(() => null); if (r) receipts.push(r); }
    return receipts.sort((a,b) => b.createdAt - a.createdAt).slice(0,20);
  }
  return async request => {
    switch (request.action) {
      case 'health': return health();
      case 'install': return install(request.engine);
      case 'inspect': return inspect(request.paths);
      case 'convert': return convert(request);
      case 'history': return history();
      case 'export': return exportResult(request.source, request.destination);
      default: throw new Error('未知文件转换请求');
    }
  };
}

if (process.argv[1] && pathToFileURL(await fs.realpath(process.argv[1]).catch(() => path.resolve(process.argv[1]))).href === import.meta.url) {
  const controller = new AbortController(); let started = false;
  const input = createInterface({ input: process.stdin });
  input.on('close', () => controller.abort());
  const write = value => process.stdout.write(JSON.stringify(value) + '\n');
  input.on('line', async line => {
    let request; try { request = JSON.parse(line); } catch { return; }
    if (request.action === 'cancel') { controller.abort(); return; }
    if (started) return; started = true;
    try { const result = await createWorker(process.argv[2], progress => write({ type: 'progress', ...progress }), controller.signal)(request); write({ type: 'result', result }); }
    catch (error) { write({ type: 'error', error: controller.signal.aborted ? '已取消' : error.message }); }
    finally { input.close(); process.stdin.destroy(); }
  });
}
