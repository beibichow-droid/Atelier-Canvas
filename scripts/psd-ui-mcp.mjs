// PSD → Unity UI 切图 Agent 工具：直接调用切图命令行，不经过 Atelier HTTP 桥。
import { z } from 'zod';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_ID = 'com.qiaodoumayi.studio';
const IMAGE_WARN_BYTES = 4 * 1024 * 1024;
const DEFAULT_EXPORT_TIMEOUT_S = 1800;

function moduleDir() {
  // esbuild 打包为 CJS 后 import.meta.url 不可用，改用 __dirname。
  // eslint-disable-next-line no-undef
  if (typeof __dirname === 'string') return __dirname;
  return dirname(fileURLToPath(import.meta.url));
}

export function psdNameOf(psdPath) {
  return basename(psdPath, extname(psdPath)).replace(/[\\/:*?"<>|\s]/g, '_');
}

export function defaultPsdUiWorkdir(psdPath, env = process.env) {
  const local = env.LOCALAPPDATA || join(env.USERPROFILE || homedir(), 'AppData', 'Local');
  return join(local, APP_ID, 'psd-ui', psdNameOf(psdPath));
}

export function defaultPsdUiOutDir(psdName, env = process.env) {
  return join(env.USERPROFILE || homedir(), 'Documents', 'Qiaodoumayi_Media', psdName);
}

const pythonCli = (script, env) => ({ command: env.QDM_PYTHON || 'python', args: ['-X', 'utf8', script], cwd: dirname(script) });
const exeCli = exe => ({ command: exe, args: [], cwd: dirname(exe) });

function findUp(start, relative, exists, maxDepth = 8) {
  let dir = resolve(start);
  for (let i = 0; i <= maxDepth; i++) {
    const candidate = join(dir, relative);
    if (exists(candidate)) return candidate;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

// 解析顺序：QDM_PSD_UI_CLI → QDM_ATELIER_APP 旁 resources → 仓库 tools/psd-ui/psd_ui.py → 仓库 src-tauri/resources → 打包产物同级 psd-ui。
export function resolvePsdUiCli({ env = process.env, scriptDir = moduleDir(), exists = existsSync } = {}) {
  const explicit = env.QDM_PSD_UI_CLI;
  if (explicit) {
    if (!isAbsolute(explicit) || !exists(explicit)) throw new Error(`QDM_PSD_UI_CLI 必须是存在的绝对路径：${explicit}`);
    return /\.py$/i.test(explicit) ? pythonCli(explicit, env) : exeCli(explicit);
  }
  if (env.QDM_ATELIER_APP) {
    const exe = join(dirname(env.QDM_ATELIER_APP), 'resources', 'psd-ui', 'psd_ui.exe');
    if (exists(exe)) return exeCli(exe);
  }
  const script = findUp(scriptDir, join('tools', 'psd-ui', 'psd_ui.py'), exists);
  if (script) return pythonCli(script, env);
  const repoExe = findUp(scriptDir, join('src-tauri', 'resources', 'psd-ui', 'psd_ui.exe'), exists);
  if (repoExe) return exeCli(repoExe);
  const sibling = join(scriptDir, '..', 'psd-ui', 'psd_ui.exe');
  if (exists(sibling)) return exeCli(resolve(sibling));
  throw new Error('找不到 PSD 切图命令行 psd_ui。请设置环境变量 QDM_PSD_UI_CLI 为 psd_ui.exe 或 psd_ui.py 的绝对路径。');
}

export function createPsdUiRunner({ resolveCli = () => resolvePsdUiCli(), spawnImpl = spawn, env = process.env } = {}) {
  return (argv, { timeoutMs = 120000, onLine } = {}) => new Promise((done, fail) => {
    let cli;
    try { cli = resolveCli(); } catch (error) { fail(error); return; }
    const childEnv = { ...env, PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1' };
    delete childEnv.QDM_PRODUCTION_API_TOKEN;
    const child = spawnImpl(cli.command, [...cli.args, ...argv], { windowsHide: true, env: childEnv, cwd: cli.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', pending = '', timedOut = false;
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      stdout += chunk;
      if (!onLine) return;
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      for (const line of lines) onLine(line);
    });
    child.stderr.on('data', chunk => { stderr += chunk; });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    child.on('error', error => { clearTimeout(timer); fail(new Error(`无法启动 PSD 切图命令行（${cli.command}）：${error.message}`)); });
    child.on('close', code => {
      clearTimeout(timer);
      if (pending && onLine) onLine(pending);
      done({ code: timedOut ? null : code, stdout, stderr, timedOut });
    });
  });
}

const tail = (text, n = 8) => String(text || '').split(/\r?\n/).map(line => line.trimEnd()).filter(Boolean).slice(-n).join('\n');

export function parseJsonOutput(stdout) {
  const text = String(stdout || '').trim();
  try { return JSON.parse(text); } catch { /* 容忍前置日志 */ }
  const start = text.indexOf('{'), end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch { /* fallthrough */ }
  }
  throw new Error(`切图命令行未返回有效 JSON：${tail(text, 4) || '(空输出)'}`);
}

const result = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
const readonly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const absPath = label => z.string().min(1).refine(isAbsolute, `${label} 必须是绝对路径`);
const psdPathSchema = absPath('psdPath').refine(p => /\.(psd|psb)$/i.test(p), 'psdPath 必须是 .psd 或 .psb 文件');
const artboardSchema = z.union([z.number().int().nonnegative(), z.string().regex(/^[\w-]{1,64}$/)]);
const target = {
  psdPath: psdPathSchema.optional().describe('PSD/PSB 绝对路径；未传 workdir 时用它推算默认工作目录。'),
  workdir: absPath('workdir').optional().describe('切图工作目录绝对路径（psd_ui_inspect 返回的 workdir）。'),
};
const overrideEntry = z.object({
  exportMode: z.enum(['auto', 'merge', 'group', 'img', 'solid', 'skip', 'slot', 'text']).optional()
    .describe('auto 自动；merge 合并为一张图；group 拆子层；img 单图；solid 纯色；skip 不导出；slot 动态内容占位；text 文字。'),
  nineSlice: z.union([z.literal('auto'), z.literal(false), z.array(z.number().int().nonnegative()).length(4)]).optional()
    .describe('九宫格："auto"、false 或 [l,t,r,b] 像素边距。'),
  button: z.boolean().optional(), name: z.string().optional().describe('Unity 节点名，PascalCase，如 Btn_Claim、Icon_Unread。'),
  file: z.string().optional().describe('切图文件名（不含扩展名）：<模块>_<属性>_<名称>、btn_<属性> 或 common_<属性>_<名称>，小写+下划线，同类 _01/_02。'), role: z.string().optional(),
  anchor: z.union([z.string(), z.array(z.number())]).optional(),
  hideText: z.boolean().optional().describe('按钮/标签文字不进图，由 Unity Text 渲染。'),
  mirror: z.union([z.literal('h'), z.literal(false)]).optional().describe('"h" 表示左右对称，只导出一半。'),
  sizeGroup: z.string().regex(/^[\w-]{1,32}$/).optional().describe('尺寸组名：同组切图导出时居中补透明到同一尺寸（同一套按钮、页签图标），九宫 border 同步修正。'),
  reason: z.string().optional(), source: z.string().optional(),
}).passthrough();

export function registerPsdUiTools(server, { run = createPsdUiRunner(), env = process.env, exists = existsSync, readFileImpl = readFile } = {}) {
  const exec = async (argv, options) => {
    const out = await run(argv, options);
    if (out.timedOut) throw new Error(`PSD 切图命令 ${argv[0]} 超时。${tail(out.stderr) ? `\n${tail(out.stderr)}` : ''}`);
    if (out.code !== 0) throw new Error(`PSD 切图命令 ${argv[0]} 失败（退出码 ${out.code}）：\n${tail(out.stderr) || tail(out.stdout) || '(无输出)'}`);
    return out;
  };
  const workdirOf = ({ psdPath, workdir }) => {
    if (workdir) return workdir;
    if (psdPath) return defaultPsdUiWorkdir(psdPath, env);
    throw new Error('请传入 psdPath 或 workdir。');
  };
  const outDirOf = ({ psdPath, outDir }, workdir) => outDir || defaultPsdUiOutDir(psdPath ? psdNameOf(psdPath) : basename(workdir), env);
  const artboardArgs = artboard => (artboard === undefined ? [] : ['--artboard', String(artboard)]);
  const tool = (name, spec, fn) => server.registerTool(name, spec, async (args, extra) => {
    try { return await fn(args ?? {}, extra); }
    catch (error) { return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }] }; }
  });
  const summary = async (workdir, artboard) => parseJsonOutput((await exec(['summary', workdir, ...artboardArgs(artboard)])).stdout);

  tool('psd_ui_rules', {
    description: 'PSD 切图第一步必读：返回游戏 UI 切图规范 Markdown（命名、九宫格、按钮、动态内容、导出约束）。传 workdir 时包含该 PSD 的项目规则。',
    inputSchema: { workdir: target.workdir },
    annotations: readonly,
  }, async ({ workdir } = {}) => {
    const out = await exec(['rules', ...(workdir ? [workdir] : [])]);
    return { content: [{ type: 'text', text: out.stdout }] };
  });

  tool('psd_ui_inspect', {
    description: '读取 PSD/PSB 图层并生成切图方案（写入工作目录：结构、预览图、画板图、方案），再返回方案摘要 JSON（含 workdir、切片清单、文字、体检问题、画板列表）。工作目录默认与 Atelier 桌面端共享。',
    inputSchema: { psdPath: psdPathSchema.describe('PSD/PSB 文件绝对路径。'), workdir: target.workdir },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, async ({ psdPath, workdir }) => {
    if (!exists(psdPath)) throw new Error(`PSD 文件不存在：${psdPath}`);
    const dir = workdirOf({ psdPath, workdir });
    await exec(['inspect', psdPath, '--out', dir], { timeoutMs: 600000 });
    return result({ ...(await summary(dir)), workdir: dir, psdPath });
  });

  tool('psd_ui_summary', {
    description: '返回当前切图方案摘要 JSON（已应用覆盖规则）：切片清单、文字、体检问题、画板列表。artboard 只看某个画板。',
    inputSchema: { ...target, artboard: artboardSchema.optional() },
    annotations: readonly,
  }, async ({ artboard, ...args }) => {
    const dir = workdirOf(args);
    return result({ ...(await summary(dir, artboard)), workdir: dir });
  });

  tool('psd_ui_override', {
    description: '按图层 ID 合并覆盖规则到 overrides.json 并重建方案；值为 null 删除该图层的覆盖。字段：exportMode、nineSlice、button、name、file、role、anchor、hideText、mirror、sizeGroup、reason。source 未填时记为 agent。与 Atelier 桌面端共享同一份覆盖。',
    inputSchema: { ...target, overrides: z.record(z.string().regex(/^\d+$/, '键必须是图层 ID'), overrideEntry.nullable())
      .refine(value => Object.keys(value).length > 0, 'overrides 不能为空')
      .describe('{"<layerId>": {覆盖字段} | null}') },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ overrides, ...args }) => {
    const dir = workdirOf(args);
    const payload = Object.fromEntries(Object.entries(overrides).map(([id, entry]) =>
      [id, entry === null ? null : { ...entry, source: entry.source || 'agent' }]));
    const out = await exec(['override', dir, '--json', JSON.stringify(payload)]);
    return result({ ...parseJsonOutput(out.stdout), workdir: dir });
  });

  tool('psd_ui_export', {
    description: '调用本机 Photoshop 按当前方案导出 PNG 切片、manifest.json 与总览图 contact.png（可能需要数分钟，需已安装 Photoshop）。默认导出到 文档/Qiaodoumayi_Media/<PSD名>。完成后用 psd_ui_view target=contact 核对。',
    inputSchema: { ...target, artboard: artboardSchema.optional(), outDir: absPath('outDir').optional().describe('导出目录绝对路径。') },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  }, async ({ artboard, outDir, ...args }, extra) => {
    const dir = workdirOf(args);
    const out = outDirOf({ ...args, outDir }, dir);
    const progressToken = extra?._meta?.progressToken;
    let lastProgress = null;
    await exec(['export', dir, ...artboardArgs(artboard), '--out-dir', out, '--timeout', String(DEFAULT_EXPORT_TIMEOUT_S)], {
      timeoutMs: (DEFAULT_EXPORT_TIMEOUT_S + 120) * 1000,
      onLine: line => {
        const match = /^PROGRESS\s+\S+\s+(\d+)\s+(\d+)/.exec(line.trim());
        if (!match) return;
        lastProgress = line.trim();
        if (progressToken !== undefined && extra?.sendNotification) {
          extra.sendNotification({ method: 'notifications/progress', params: { progressToken, progress: Number(match[1]), total: Number(match[2]), message: lastProgress } }).catch(() => {});
        }
      },
    });
    const manifest = join(out, 'manifest.json');
    let stats = null;
    try { stats = JSON.parse(await readFileImpl(manifest, 'utf8')).stats ?? null; }
    catch (error) { throw new Error(`导出命令已结束，但无法读取 ${manifest}：${error.message}`); }
    return result({ workdir: dir, outDir: out, manifest, contact: join(out, 'contact.png'), stats, lastProgress });
  });

  tool('psd_ui_view', {
    description: '查看切图图片：contact=导出总览图（核对切片）；artboard=某画板原稿图（需 artboard）；preview=PSD 合成预览图。返回 PNG 图片。',
    inputSchema: { ...target, target: z.enum(['contact', 'artboard', 'preview']), artboard: artboardSchema.optional(),
      outDir: absPath('outDir').optional().describe('contact 所在导出目录，默认与 psd_ui_export 相同。') },
    annotations: readonly,
  }, async ({ target: kind, artboard, outDir, ...args }) => {
    const dir = workdirOf(args);
    let file;
    if (kind === 'contact') file = join(outDirOf({ ...args, outDir }, dir), 'contact.png');
    else if (kind === 'artboard') {
      if (artboard === undefined) throw new Error('target=artboard 时必须传 artboard。');
      file = join(dir, `artboard_${artboard}.png`);
    } else file = join(dir, 'preview.png');
    if (!exists(file)) throw new Error(`图片不存在：${file}。${kind === 'contact' ? '请先调用 psd_ui_export。' : '请先调用 psd_ui_inspect。'}`);
    const bytes = await readFileImpl(file);
    const sizeNote = bytes.length > IMAGE_WARN_BYTES ? `；图片较大（${(bytes.length / 1048576).toFixed(1)}MB），未缩放，部分客户端可能无法显示` : '';
    return { content: [{ type: 'text', text: `${kind}: ${file}${sizeNote}` }, { type: 'image', mimeType: 'image/png', data: bytes.toString('base64') }] };
  });
}

export const PSD_UI_INSTRUCTIONS =
  'PSD→Unity UI 切图工作流（psd_ui_* 工具直接调用本机命令行，无需 Atelier 运行）：先调用 psd_ui_rules 阅读游戏切图规范；' +
  '再 psd_ui_inspect（传 PSD 绝对路径，返回 workdir 与方案摘要）或 psd_ui_summary 分析方案与体检问题；' +
  '按规范用 psd_ui_override 修正：动态内容（头像、道具图标、数值）用 exportMode=slot，按钮文字不进图用 hideText=true，' +
  '列表重复项只保留一个其余 exportMode=skip，可拉伸底框设 nineSlice，左右对称件设 mirror="h"，同一套按钮/页签图标设相同 sizeGroup 导出同尺寸，并写 reason；值为 null 撤销覆盖。' +
  '命名：file 写成 <模块>_<属性>_<名称>（如 email_icon_replay）、按钮 btn_<属性>（如 btn_delete）、公共资源 common_<属性>_<名称>（如 common_reddot），只用小写字母数字下划线，同类加 _01/_02；name 写 PascalCase 节点名；体检里的 NAME_UNTRANSLATED/NAME_STYLE 都要改掉。' +
  '然后 psd_ui_export 调 Photoshop 导出，再用 psd_ui_view target=contact 查看总览图核对；发现问题继续 override 后重新导出。';
