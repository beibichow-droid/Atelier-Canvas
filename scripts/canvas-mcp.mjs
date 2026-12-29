import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, isAbsolute } from 'node:path';
import { registerPsdUiTools, PSD_UI_INSTRUCTIONS } from './psd-ui-mcp.mjs';

const REPAIR_HINT = '请在 Atelier 右上角「连接 Agent」点击检测并修复连接。';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const unreachable = error => error?.name !== 'AbortError' && error?.name !== 'TimeoutError' && error instanceof TypeError;

// Starts the desktop app beside this server; single-instance mode makes a duplicate launch a no-op.
export function launchAtelierApp(appPath = process.env.QDM_ATELIER_APP) {
  if (!appPath || !isAbsolute(appPath) || !existsSync(appPath)) return false;
  const env = { ...process.env };
  delete env.QDM_PRODUCTION_API_TOKEN;
  spawn(appPath, [], { detached: true, stdio: 'ignore', env, cwd: dirname(appPath) }).on('error', () => {}).unref();
  return true;
}

export function createCanvasApi({ baseUrl = process.env.QDM_CANVAS_API_URL || 'http://127.0.0.1:47328/canvas/v1/request',
  token = process.env.QDM_PRODUCTION_API_TOKEN, fetchImpl = globalThis.fetch, launchApp = launchAtelierApp,
  startupWaitMs = 30000, retryDelayMs = 1000 } = {}) {
  const url = new URL(baseUrl);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password) {
    throw new Error('Canvas MCP only connects to a local HTTP bridge');
  }
  const send = async request => {
    const response = await fetchImpl(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(request) });
    const value = await response.json().catch(() => ({}));
    return { response, value };
  };
  return async request => {
    if (!token) throw new Error(`缺少 Atelier 本机访问密钥。${REPAIR_HINT}`);
    let attempt;
    try { attempt = await send(request); }
    catch (error) {
      if (!unreachable(error)) throw error;
      if (!launchApp()) throw new Error('Atelier 未运行。请先打开 Atelier 桌面版，然后按目标 projectId 重试，无需打开目标画布。');
      // Writes are only retried before the app received them, so no duplicate paid generation occurs.
      const deadline = Date.now() + startupWaitMs;
      while (!attempt) {
        await sleep(retryDelayMs);
        try { attempt = await send(request); }
        catch (retryError) {
          if (!unreachable(retryError)) throw retryError;
          if (Date.now() > deadline) throw new Error('已尝试启动 Atelier，但本机服务未在 30 秒内就绪。请确认 Atelier 已打开后重试。');
        }
      }
    }
    const { response, value } = attempt;
    if (response.status === 401) throw new Error(`Atelier 本机访问密钥已变更。${REPAIR_HINT}`);
    if (response.status === 503 && /disabled/.test(value.error || '')) throw new Error('Atelier 的 Agent 连接已关闭。请在「连接 Agent」中开启连接。');
    if (response.status === 403) throw new Error('当前只允许读取画布。请在「连接 Agent」勾选允许生成与编辑。');
    if (!response.ok || value.ok === false) throw new Error(value.error || `HTTP ${response.status}`);
    return value;
  };
}

const scope = { projectId: z.string().nullable(), documentSessionId: z.string().min(1) };
const readonly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const result = data => ({ content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
const guarded = fn => async args => {
  try { return await fn(args); }
  catch (error) { return { isError: true, content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }] }; }
};

const MAX_TASK_WAIT_MS = 20000;

export function createCanvasMcpServer({ api = createCanvasApi(), saveFile = writeFile, taskPollMs = 1000, psdUi = {} } = {}) {
  const server = new McpServer({ name: 'qiaodoumayi-canvas', version: '1.0.0' }, { instructions:
    '先调用 canvas_get_state 确认用户目标项目：用户给出 projectId 时必须传入，已有 documentSessionId 时一起传入；目标画布无需在前台打开。仅有 projectId 时可读取目标并取得会话标识。再读取 canvas_capabilities。写入和读图必须带核对后的 projectId/documentSessionId。' +
    '同一请求重试复用 requestId；不同请求使用不同 ID。queued/running 不是成品完成；轮询 canvas_get_task，只有 completed=true 才宣布成功。' +
    '游戏像素人、角色动作表或序列帧先用 game_get_tool 查设计规则和参数，再用 game_run_tool 调用游戏板块。角色完成后的 result.nodeId 可直接作为序列的 sourceNodeId。' +
    '用户切换画布后，继续用原 projectId/documentSessionId 查询任务、读图、编辑节点并提交剩余生成。需要重新读取原项目时，把这两个标识一起传给 canvas_get_state。canvas_starting 表示后台服务正在启动且该请求未执行，稍后用相同参数和 requestId 重试，无需用户打开目标画布。断线或任务丢失时先核对实际结果，禁止自动重复付费生成。' +
    '图片和视频生成比例必须显式传 payload.ratio（如 16:9），分辨率传 payload.resolution（如 2K），只写在提示词中不会设置尺寸。' +
    '生成 3D 模型用 gen-3d 节点，按模型传提示词或连接参考图，再 run_generation。无需比例和分辨率。3D 失败不会自动重发，先核对任务以免重复计费。' +
    '选择模型时先按 state.visibleModels 的 channel/channelLabel 核对用户指定渠道，endpointId 表示当前转发网关（soonstudio=Soon、comfly、t8star）。provider 是模型显示名称，不是渠道。' +
    'payload.model 使用匹配渠道的唯一 id，并传 payload.channel（channel 或 endpointId）；不要把 modelName 当成唯一 id。OpenAI 的 -official 配置与 Soon/API、Fal 的同名模型不能互换；找不到指定渠道时告知用户，不得自行替换。batch_actions 的每个模型操作都要带自己的 channel。' +
    '图片生成先查 state.visibleModels[].imageCapabilities.ratios；create_node/update_node/run_generation 都支持 ratio/resolution。' +
    '设置后读取 state.nodes[].aspectRatio 核对，width/height 只是画布卡片大小，不控制生成比例。' +
    '提速：多步写入合并为一次 batch_actions；互不依赖的读取（多张 canvas_read_image）在同一轮并行调用；已读过的 state 和图片不要重复读取，只在需要判断画面时看图。' +
    '看图用默认 maxEdge 即可，读到画布显示图就能判断画面；取不到原图时不要扫描磁盘、缓存目录或数据库查找，直接告知用户。' +
    '连线：画布上已有的图片（input-image、preview、已出图的 gen-image）直接用其 nodeId 做 connect_nodes/connect_multi_refs 或 gen_image references，' +
    '不要先 canvas_save_image 再 create_node(input-image) 重新上传；create_node(input-image) 指向画布已有图片时会直接返回原节点 nodeId。' +
    'canvas_get_task 传 waitMs（如 15000）在服务端等待结果，避免频繁轮询。' +
    '前台画布遇到可重试的上游错误时可能自动重发，任务仍为 running。后台任务的错误会直接返回，请先检查原画布。' +
    '同一渠道连续失败 3 次会返回 error=channel_failed 并停止重发：此时停止对该渠道的所有生成，告诉用户该渠道暂时不可用，请用户换一个渠道或模型后再继续。' +
    '余额、鉴权、内容审核类错误不会自动重发，直接告知用户。' +
    '排版规范（严禁一条长横线）：新建节点默认不传 x/y，由画布按每行最多 5 张自动换行成宫格；' +
    '严禁把多张生成图排成一条长横线（除非用户明确要求 mode="horizontal"）。' +
    '批量生成多张图/角色资产/分镜图（≥4 张无上下游连线卡片）完成后，必须调用 action="arrange_nodes"，payload={nodeIds, mode:"grid", columns:5, gap:64}（按 4–5 列规整宫格对齐，nodeIds 按角色锚点 → 衍生造型 → 场景空镜 → 道具信物 → 封面与通话定帧等逻辑顺序传入）。' +
    '仅当节点间存在明确上下游连线链路时，才对该连线子图用 mode:"flow"（上游在左、下游在右）；纯资产展示与无连线生成图一律用 mode:"grid"。' +
    '画布命名规范：当目标画布为「未命名项目 / 未命名画布」且正在为特定主题或项目出图/同步时，可先调用 canvas_execute(action="rename_project", payload={name:"<项目名>", onlyIfUntitled:true}) 自动命名画布，方便后期在画布列表中查找。' + PSD_UI_INSTRUCTIONS });
  server.registerTool('canvas_get_state', {
    description: '按 projectId 读取已保存的目标画布，无需前台打开，并返回 documentSessionId；已有会话标识时一起传入校验。返回修订号、节点和生成状态。不传参数才读取当前前台画布，前台不同不代表目标不可访问。',
    inputSchema: { projectId: scope.projectId.optional(), documentSessionId: scope.documentSessionId.optional() },
    annotations: readonly,
  }, guarded(async (args = {}) => result(await api({ operation: 'state', ...args }))));
  server.registerTool('canvas_capabilities', {
    description: '发现当前支持的节点、动作、参数和连线规则，以及 game 游戏工具目录。不会暴露 API 密钥。', annotations: readonly,
  }, guarded(async () => result(await api({ operation: 'capabilities' }))));
  const pixelTool = z.enum(['starter-character', 'pixel-character', 'free-sequence']);
  server.registerTool('game_get_tool', {
    description: '不传 toolId 查看游戏区目录及开放范围。传 toolId 读取基础像素角色、预设像素角色或自由序列的算法、默认参数和示例。只读，不调用模型。',
    inputSchema: { toolId: pixelTool.optional() }, annotations: readonly,
  }, guarded(async ({ toolId } = {}) => result(await api({ operation: 'capabilities', payload: { gameToolId: toolId || '' } }))));
  server.registerTool('game_run_tool', {
    description: '用 Atelier 游戏工具生成像素人或序列帧并新增 PNG 画布节点。每次调用一次图像模型，可能计费。先查 game_get_tool。用 canvas_get_task 等待完成，result.nodeId 可读图或继续生成。',
    inputSchema: { ...scope, requestId: z.string().trim().min(1).max(160), expectedVersion: z.number().int().optional(),
      toolId: pixelTool, model: z.string().trim().min(1).max(200).describe('visibleModels 中支持 1:1 改图的图像模型 id'),
      channel: z.string().trim().min(1).max(100).optional().describe('指定渠道时传 channel 或 endpointId'),
      resolution: z.string().trim().min(1).max(40).optional(),
      sourceNodeId: z.string().trim().min(1).optional().describe('当前项目角色图片节点。自由序列必填，其他工具可仅用 description。'),
      parameters: z.object({}).passthrough().describe('按 game_get_tool 返回的参数填写，如 {"description":"向右小跑","duration":2}。比例固定 1:1。') },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, guarded(async ({ projectId, documentSessionId, requestId, expectedVersion, ...payload }) => result(await api({
    operation: 'action', action: 'game_run_tool', projectId, documentSessionId, requestId, expectedVersion, payload,
  }))));
  server.registerTool('canvas_execute', {
    description: '通过画布执行器创建、修改、连接节点，写文字或生成图片、视频和 3D 模型，或重命名画布项目。3D 生成用 create_node 设置 type="gen-3d"，从 visibleModels 选择 3D 模型和渠道，填 prompt 或用 connect_nodes 接入参考图，再对该节点 run_generation。比例示例：action=update_node，payload={nodeId,ratio:"16:9",resolution:"2K"}。宫格整理排列（批量出图 ≥4 张无连线卡片建议调用，避免排成一条长横线）：action=arrange_nodes，payload={nodeIds,mode:"grid",columns:5,gap:64}（明确连线链路用 mode:"flow"）。画布重命名：action=rename_project，payload={name:"<项目名>",onlyIfUntitled:true}。返回任务编号，必须用 canvas_get_task 查询到完成。需开启查询、启动、控制权限。',
    inputSchema: { ...scope, requestId: z.string().min(1).max(160), expectedVersion: z.number().int().optional(),
      action: z.enum(['gen_image', 'write_text', 'create_image_series', 'create_node', 'update_node', 'connect_nodes',
        'connect_multi_refs', 'select_node', 'run_generation', 'delete_node', 'cleanup_orphan_nodes', 'arrange_nodes', 'rename_project', 'batch_actions', 'undo', 'redo',
        'director_create', 'director_get_scene', 'director_edit_scene', 'director_capture']),
      payload: z.object({
        nodeId: z.string().optional().describe('已有节点 ID；修改或生成时填写。'),
        name: z.string().max(80).optional().describe('rename_project 时的目标画布名称（如当前角色名）。'),
        projectName: z.string().max(80).optional().describe('可选：为特定角色或项目出图/写入节点时附带目标画布名称；若当前画布仍为「未命名项目/未命名画布」，会自动改名为此名称。'),
        roleName: z.string().max(80).optional().describe('可选：当前角色名称，语义同 projectName，用于未命名画布自动命名。'),
        onlyIfUntitled: z.boolean().optional().describe('rename_project 时设为 true 仅在画布为「未命名项目/未命名画布」时自动改名，不覆盖用户自定义名称。'),
        type: z.string().optional().describe('create_node 的节点类型，生成 3D 模型用 gen-3d。'),
        threeDMaterial: z.enum(['geometry', 'texture', 'pbr']).optional(),
        threeDFaceCount: z.number().int().min(500).max(1500000).optional().describe('3D 模型目标面数（500–1500000）。'),
        threeDInputImageType: z.enum(['flat', 'pano']).optional(),
        model: z.string().optional().describe('state.visibleModels 中匹配用户指定渠道的唯一 id，不是 modelName。'),
        channel: z.string().optional().describe('用户指定的渠道，使用 visibleModels.channel 或 endpointId；与模型不匹配会拒绝执行。例如 openai、fal、soonstudio。'),
        ratio: z.string().optional().describe('实际生成比例，如 16:9、9:16、1:1；使用模型支持的值。创建、更新、生成均可设置。'),
        resolution: z.string().optional().describe('模型支持的分辨率，如 1K、2K、4K。'),
      }).passthrough().default({}) },
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  }, guarded(async args => result(await api({ operation: 'action', ...args }))));
  server.registerTool('sketch_ui_draw_layer', {
    description: '在已核对的画布上为「UI 草图精绘」绘制一个独立图层。沿用 gen_image 的模型、渠道、风格参考与真实任务回执，成图按界面名和图层名进入 Atelier SQL 图片历史。用 canvas_get_task 等待，再用 canvas_read_image 查看。',
    inputSchema: { ...scope, projectId: z.string().min(1), requestId: z.string().min(1).max(128),
      title: z.string().trim().min(1).max(200), layerName: z.string().trim().min(1).max(200),
      payload: z.object({ prompt: z.string().trim().min(8), model: z.string().optional(), channel: z.string().optional(),
        references: z.array(z.object({ nodeId: z.string(), use: z.string() }).passthrough()).optional(),
        ratio: z.string().optional(), resolution: z.string().optional() }).passthrough() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  }, guarded(async ({ title, layerName, payload, ...target }) => result(await api({ operation: 'action', ...target,
    action: 'gen_image', payload: { ...payload, references: payload.references || [], taskKey: target.requestId, nodeName: `精绘 · ${layerName}`, sketchUi: { title, layerName } } }))));
  const vec3 = z.array(z.number()).length(3);
  const directorOp = z.object({
    op: z.enum(['reset', 'add_character', 'add_camera', 'add_prop', 'add_geometry', 'add_light', 'update_object', 'delete_object', 'set_aspect_ratio', 'update_settings']),
    id: z.string().optional().describe('update_object/delete_object 的物体 ID，来自场景摘要 objects[].id。'),
    name: z.string().optional(), position: vec3.optional().describe('[x,y,z] 米；y 向上，地面 y=0。'),
    rotation: vec3.optional().describe('[x,y,z] 角度。'), scale: vec3.optional(), color: z.string().optional().describe('#rrggbb'),
    visible: z.boolean().optional(),
    pose: z.enum(['stand', 't', 'walk', 'run', 'sit', 'squat', 'single-knee', 'double-knee', 'akimbo', 'think', 'wave', 'reach']).optional(),
    lookAt: vec3.optional().describe('机位注视点。'), fov: z.number().optional().describe('机位视场角 10-120。'),
    prop: z.enum(['chair', 'table', 'sofa', 'arch', 'stairs', 'door', 'window', 'tree', 'car', 'plant', 'building', 'road']).optional(),
    modelId: z.string().optional(), geometry: z.enum(['box', 'sphere', 'cylinder', 'ring', 'cone', 'prism', 'empty']).optional(),
    light: z.enum(['directional', 'point', 'spot']).optional(), intensity: z.number().optional(),
    aspectRatio: z.enum(['auto', '16:9', '9:16', '1:1', '4:3', '3:4', '2.39:1']).optional(),
  }).passthrough();
  server.registerTool('canvas_psd_read', {
    description: '列出本画布导入的 PSD；带 id 读取图层与方案。已知名称用 query 搜索，已知图层 ID 用 layerId，一次取得目标、修订号及锁定状态。每页最多 100 层。name 是原图层名，activeName 是当前方案名，mcpLocked 表示只读。preview 返回当前合成图，style 返回固定原稿全图。',
    inputSchema: { ...scope, id: z.string().uuid().optional(), view: z.enum(['layers','preview','style']).optional(), offset: z.number().int().nonnegative().optional(),
      layerId:z.number().int().positive().optional(),query:z.string().trim().min(1).max(160).optional() },
    annotations: readonly,
  }, guarded(async ({projectId,documentSessionId,...payload}) => {
    const out = await api({ operation:'psd', projectId, documentSessionId, payload });
    if (out.data) return { content:[{ type:'image', mimeType:out.mimeType, data:out.data }] };
    return result(out);
  }));
  server.registerTool('canvas_psd_edit', {
    description: '新增方案保留原图层，label 对应 Photoshop 图层名。mcpLocked 的目标只读。generate 以原图层与原稿全图为参考；同一目标的一组素材请一次传 model、渠道和有序 rows（每行 label、prompt），用一个 requestId。工坊并发生图，按行写入同一修订。查一次整批任务的最终回执 results[0].variants；仅当用户要求逐张验收时才分开提交。写入冲突后以新 requestId、最新修订、原清单和设置继续，复用已落盘素材。单张可传 label、prompt；image 用画布图片节点，text 保留可编辑文字，select 选择方案（原图层 ID 恢复原稿），visibility 用 visible 控制显隐。',
    inputSchema: { ...scope, requestId:z.string().min(1).max(160), id:z.string().uuid(), revision:z.number().int().nonnegative(), layerId:z.number().int().positive(),
      kind:z.enum(['generate','image','text','select','visibility']), visible:z.boolean().optional(), label:z.string().min(1).max(160).optional(), prompt:z.string().min(1).max(4000).optional(),
      rows:z.array(z.object({label:z.string().min(1).max(160),prompt:z.string().min(1).max(4000)})).min(1).max(1000).optional(),
      model:z.string().optional(), channel:z.string().optional(), ratio:z.string().optional(), resolution:z.string().optional(),
      quality:z.string().optional(), background:z.string().optional(), moderation:z.string().optional(), platformGroup:z.string().optional(),
      text:z.string().max(8000).optional(), nodeId:z.string().optional(), selectedId:z.number().int().positive().optional() },
    annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:true},
  }, guarded(async ({projectId,documentSessionId,requestId,...payload}) => result(await api({ operation:'action', projectId, documentSessionId, requestId, action:'psd_edit', payload }))));
  server.registerTool('canvas_director', {
    description: '操作 3D 导演台：create 新建导演台节点（可带初始 ops）；get_scene 读取场景摘要（物体 ID、位置、机位）；' +
      'edit_scene 按 ops 摆放角色/道具/灯光/机位，任一 op 无效则整次不改；capture 渲染指定机位并把每张截图作为 input-image 节点写回画布，' +
      '结果 nodeIds 可直接用作 gen_image 参考图。返回任务编号，必须用 canvas_get_task 查询到 completed=true。capture 会临时打开导演台，完成后自动关闭。',
    inputSchema: { ...scope, requestId: z.string().min(1).max(160), expectedVersion: z.number().int().optional(),
      action: z.enum(['create', 'get_scene', 'edit_scene', 'capture']),
      nodeId: z.string().optional().describe('director-3d 节点 ID；create 以外必填。'),
      ops: z.array(directorOp).max(64).optional().describe('create/edit_scene 的场景操作，按顺序执行。'),
      cameraIds: z.array(z.string()).max(8).optional().describe('capture 的机位 ID；省略时拍第一个机位。'),
      aspectRatio: z.enum(['auto', '16:9', '9:16', '1:1', '4:3', '3:4', '2.39:1']).optional().describe('capture 画幅。'),
      nodeName: z.string().optional(), x: z.number().optional(), y: z.number().optional() },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, guarded(async ({ projectId, documentSessionId, requestId, expectedVersion, action, ...payload }) => result(await api({
    operation: 'action', projectId, documentSessionId, requestId, expectedVersion, action: `director_${action}`, payload,
  }))));
  server.registerTool('canvas_get_task', { description: '查询本次请求的真实任务状态；旧历史图片不算新请求完成。生成结果仍留在画布中。传 waitMs 时在服务端等待到完成/失败或超时再返回。',
    inputSchema: { ...scope, taskId: z.string().min(1),
      waitMs: z.number().int().min(0).max(MAX_TASK_WAIT_MS).optional().describe(`最长等待毫秒数，最大 ${MAX_TASK_WAIT_MS}；省略则立即返回。`) },
    annotations: readonly,
  }, guarded(async ({ waitMs = 0, ...args }) => {
    const deadline = Date.now() + waitMs;
    for (;;) {
      const task = await api({ operation: 'task', ...args });
      if (task.status === 'completed' || task.status === 'failed' || Date.now() + taskPollMs > deadline) return result(task);
      await sleep(taskPollMs);
    }
  }));
  server.registerTool('canvas_read_image', { description: '按项目和会话标识读取前台或后台的指定节点，无需打开或渲染画布。按需在后台解码为 PNG，默认长边最多 1024px，读完释放临时处理资源；多图读取排队限流。需要细节时增大 maxEdge，传 0 读原文件。显示图失效时尝试同节点的原图。',
    inputSchema: { ...scope, nodeId: z.string().min(1),
      maxEdge: z.number().int().min(0).max(4096).optional().describe('长边像素，默认 1024；0 为原图。') }, annotations: readonly,
  }, guarded(async args => {
    const image = await api({ operation: 'image', ...args });
    return { content: [{ type: 'text', text: `画布节点 ${args.nodeId}` }, { type: 'image', data: image.data, mimeType: image.mimeType }] };
  }));
  server.registerTool('canvas_save_image', { description: '把节点原图保存到本机指定绝对路径；不会覆盖已有文件。文件夹必须已存在。',
    inputSchema: { ...scope, nodeId: z.string().min(1), filePath: z.string().min(1) },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  }, guarded(async ({ filePath, ...args }) => {
    if (!isAbsolute(filePath)) throw new Error('filePath 必须是绝对路径');
    const image = await api({ operation: 'image', ...args, maxEdge: 0 });
    const bytes = Buffer.from(image.data, 'base64');
    await saveFile(filePath, bytes, { flag: 'wx' });
    return result({ ok: true, filePath, mimeType: image.mimeType, bytes: bytes.length });
  }));
  registerPsdUiTools(server, psdUi);
  return server;
}

export async function runCanvasMcp() {
  const server = createCanvasMcpServer();
  await server.connect(new StdioServerTransport());
}
