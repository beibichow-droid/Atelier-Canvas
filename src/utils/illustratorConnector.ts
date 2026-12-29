import type { SessionToolDef } from './sessionHarness';
import { createAppConnector } from './appConnector';

export const ILLUSTRATOR_MENTION = '@Illustrator';
// Illustrator 文档没有稳定 ID，按文档名定位；新建文档传空字符串。
const tools: SessionToolDef[] = [
    { type: 'function', function: { name: 'illustrator_inspect', description: '读取真实 Illustrator 版本、打开的文档、活动文档名、画板和图层。开始 AI 任务前调用；先在工具页连接 Illustrator。', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'illustrator_execute', description: '在本机 Illustrator 执行 ExtendScript（ES3），直接完成矢量标志、图标、版式、文字、画板调整，保存 AI/SVG/PDF 等。复用当前模型和权限。先 inspect，document_name 填活动文档名，新建文档填空字符串。code 是函数体，可 return 普通 JSON 数据，勿 return Illustrator 原生对象；可用 atelier.workspace 获取工作区绝对路径。使用 app.documents.add、pathItems、textFrames、RGBColor、saveAs(File, IllustratorSaveOptions)、exportFile 等 Illustrator DOM；单位为 pt，坐标 y 轴向上。已有文档先另存副本，不覆盖原件；保存和导出用完整路径。执行出错不代表回滚，先 inspect 再判断，禁止盲目重试。完成后调用 preview 检查真实像素。', parameters: { type: 'object', properties: { code: { type: 'string', description: '可执行的 Illustrator ExtendScript 函数体。文件操作和所有改动均须符合用户要求。' }, document_name: { type: 'string', description: '刚读取的活动文档名；新建文档为空字符串。' } }, required: ['code', 'document_name'] } } },
    { type: 'function', function: { name: 'illustrator_preview', description: '把 Illustrator 活动文档的当前画板导出为真实 PNG 预览并注入模型视觉上下文，不修改原文档。用于检查编辑结果。', parameters: { type: 'object', properties: { document_name: { type: 'string' } }, required: ['document_name'] } } },
];

export const illustratorConnector = createAppConnector({
    id: 'illustrator',
    name: 'Illustrator',
    command: 'illustrator_connector',
    storageKey: 'atelier_illustrator_connector_enabled',
    changedEvent: 'atelier-illustrator-connector-changed',
    mention: ILLUSTRATOR_MENTION,
    tools,
    target: args => ({ documentName: typeof args.document_name === 'string' ? args.document_name : '' }),
});
