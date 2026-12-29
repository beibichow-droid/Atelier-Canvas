import type { SessionToolDef } from './sessionHarness';
import { createAppConnector, useAppConnectorEnabled, type AppConnectorResult, type AppConnectorState } from './appConnector';

export const PHOTOSHOP_CONNECTOR_CHANGED = 'atelier-photoshop-connector-changed';
export const PHOTOSHOP_MENTION = '@Photoshop';
export type PhotoshopState = AppConnectorState;
export type PhotoshopResult = AppConnectorResult;
const tools: SessionToolDef[] = [
    { type: 'function', function: { name: 'photoshop_inspect', description: '读取真实 Photoshop 版本、打开的文档、活动文档 ID 和图层。开始 PS 任务前调用；先在工具页连接 Photoshop。', parameters: { type: 'object', properties: {} } } },
    { type: 'function', function: { name: 'photoshop_execute', description: '在本机 Photoshop 执行 ExtendScript（ES3），直接完成真实图层编辑、合成、文字、调色、PSD 保存、PNG 导出等。复用当前模型和权限。先 inspect，document_id 填活动文档 ID，新建文档填 0。code 是函数体，可 return 普通 JSON 数据，勿 return Photoshop 原生对象；可用 atelier.workspace 获取工作区绝对路径。使用 app、SolidColor、UnitValue、PhotoshopSaveOptions 等 Photoshop DOM。已有文档先另存副本，不覆盖原件；保存和导出用完整路径。执行出错不代表回滚，先 inspect 再判断，禁止盲目重试。完成后调用 preview 检查真实像素。', parameters: { type: 'object', properties: { code: { type: 'string', description: '可执行的 Photoshop ExtendScript 函数体。文件操作和所有改动均须符合用户要求。' }, document_id: { type: 'integer', description: '刚读取的活动文档 ID；新建文档为 0。' } }, required: ['code', 'document_id'] } } },
    { type: 'function', function: { name: 'photoshop_preview', description: '从 Photoshop 活动文档导出真实 PNG 预览并注入模型视觉上下文，不修改原文档。用于检查编辑结果。', parameters: { type: 'object', properties: { document_id: { type: 'integer' } }, required: ['document_id'] } } },
];

export const photoshopConnector = createAppConnector({
    id: 'photoshop',
    name: 'Photoshop',
    command: 'photoshop_connector',
    storageKey: 'atelier_photoshop_connector_enabled',
    changedEvent: PHOTOSHOP_CONNECTOR_CHANGED,
    mention: PHOTOSHOP_MENTION,
    tools,
    target: args => ({ documentId: args.document_id }),
});

export const photoshopConnectorEnabled = photoshopConnector.enabled;
export const setPhotoshopConnectorEnabled = photoshopConnector.setEnabled;
export const photoshopCommand = photoshopConnector.command;
export const photoshopTools = photoshopConnector.activeTools;
export const isPhotoshopTool = photoshopConnector.isTool;
export const runPhotoshopTool = photoshopConnector.runTool;
export function usePhotoshopConnectorEnabled(): boolean { return useAppConnectorEnabled(photoshopConnector); }
