import { RoundedSelect } from '../UI/RoundedSelect';
/**
 * 表格编辑器节点 - 调用大模型智能分类，列名根据文本动态生成
 * 支持列宽拖拽、Prompt 自定义
 */

import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { RefreshCw, Trash2, Loader2, ChevronDown, ChevronUp, AlignVerticalSpaceAround, Plus, Text } from 'lucide-react';
import type { CanvasNode, Connection } from '../../types';
import type { ApiConfig } from '../../config/api.types';
import { ChatModelDropdown } from '../UI/ChatModelDropdown';
import { GeminiApiFormatDropdown } from '../UI/GeminiApiFormatDropdown';
import { ReasoningEffortDropdown } from '../UI/ReasoningEffortDropdown';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { rowsToMarkdown, type DynamicTableRow } from '../../utils/tableTextParser';
import { classifyTableWithLLM, generateListTableWithLLM } from '../../services/tableClassification.service';
import { describeTableChannels, extractSeriesTable, listTableImageChannels, listTableUpstreamChips, readTableUpstreamText, resolveTableRowImageBindings, tableChannelPreviewUrl } from '../../utils/tableGenerateList';
import { setActiveDropdown as setStoreActiveDropdown } from '../../utils/nodeDropdownStore';
import { withCodexChatModels, isCodexChatModel } from '../../utils/codexChat';
import { apiConfigManager } from '../../config/api.manager';
import { isGeminiChatModel, normalizeGeminiApiFormat } from '../../utils/geminiChatApi';
import { normalizeReasoningEffortForModel, supportsReasoningEffortForModel, type ReasoningEffort } from '../../utils/reasoningEffort';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import { PLATFORM_GROUP_AUTO, PLATFORM_GROUP_MODEL_KEY } from '../../utils/platformGroupTokens';
import { useShowGatewayKeyPicker } from '../../hooks/usePlatformGroupTokens';
import { getModelSettings } from '../../utils/modelSettingsMemory';
import { isDeepSeekOfficialChatModel, isDeepSeekOfficialUrl } from '../../utils/deepseekOfficial';
import { isMimoOfficialChatModel, isMimoOfficialUrl } from '../../utils/mimoOfficial';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface TableEditorNodeInlineProps {
  node: CanvasNode;
  isDark: boolean;
  nodes: CanvasNode[];
  connections: Connection[];
  updateNode: (nodeId: string, updates: Partial<CanvasNode>) => void;
  apiConfigs: ApiConfig[];
  globalApiKey: string;
  dataVersion?: number;
  activeDropdown?: { nodeId: string; type: string } | null;
  setActiveDropdown?: React.Dispatch<React.SetStateAction<{ nodeId: string; type: string } | null>>;
}

const MIN_COL_WIDTH = 60;
const DEFAULT_COL_WIDTH = 120;
const MIN_ROW_HEIGHT = 36;
const DEFAULT_ROW_HEIGHT = 48;

export const TableEditorNodeInline: React.FC<TableEditorNodeInlineProps> = ({
  node,
  isDark,
  nodes,
  connections,
  updateNode,
  apiConfigs,
  globalApiKey,
  dataVersion,
  activeDropdown = null,
  setActiveDropdown = setStoreActiveDropdown,
}) => {
    useUiLanguage();
  const savedColumns = (node.settings?.tableColumns as string[] | undefined) || [];
  const savedRows = (node.settings?.tableRows as DynamicTableRow[] | undefined) || [];
  const savedColWidths = (node.settings?.colWidths as Record<string, number> | undefined) || {};
  const savedRowHeights = (node.settings?.rowHeights as Record<string, number> | undefined) || {};
  const derivedColumns = useMemo(() => {
    if (savedColumns.length > 0) return savedColumns;
    if (savedRows.length > 0) {
      const keys = Object.keys(savedRows[0]).filter(k => k !== 'id');
      return keys;
    }
    return [];
  }, [savedColumns, savedRows]);
  const [columns, setColumns] = useState<string[]>(() => derivedColumns);
  const [rows, setRows] = useState<DynamicTableRow[]>(() => savedRows);
  const [colWidths, setColWidths] = useState<Record<string, number>>(() => savedColWidths);
  const [rowHeights, setRowHeights] = useState<Record<string, number>>(() => savedRowHeights);
  const [parseError, setParseError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'table' | 'markdown'>('table');
  const [isParsing, setIsParsing] = useState(false);
  const [parseStage, setParseStage] = useState('');
  const [customPrompt, setCustomPrompt] = useState<string>(
    () => (node.settings?.customPrompt as string) || ''
  );
  const [promptExpanded, setPromptExpanded] = useState(false);
  const resizeRef = useRef<{ col: string; startX: number; startW: number } | null>(null);
  const rowResizeRef = useRef<{ rowId: string; startY: number; startH: number } | null>(null);
  const colWidthsRef = useRef(colWidths);
  const rowHeightsRef = useRef(rowHeights);
  const textareaRefsMap = useRef<Map<string, HTMLTextAreaElement>>(new Map());
  colWidthsRef.current = colWidths;
  rowHeightsRef.current = rowHeights;

  const chatModels = useMemo(
    () => withCodexChatModels(apiConfigs.filter(c => c.type === 'Chat')),
    [apiConfigs],
  );
  const resolveChatModelId = useCallback(
    (modelId: string | undefined) => {
      const saved = String(modelId || '').trim();
      if (!saved) return chatModels[0]?.id || '';
      if (chatModels.some(c => c.id === saved)) return saved;
      const byLegacy = chatModels.find(c => c.modelName === saved || (c.modelName || c.id) === saved);
      return byLegacy?.id || chatModels[0]?.id || saved;
    },
    [chatModels],
  );
  const savedModel = resolveChatModelId(node.settings?.selectedChatModel as string | undefined);
  const [selectedModel, setSelectedModel] = useState<string>(() => savedModel);

  useEffect(() => {
    if (derivedColumns.length > 0) setColumns(derivedColumns);
    if (savedRows.length > 0) setRows(savedRows);
    if (Object.keys(savedColWidths).length > 0) setColWidths(savedColWidths);
    if (Object.keys(savedRowHeights).length > 0) setRowHeights(savedRowHeights);
  }, [node.settings?.tableColumns, node.settings?.tableRows, node.settings?.colWidths, node.settings?.rowHeights, dataVersion, derivedColumns, savedColWidths, savedRowHeights]);

  useEffect(() => {
    const m = resolveChatModelId(node.settings?.selectedChatModel as string | undefined);
    if (m && m !== selectedModel) setSelectedModel(m);
  }, [node.settings?.selectedChatModel, resolveChatModelId, selectedModel]);

  const selectedChat = chatModels.find(c => c.id === selectedModel);
  const selectedModelName = selectedChat?.modelName || selectedModel;
  const codexSelected = isCodexChatModel(selectedModel);
  const isGemini = isGeminiChatModel(selectedModel, selectedModelName);
  const showReasoning = codexSelected || supportsReasoningEffortForModel(selectedModel, selectedModelName);
  const geminiApiFormat = normalizeGeminiApiFormat(node.settings?.tableGeminiApiFormat);
  const reasoningEffort = normalizeReasoningEffortForModel(
    selectedModel,
    node.settings?.tableReasoningEffort,
    selectedModelName,
  ) as ReasoningEffort;
  const platformGroup = String(node.settings?.platformGroup || getModelSettings(selectedModel)?.platformGroup || PLATFORM_GROUP_AUTO);
  const ossImageBase64 = Boolean(node.settings?.ossImageBase64);
  const showGatewayKeyPicker = useShowGatewayKeyPicker(selectedChat, apiConfigManager.getGlobalBaseUrl());
  const showPlatformGroup = !codexSelected && showGatewayKeyPicker;
  const patchSettings = (extra: Record<string, unknown>) => {
    updateNode(node.id, { settings: { ...node.settings, ...extra } });
  };

  const getColWidth = useCallback(
    (col: string) => colWidths[col] ?? DEFAULT_COL_WIDTH,
    [colWidths]
  );

  const getRowHeight = useCallback(
    (rowId: string) => rowHeights[rowId] ?? DEFAULT_ROW_HEIGHT,
    [rowHeights]
  );

  const tableMode = node.settings?.tableMode === 'generate-list' ? 'generate-list' : 'organize';
  const imageChannels = useMemo(
    () => (tableMode === 'generate-list' ? listTableImageChannels(node.id, nodes, connections || []) : []),
    [tableMode, node.id, nodes, connections],
  );
  const rowImageBindings = useMemo(
    () => resolveTableRowImageBindings({ ...node, settings: { ...node.settings, tableRows: rows } }, imageChannels),
    [node, rows, imageChannels],
  );
  useEffect(() => {
    if (!rows.length || !imageChannels.length) return;
    const saved = node.settings?.tableRowImageBindings as typeof rowImageBindings | undefined;
    if (!rows.some(row => imageChannels.some(channel => channel.mode === 'sequence' && !Array.isArray(saved?.[row.id]?.[channel.id])))) return;
    updateNode(node.id, { settings: { ...node.settings, tableRowImageBindings: rowImageBindings } });
  }, [node.id, node.settings, rows, imageChannels, rowImageBindings, updateNode]);

  const persistData = useCallback(
    (cols?: string[], newRows?: DynamicTableRow[], widths?: Record<string, number>, heights?: Record<string, number>, extra?: Record<string, unknown>) => {
      const colsToSave = cols ?? columns;
      const rowsToSave = newRows ?? rows;
      const widthsToSave = widths ?? colWidths;
      const heightsToSave = heights ?? rowHeights;
      if (cols) setColumns(cols);
      if (newRows) setRows(newRows);
      if (widths) setColWidths(widths);
      if (heights) setRowHeights(heights);
      updateNode(node.id, {
        settings: {
          ...node.settings,
          tableColumns: colsToSave,
          tableRows: rowsToSave,
          colWidths: widthsToSave,
          rowHeights: heightsToSave,
          selectedChatModel: selectedModel,
          customPrompt: customPrompt.trim() || undefined,
          ...extra,
          tableRowImageBindings: tableMode === 'generate-list'
            ? resolveTableRowImageBindings({ ...node, settings: {
                ...node.settings,
                tableRows: rowsToSave,
                tableRowImageBindings: extra?.tableRowImageBindings ?? rowImageBindings,
              } }, imageChannels)
            : node.settings?.tableRowImageBindings,
        },
      });
    },
    [node, selectedModel, customPrompt, columns, rows, colWidths, rowHeights, rowImageBindings, tableMode, imageChannels, updateNode]
  );

  const sourceText = useMemo(
    () => readTableUpstreamText(node.id, nodes, connections || []),
    [connections, nodes, node.id, dataVersion],
  );
  const upstreamChips = useMemo(
    () => listTableUpstreamChips(node.id, nodes, connections || []),
    [connections, nodes, node.id, dataVersion],
  );

  const handleParse = useCallback(async () => {
    setParseError(null);
    const text = sourceText || (node.settings?.rawText as string) || '';
    if (!text.trim()) {
      setParseError('请先连接文本/Agent 节点，或粘贴要解析的内容');
      return;
    }
    const modelConfig =
      chatModels.find(c => c.id === selectedModel) ||
      chatModels.find(c => (c.modelName || c.id) === selectedModel) ||
      chatModels[0];
    if (!modelConfig) {
      setParseError('请先配置 Chat API');
      return;
    }
    const baseUrl = (
      apiConfigManager.getResolvedModelBaseUrl(modelConfig.id) ||
      modelConfig.url ||
      'https://ai.comfly.org'
    ).replace(/\/+$/, '');
    const lockModelKey =
      isDeepSeekOfficialChatModel(modelConfig.id) ||
      isDeepSeekOfficialUrl(baseUrl) ||
      isMimoOfficialChatModel(modelConfig.id) ||
      isMimoOfficialUrl(baseUrl);
    const apiKey = resolveNodeApiKey(modelConfig.key, globalApiKey, undefined, {
      platformGroup: lockModelKey ? PLATFORM_GROUP_MODEL_KEY : platformGroup,
      modelId: modelConfig.id,
      modelName: modelConfig.modelName || modelConfig.id,
      baseUrl,
      modelSavedApiKeyId: modelConfig.savedApiKeyId,
    });
    if (!apiKey) {
      setParseError('请先配置 API Key');
      return;
    }
    const chatCall = {
      baseUrl,
      apiKey,
      modelName: modelConfig.modelName || modelConfig.id || 'gemini-3-pro-preview',
      modelId: modelConfig.id,
      format: isGemini ? geminiApiFormat : 'openai' as const,
      reasoningEffort,
    };
    setIsParsing(true);
    setParseStage(tableMode === 'generate-list' ? '规划中' : '');
    try {
      if (tableMode === 'generate-list') {
        const extracted = customPrompt.trim() ? null : extractSeriesTable(text);
        if (extracted) {
          persistData(extracted.columns, extracted.rows, undefined, undefined, { tablePlan: '已按上游原文拆分', tableMode: 'generate-list', tableRowImageBindings: {} });
          return;
        }
        const result = await generateListTableWithLLM(text, {
          ...chatCall,
          customPrompt: customPrompt.trim() || undefined,
          mediaHierarchy: describeTableChannels(listTableImageChannels(node.id, nodes, connections || []), nodes),
          onStage: (stage) => setParseStage(stage === 'planning' ? '规划中' : stage === 'repairing' ? '修正格式' : '生成表格'),
        });
        persistData(result.columns, result.rows, undefined, undefined, { tablePlan: result.plan, tableMode: 'generate-list', tableRowImageBindings: {} });
      } else {
        const result = await classifyTableWithLLM(text, {
          ...chatCall,
          customPrompt: customPrompt.trim() || undefined,
        });
        persistData(result.columns, result.rows);
      }
    } catch (e) {
      setParseError(e instanceof Error ? e.message : '解析失败');
    } finally {
      setIsParsing(false);
      setParseStage('');
    }
  }, [sourceText, node.settings?.rawText, selectedModel, chatModels, globalApiKey, customPrompt, persistData, tableMode, node.id, nodes, connections, platformGroup, geminiApiFormat, reasoningEffort, isGemini]);

  const handleAddRow = useCallback(() => {
    const newRow: DynamicTableRow = { id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 9)}` };
    columns.forEach(col => { newRow[col] = ''; });
    persistData(undefined, [...rows, newRow]);
  }, [columns, rows, persistData]);

  const handleDeleteRow = useCallback(
    (rowId: string) => {
      persistData(undefined, rows.filter(r => r.id !== rowId));
    },
    [columns, rows, persistData]
  );

  const handleCellChange = useCallback(
    (rowId: string, col: string, value: string) => {
      persistData(
        undefined,
        rows.map(r => (r.id === rowId ? { ...r, [col]: value } : r))
      );
    },
    [columns, rows, persistData]
  );

  const handleResizeStart = useCallback(
    (col: string, e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault();
      resizeRef.current = { col, startX: e.clientX, startW: getColWidth(col) };
      let raf: number | null = null;
      let latestX = e.clientX;
      const apply = () => {
        raf = null;
        if (!resizeRef.current) return;
        const dx = latestX - resizeRef.current.startX;
        const newW = Math.max(MIN_COL_WIDTH, resizeRef.current.startW + dx);
        const next = { ...colWidthsRef.current, [col]: newW };
        colWidthsRef.current = next;
        setColWidths(next);
      };
      const onMove = (ev: MouseEvent) => {
        latestX = ev.clientX;
        if (raf === null) raf = requestAnimationFrame(apply);
      };
      const onUp = () => {
        if (raf !== null) {
          cancelAnimationFrame(raf);
          apply();
        }
        resizeRef.current = null;
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        persistData(undefined, undefined, { ...colWidthsRef.current });
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [getColWidth, persistData]
  );

  /** 一键调整行高：根据每行单元格内容自动计算高度，使文字完整显示 */
  const handleAutoFitRowHeights = useCallback(() => {
    const nextHeights: Record<string, number> = {};
    for (const row of rows) {
      let maxH = MIN_ROW_HEIGHT;
      for (const col of columns) {
        const el = textareaRefsMap.current.get(`${row.id}-${col}`);
        if (el) {
          const scrollH = el.scrollHeight;
          if (scrollH > 0) {
            maxH = Math.max(maxH, scrollH + 16);
          }
        }
      }
      nextHeights[row.id] = maxH;
    }
    setRowHeights(nextHeights);
    rowHeightsRef.current = nextHeights;
    persistData(undefined, undefined, undefined, nextHeights);
  }, [rows, columns, persistData]);

  const handleRowResizeStart = useCallback(
    (rowId: string, e: React.MouseEvent<HTMLTableDataCellElement>) => {
      e.preventDefault();
      rowResizeRef.current = { rowId, startY: e.clientY, startH: getRowHeight(rowId) };
      let raf: number | null = null;
      let latestY = e.clientY;
      const apply = () => {
        raf = null;
        if (!rowResizeRef.current) return;
        const dy = latestY - rowResizeRef.current.startY;
        const newH = Math.max(MIN_ROW_HEIGHT, rowResizeRef.current.startH + dy);
        const next = { ...rowHeightsRef.current, [rowId]: newH };
        rowHeightsRef.current = next;
        setRowHeights(next);
      };
      const onMove = (ev: MouseEvent) => {
        latestY = ev.clientY;
        if (raf === null) raf = requestAnimationFrame(apply);
      };
      const onUp = () => {
        if (raf !== null) {
          cancelAnimationFrame(raf);
          apply();
        }
        rowResizeRef.current = null;
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        persistData(undefined, undefined, undefined, { ...rowHeightsRef.current });
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    },
    [getRowHeight, persistData]
  );

  const markdownText = useMemo(() => (columns.length ? rowsToMarkdown(rows, columns) : ''), [rows, columns]);

  const dark = isDark;
  const bg = dark ? 'bg-[#1f1f1f]' : 'bg-white';
  const textCls = dark ? 'text-zinc-200' : 'text-zinc-800';
  const border = dark ? 'border-white/[0.06]' : 'border-black/[0.06]';
  const inputCls = dark
    ? 'bg-transparent border-white/[0.08] text-zinc-200 placeholder-zinc-600 focus:bg-white/[0.03]'
    : 'bg-transparent border-black/[0.08] text-zinc-800 placeholder-zinc-400 focus:bg-black/[0.02]';
  const tabActive = dark ? 'bg-white/10 text-zinc-100 shadow-sm' : 'bg-white text-zinc-900 shadow-sm';
  const tabInactive = dark ? 'text-zinc-500 hover:text-zinc-200' : 'text-zinc-500 hover:text-zinc-800';
  const headerBg = dark ? 'text-zinc-500' : 'text-zinc-400';
  const segment = `flex items-center gap-0.5 rounded-md p-0.5 ${dark ? 'bg-white/[0.04]' : 'bg-black/[0.04]'}`;
  const ghostBtn = `flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] transition-colors disabled:opacity-40 ${
    dark ? 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100' : 'text-zinc-500 hover:bg-black/[0.05] hover:text-zinc-900'
  }`;
  const muted = dark ? 'text-zinc-500' : 'text-zinc-400';

  return (
    <div className="relative h-full min-h-0 w-full">
    <div className={`flex min-h-0 h-full w-full flex-col overflow-hidden rounded-2xl ${bg}`}>
      {/* 左侧标题区可拖动节点 */}
      <div className="flex flex-shrink-0 items-center gap-2 px-3 pt-2.5 pb-2" data-table-editor-prompt>
        <div
          className={`flex-1 min-w-0 flex items-center gap-2 cursor-grab active:cursor-grabbing select-none touch-none ${textCls}`}
          title={tUi("拖动节点")}
        >
          <span className="text-[13px] font-medium tracking-tight truncate">{tUi("表格编辑器")}</span>
          {rows.length > 0 ? <span className={`text-[10px] tabular-nums ${muted}`}>{rows.length}{tUi(" 行")}</span> : null}
        </div>
        <button
          type="button"
          onClick={() => setPromptExpanded(!promptExpanded)}
          onMouseDown={e => e.stopPropagation()}
          className={`${ghostBtn} ${customPrompt.trim() ? (dark ? 'text-zinc-200' : 'text-zinc-800') : ''}`}
        >
          Prompt
          {promptExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
      </div>
      {promptExpanded && (
        <div className="flex-shrink-0 px-3 pb-2">
          <textarea
            data-table-editor-textarea
            value={customPrompt}
            onChange={e => setCustomPrompt(e.target.value)}
            onBlur={() => updateNode(node.id, { settings: { ...node.settings, customPrompt: customPrompt.trim() || undefined } })}
            placeholder={tableMode === 'generate-list' ? tUi("例如：每行都是白底电商主图，不要文字") : tUi("例如：我需要更加细致的分镜、我不需要xxx镜头等")}
            rows={3}
            className={`w-full text-[11px] leading-relaxed px-2.5 py-2 rounded-lg border ${inputCls} resize-none focus:outline-none overflow-y-auto minimal-scrollbar cursor-text`}
          />
        </div>
      )}

      <div
        className="flex flex-shrink-0 items-center justify-between gap-2 px-3 pb-2"
        data-table-editor-controls
        onMouseDown={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-1.5">
         <div className={segment}>
          <button
            type="button"
            onClick={() => updateNode(node.id, { settings: { ...node.settings, tableMode: 'organize' } })}
            className={`px-2 py-0.5 text-[11px] rounded ${tableMode === 'organize' ? tabActive : tabInactive}`}
          >
            {tUi("整理")}</button>
          <button
            type="button"
            onClick={() => updateNode(node.id, { settings: { ...node.settings, tableMode: 'generate-list' } })}
            className={`px-2 py-0.5 text-[11px] rounded ${tableMode === 'generate-list' ? tabActive : tabInactive}`}
          >
            {tUi("生成列表")}</button>
         </div>
         <div className={segment}>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`px-2 py-0.5 text-[11px] rounded ${viewMode === 'table' ? tabActive : tabInactive}`}
          >
            {tUi("表格")}</button>
          <button
            type="button"
            onClick={() => setViewMode('markdown')}
            className={`px-2 py-0.5 text-[11px] rounded ${viewMode === 'markdown' ? tabActive : tabInactive}`}
          >
            Markdown
          </button>
         </div>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={handleAutoFitRowHeights}
            disabled={rows.length === 0}
            title={tUi("行高自适应：根据内容自动调整所有行高")}
            className={ghostBtn}
          >
            <AlignVerticalSpaceAround className="w-3.5 h-3.5" />
          </button>
          <button type="button" onClick={handleAddRow} title={tUi("添加一行")} className={ghostBtn}>
            <Plus className="w-3.5 h-3.5" />{tUi("行")}</button>
        </div>
      </div>

      {upstreamChips.length > 0 && (
        <div
          className="flex items-center gap-1.5 px-3 pb-2 overflow-x-auto minimal-scrollbar"
          data-table-editor-controls
          onMouseDown={e => e.stopPropagation()}
        >
          {upstreamChips.map(chip => chip.kind === 'image' ? (
            <span key={chip.id} className="shrink-0" title={chip.label}>
              {chip.thumb ? (
                <img src={chip.thumb} alt="" className="h-6 w-6 rounded-md object-cover" draggable={false} />
              ) : (
                <span className={`flex h-6 w-6 items-center justify-center rounded-md text-[10px] ${dark ? 'bg-zinc-700 text-zinc-300' : 'bg-zinc-200 text-zinc-600'}`}>{tUi("图")}</span>
              )}
            </span>
          ) : (
            <span
              key={chip.id}
              className={`shrink-0 max-w-[180px] truncate rounded-md px-2 py-1 text-[10px] ${dark ? 'bg-white/[0.04] text-zinc-400' : 'bg-black/[0.04] text-zinc-500'}`}
              title={chip.snippet || chip.label}
            >
              {chip.kind === 'agent' ? 'Agent' : tUi("文本")} · {chip.snippet || chip.label}
            </span>
          ))}
        </div>
      )}

      {parseError && (
        <div className={`px-2 py-1.5 text-[11px] text-amber-500 border-b ${border} bg-amber-500/10`}>
          {parseError}
        </div>
      )}

      <div
        className={`flex min-h-0 flex-1 flex-col overflow-auto overscroll-contain border-t px-2 pb-1 ${border}`}
        style={{ scrollbarWidth: 'thin', scrollbarColor: dark ? '#71717a transparent' : '#a1a1aa transparent', scrollbarGutter: 'stable' }}
        data-table-editor-scroll
        onPointerDown={event => { if (event.target === event.currentTarget) event.stopPropagation(); }}
        onMouseDown={event => { if (event.target === event.currentTarget) event.stopPropagation(); }}
      >
        {rows.length === 0 && viewMode === 'table' ? (
          <div className={`text-center py-6 text-xs ${dark ? 'text-zinc-500' : 'text-zinc-400'}`}>
            {sourceText
              ? (tableMode === 'generate-list' ? tUi("点击上方刷新，生成可逐行绘画的列表") : tUi("点击上方刷新，调用大模型智能分类"))
              : tUi("连接文本或 Agent 后，点击刷新解析")}
          </div>
        ) : viewMode === 'markdown' ? (
          <pre
            className={`mt-2 shrink-0 text-[11px] leading-relaxed p-3 rounded-lg ${dark ? 'bg-white/[0.03] text-zinc-300' : 'bg-black/[0.02] text-zinc-700'} whitespace-pre-wrap font-mono min-h-[80px]`}
          >
            {markdownText || '（暂无内容）'}
          </pre>
        ) : (
          <div className="shrink-0">
            <table className="w-full text-[11px] border-collapse" style={{ tableLayout: 'fixed', minWidth: 36 + imageChannels.length * 72 + columns.reduce((a, c) => a + getColWidth(c), 0) }}>
              <colgroup>
                <col style={{ width: 36 }} />
                {imageChannels.map(channel => (
                  <col key={channel.id} style={{ width: 72 }} />
                ))}
                {columns.map(col => (
                  <col key={col} style={{ width: getColWidth(col) }} />
                ))}
              </colgroup>
              <thead className={`sticky top-0 z-[1] ${bg}`}>
                <tr>
                  <th className={`w-9 px-1 py-2 border-b ${border} ${headerBg} text-[10px] font-normal text-center`}>#</th>
                  {imageChannels.map((channel, index) => (
                    <th key={channel.id} className={`px-2 py-2 border-b ${border} ${headerBg} text-[10px] font-normal text-left`}>
                      <span className="block truncate">{tUi("输入")}{index + 1} <span className="opacity-60">· {tUi(channel.label)}</span></span>
                    </th>
                  ))}
                  {columns.map(col => (
                    <th key={col} className={`px-2 py-2 border-b ${border} ${headerBg} text-[10px] font-normal tracking-wide text-left relative group`} style={{ width: getColWidth(col) }}>
                      <span className="truncate block">{col}</span>
                      <span
                        data-table-resize-handle
                        onMouseDown={e => { e.stopPropagation(); e.preventDefault(); handleResizeStart(col, e); }}
                        className={`absolute right-0 top-2 bottom-2 w-px cursor-col-resize shrink-0 ${dark ? 'bg-white/[0.06] hover:bg-white/40' : 'bg-black/[0.06] hover:bg-black/40'} after:absolute after:-inset-x-1 after:inset-y-0 after:content-['']`}
                        title={tUi("拖拽调整列宽")}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <React.Fragment key={row.id}>
                  <tr className={`relative group/row transition-colors ${dark ? 'hover:bg-white/[0.02]' : 'hover:bg-black/[0.015]'}`} style={{ height: getRowHeight(row.id) }}>
                    <td className="px-1 py-2 text-center align-top">
                      <span className={`block text-[10px] tabular-nums group-hover/row:hidden ${muted}`}>{idx + 1}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteRow(row.id)}
                        className={`hidden group-hover/row:inline-flex p-0.5 rounded ${muted} hover:text-red-400`}
                        title={tUi("删除行")}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </td>
                    {imageChannels.map(channel => {
                      const mediaIds = rowImageBindings[row.id]?.[channel.id] ?? channel.nodeIds;
                      return (
                        <td key={channel.id} className="px-2 py-2 align-top">
                          <div className="flex flex-wrap gap-0.5">
                            {mediaIds.length ? mediaIds.map(mediaId => {
                              const url = tableChannelPreviewUrl(nodes.find(n => n.id === mediaId));
                              return url ? (
                                <img key={mediaId} src={url} alt="" className="h-7 w-7 rounded-md object-cover" draggable={false} />
                              ) : (
                                <span key={mediaId} className={`h-7 w-7 rounded-md ${dark ? 'bg-white/[0.06]' : 'bg-black/[0.06]'}`} />
                              );
                            }) : (
                              <span className={`text-[10px] ${dark ? 'text-zinc-500' : 'text-zinc-400'}`}>—</span>
                            )}
                          </div>
                          {(channel.mode === 'sequence' || !mediaIds.length) && (
                            <RoundedSelect isDark={isDark}
                              aria-label={`第${idx + 1}行${channel.label}素材`}
                              title={tUi("选择与本行提示词对应的素材图")}
                              value={mediaIds[0] || ''}
                              className={`mt-1 w-full min-w-0 rounded border-0 text-[10px] ${inputCls}`}
                              onValueChange={selectedValue => persistData(undefined, undefined, undefined, undefined, {
                                tableRowImageBindings: {
                                  ...rowImageBindings,
                                  [row.id]: { ...rowImageBindings[row.id], [channel.id]: selectedValue ? [selectedValue] : [] },
                                },
                              })}
                            >
                              <option value="">{tUi("未绑定")}</option>
                              {channel.nodeIds.map((id, index) => (
                                <option key={id} value={id}>{index + 1} · {nodes.find(n => n.id === id)?.nodeName || tUi("图片")}</option>
                              ))}
                            </RoundedSelect>
                          )}
                        </td>
                      );
                    })}
                    {columns.map(col => (
                      <td key={col} className="px-1 py-1 align-top overflow-hidden" style={{ width: getColWidth(col) }}>
                        <textarea
                          data-table-editor-textarea
                          ref={el => {
                            if (el) textareaRefsMap.current.set(`${row.id}-${col}`, el);
                            else textareaRefsMap.current.delete(`${row.id}-${col}`);
                          }}
                          value={row[col] ?? ''}
                          onChange={e => handleCellChange(row.id, col, e.target.value)}
                          placeholder={col}
                          rows={2}
                          className={`w-full min-w-0 px-1 py-1 text-[11px] leading-relaxed border-0 focus:outline-none rounded-md resize-none overflow-y-auto overscroll-contain cursor-text ${inputCls}`}
                          style={{ minHeight: getRowHeight(row.id) - 16, scrollbarWidth: 'thin' }}
                        />
                      </td>
                    ))}
                  </tr>
                  <tr className="group/resize">
                    <td
                      colSpan={columns.length + imageChannels.length + 1}
                      className={`p-0 h-[5px] cursor-row-resize border-b ${border} ${dark ? 'hover:bg-white/10' : 'hover:bg-black/10'}`}
                      data-table-resize-handle
                      title={tUi("拖拽调整行高")}
                      onMouseDown={e => { e.stopPropagation(); e.preventDefault(); handleRowResizeStart(row.id, e); }}
                    />
                  </tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {/* 表格下方剩余空白：和标题一样拖动节点，单元格、按钮仍各自处理 */}
        <div className="min-h-3 flex-1" data-table-editor-drag />
      </div>
      <div
        data-node-header-toolbar
        data-table-editor-drag
        title={tUi("拖动节点")}
        className={`qiaodoumayi-aux-gen-toolbar flex h-14 shrink-0 cursor-grab items-center gap-2 border-t px-3 active:cursor-grabbing ${border}`}
      >
        <ChatModelDropdown
          scopeId={node.id}
          dropdownType="table-editor-chat-model"
          value={selectedModel}
          models={chatModels}
          isDark={dark}
          activeDropdown={activeDropdown}
          setActiveDropdown={setActiveDropdown}
          disabled={isParsing}
          menuPlacement="above"
          scrollToSelected={false}
          showChannelBar
          menuMaxHeight={360}
          leadingIcon={<Text size={13} />}
          onSelect={modelId => {
            setSelectedModel(modelId);
            const mem = getModelSettings(modelId);
            patchSettings({
              selectedChatModel: modelId,
              platformGroup: mem?.platformGroup || PLATFORM_GROUP_AUTO,
            });
          }}
        />
        {isGemini ? (
          <GeminiApiFormatDropdown
            nodeId={node.id}
            dropdownType="table-editor-gemini-api-format"
            value={geminiApiFormat}
            isDark={dark}
            activeDropdown={activeDropdown}
            setActiveDropdown={setActiveDropdown}
            onSelect={format => patchSettings({ tableGeminiApiFormat: format })}
            buttonClassName="shrink-0 text-xs"
            menuClassName="w-44"
          />
        ) : null}
        {showReasoning ? (
          <ReasoningEffortDropdown
            nodeId={node.id}
            dropdownType="table-editor-reasoning-effort"
            value={reasoningEffort}
            isDark={dark}
            activeDropdown={activeDropdown}
            setActiveDropdown={setActiveDropdown}
            onSelect={effort => patchSettings({ tableReasoningEffort: effort })}
            buttonClassName="shrink-0 text-xs"
            modelId={selectedModel}
            modelName={selectedModelName}
          />
        ) : null}
        {showPlatformGroup ? (
          <PlatformGroupPicker
            nodeId={node.id}
            platformGroup={platformGroup}
            modelName={selectedModelName}
            modelId={selectedModel}
            modelConfigId={selectedChat?.id}
            isDark={dark}
            onGroupChange={group => patchSettings({ platformGroup: group })}
            compact
            buttonVariant="square"
          />
        ) : null}
        {!codexSelected ? (
          <label
            className={`sketch-chat-web-chip${dark ? ' sketch-chat-web-chip--dark' : ''}`}
            title={tUi("图片改用 Base64 发送")}
            onMouseDown={e => e.stopPropagation()}
          >
            <input
              type="checkbox"
              checked={ossImageBase64}
              onChange={e => patchSettings({ ossImageBase64: e.target.checked })}
              className="h-3 w-3 cursor-pointer"
            />
            <span className="whitespace-nowrap">B64</span>
          </label>
        ) : null}
        <span className="ml-auto" />
        <button
          type="button"
          onClick={handleParse}
          disabled={isParsing}
          title={tableMode === 'generate-list' ? (parseStage || tUi("按上游文字拆成列表")) : tUi("调用大模型智能分类")}
          className={`${ghostBtn} h-7 w-7 justify-center px-0`}
        >
          {isParsing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
    {/* 卡片下方的画布空白：节点盒外，默认点到的是画布，拖不动这张卡片 */}
    <div
      data-table-editor-drag
      title={tUi("拖动节点")}
      className="absolute left-4 right-4 top-full z-[2] h-10 cursor-grab touch-none active:cursor-grabbing"
    />
    </div>
  );
};
