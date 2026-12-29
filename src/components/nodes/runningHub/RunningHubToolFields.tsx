import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { listRunningHubTools, type RunningHubModel } from '../../../config/runningHubModels';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';
import { apiConfigManager } from '../../../config/api.manager';
import { resolveModelConfigApiKey } from '../../../utils/savedApiKeys';

/** 增强 / 分层面板里的 RunningHub 子模型与分辨率选择；只渲染控件，参数由面板写入节点。 */
export function RunningHubToolFields({ tool, modelId, resolution, isDark, disabled, labelClass, fieldClass, dropdownListClass,
    segmentActive, segmentIdle, onChange }: {
    tool: NonNullable<RunningHubModel['tool']>; modelId: string; resolution?: string; isDark: boolean; disabled?: boolean;
    labelClass: string; fieldClass: string; dropdownListClass: string; segmentActive: string; segmentIdle: string;
    onChange: (patch: { rhToolModel?: string; rhToolResolution?: string }) => void;
}) {
    useUiLanguage();
    const [open, setOpen] = useState(false);
    const tools = listRunningHubTools(tool);
    const current = resolveRunningHubTool(tool, modelId);
    const resolutions = runningHubToolResolutions(current);
    const currentResolution = resolveRunningHubToolResolution(current, resolution);
    return <>
        <div className="flex items-center gap-2">
            <span className={labelClass}>{tUi('RH 模型')}</span>
            <div className="relative flex-1 min-w-0">
                <button type="button" className={fieldClass} disabled={disabled}
                    onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}>
                    <span className="truncate text-left">{current?.label || tUi('选择模型')}</span>
                    <ChevronDown size={14} className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && (
                    <div className={`absolute z-40 left-0 right-0 bottom-full mb-1 max-h-[260px] overflow-y-auto rounded-lg border p-1 ${dropdownListClass}`}
                        onMouseDown={(e) => e.stopPropagation()}>
                        {tools.map((item) => (
                            <button key={item.id} type="button"
                                className={`w-full text-left px-2 py-1.5 text-sm rounded ${item.id === current?.id ? isDark ? 'bg-white/15' : 'bg-zinc-100' : ''} ${isDark ? 'text-zinc-100 hover:bg-white/10' : 'text-zinc-800 hover:bg-zinc-100'}`}
                                onClick={() => { onChange({ rhToolModel: item.id }); setOpen(false); }}>
                                {item.label}{item.variant ? ` ${item.variant}` : ''}
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
        {resolutions.length > 1 && (
            <div className="flex items-center gap-2">
                <span className={labelClass}>{tUi('分辨率')}</span>
                <div className="flex flex-1 flex-wrap gap-2">
                    {resolutions.map((value) => (
                        <button key={value} type="button" disabled={disabled} aria-pressed={currentResolution === value}
                            className={`flex-1 h-8 min-w-[56px] rounded-lg text-xs border transition-colors ${currentResolution === value ? segmentActive : segmentIdle}`}
                            onClick={() => onChange({ rhToolResolution: value })}>
                            {value}
                        </button>
                    ))}
                </div>
            </div>
        )}
    </>;
}

/** 与模型接口页一致：模型 Key → RH 工作流节点已保存的 Key。 */
export function resolveRunningHubToolKey(modelId: string): string {
    return resolveModelConfigApiKey(apiConfigManager.getConfigById(modelId), '');
}

export function resolveRunningHubTool(tool: NonNullable<RunningHubModel['tool']>, modelId?: string) {
    const tools = listRunningHubTools(tool);
    return tools.find((item) => item.id === modelId) || tools[0];
}

/** Topaz 视频等按输出宽高放大的模型：画布给出档位，提交时按原视频比例换算宽高。 */
export const RUNNINGHUB_SIZED_RESOLUTIONS = ['720P', '1080P', '2K', '4K'] as const;
export const isRunningHubSizedTool = (model?: RunningHubModel) => Boolean(model && JSON.stringify(model.endpoints[0]?.body || {}).includes('"outputWidth"'));

export function runningHubToolResolutions(model?: RunningHubModel): string[] {
    if (model?.resolutions?.length) return model.resolutions;
    return isRunningHubSizedTool(model) ? [...RUNNINGHUB_SIZED_RESOLUTIONS] : [];
}

export function resolveRunningHubToolResolution(model: RunningHubModel | undefined, resolution?: string) {
    const list = runningHubToolResolutions(model);
    return list.find((value) => value === resolution) || (isRunningHubSizedTool(model) ? '1080P' : list[list.length - 1]);
}

/** 按原尺寸比例换算输出宽高（短边对齐档位，取偶数）。 */
export function runningHubOutputSize(resolution: string, source?: { w: number; h: number } | null) {
    const short = ({ '720P': 720, '1080P': 1080, '2K': 1440, '4K': 2160 } as Record<string, number>)[resolution] || 1080;
    const w = source?.w || 16, h = source?.h || 9;
    const scale = short / Math.min(w, h);
    const even = (value: number) => Math.max(2, Math.round(value * scale / 2) * 2);
    return { outputWidth: even(w), outputHeight: even(h) };
}
