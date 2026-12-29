import React, { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode } from '../../types';
import { MediaAdjustPanelChrome } from '../../components/UI/mediaAdjust/MediaAdjustPanelChrome';
import { SlidingSegmentedRow } from '../../components/UI/SlidingSegmentedRow';
import { showAppToast } from '../../utils/appToastBridge';
import {
    hasCachedCutoutModel,
    pickCutoutDevice,
    runImageCutoutToNode,
    type CutoutDevice,
} from './convertCutout';
import { describeCutoutFailure } from './imglyModelFetch';
import {
    applyPreset,
    CUTOUT_PRESET_LABELS,
    CUTOUT_PRESETS,
    CUTOUT_STORAGE_KEY,
    loadSettings,
    matchPreset,
    presetHint,
    resetSettings,
    type CutoutSettings,
} from './cutoutCore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function AdjustRow({
    label,
    isDark,
    children,
}: {
    label: string;
    isDark: boolean;
    children: React.ReactNode;
}) {
    useUiLanguage();
    return (
        <div className="flex items-center gap-3">
            <div className={`w-[4.25rem] shrink-0 text-[11px] ${isDark ? 'text-white/45' : 'text-zinc-500'}`}>{label}</div>
            {children}
        </div>
    );
}

function readStoredSettings(): CutoutSettings {
    try {
        return loadSettings(localStorage.getItem(CUTOUT_STORAGE_KEY));
    } catch {
        return resetSettings();
    }
}

function writeStoredSettings(settings: CutoutSettings) {
    try {
        localStorage.setItem(CUTOUT_STORAGE_KEY, JSON.stringify(settings));
    } catch {
        /* ignore */
    }
}

export function ImageCutoutHost({
    open,
    sourceNode,
    nodes,
    generateId,
    setNodes,
    setSelectedNodeId,
    onClose,
    isDark = true,
}: {
    open: boolean;
    sourceNode: CanvasNode;
    nodes?: CanvasNode[];
    generateId?: () => string;
    setNodes?: Dispatch<SetStateAction<CanvasNode[]>>;
    setSelectedNodeId?: Dispatch<SetStateAction<string | null>>;
    onClose: () => void;
    isDark?: boolean;
}) {
    useUiLanguage();
    const abortRef = useRef<AbortController | null>(null);
    const [settings, setSettings] = useState<CutoutSettings>(readStoredSettings);
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState(0);
    const [progressText, setProgressText] = useState('');
    const [device, setDevice] = useState<CutoutDevice | ''>('');
    const [modelReady, setModelReady] = useState(false);

    useEffect(() => {
        if (!open) return;
        setRunning(false);
        setProgress(0);
        setProgressText('');
        setSettings(readStoredSettings());
        void pickCutoutDevice().then(setDevice);
        void hasCachedCutoutModel().then(setModelReady);
    }, [open]);

    useEffect(() => () => abortRef.current?.abort(), []);

    const presetLabel =
        CUTOUT_PRESETS.find((item) => item.key === matchPreset(settings))?.shortLabel || CUTOUT_PRESET_LABELS[0];

    const updateSettings = (next: CutoutSettings) => {
        setSettings(next);
        writeStoredSettings(next);
    };

    const startOrStop = async () => {
        if (running) {
            abortRef.current?.abort();
            return;
        }
        if (!generateId || !setNodes) {
            showAppToast('error', '当前画布无法添加抠图节点');
            return;
        }
        const controller = new AbortController();
        abortRef.current = controller;
        setRunning(true);
        setProgress(2);
        setProgressText('正在准备...');
        try {
            await runImageCutoutToNode({
                sourceNode,
                nodes,
                generateId,
                setNodes,
                setSelectedNodeId,
                settings,
                signal: controller.signal,
                onDevice: setDevice,
                onProgress: ({ percent, text }) => {
                    setProgress(percent);
                    setProgressText(text);
                    if (text.startsWith('加载模型:') && text.includes('100%')) {
                        setModelReady(true);
                    }
                },
            });
            if (controller.signal.aborted) return;
            setModelReady(true);
            showAppToast('success', '抠图完成，已添加为新节点');
            onClose();
        } catch (err) {
            const cancelled = Boolean((err as { cancelled?: boolean })?.cancelled) || controller.signal.aborted;
            showAppToast(
                cancelled ? 'info' : 'error',
                cancelled ? '已取消抠图' : describeCutoutFailure(err, '智能抠图失败'),
            );
        } finally {
            if (abortRef.current === controller) abortRef.current = null;
            setRunning(false);
        }
    };

    if (!open) return null;

    return (
        <MediaAdjustPanelChrome
            title={tUi("智能抠图")}
            testId="image-cutout-panel"
            dataAttr="data-image-cutout-panel"
            isDark={isDark}
            width={436}
            generatePlacement="footer"
            bodyClassName="px-4 pb-3"
            onClose={running ? undefined : onClose}
            onGenerate={() => void startOrStop()}
            generateTitle={running ? '停止抠图' : '开始抠图'}
            footer={
                running ? (
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                        <div className="min-w-0 flex-1">
                            <div className={`truncate text-[11px] ${isDark ? 'text-white/45' : 'text-zinc-500'}`}>
                                {progressText || tUi("正在准备...")}
                            </div>
                            <div className={`mt-1 h-1 overflow-hidden rounded-full ${isDark ? 'bg-white/10' : 'bg-black/8'}`}>
                                <div
                                    className={`h-full rounded-full transition-[width] duration-300 ${
                                        isDark ? 'bg-white/80' : 'bg-zinc-900'
                                    }`}
                                    style={{ width: `${progress}%` }}
                                />
                            </div>
                        </div>
                        <span className={`tabular-nums text-[11px] ${isDark ? 'text-white/55' : 'text-zinc-500'}`}>{progress}%</span>
                    </div>
                ) : (
                    <div className={`truncate text-center text-[11px] ${isDark ? 'text-white/30' : 'text-zinc-400'}`}>
                        {modelReady
                            ? tUi("模型已就绪，可直接抠图")
                            : device === 'gpu'
                              ? tUi("本地 GPU 抠图，首次约需下载 95MB 模型")
                              : tUi("本地抠图，无 GPU 时回退 CPU，首次约需下载 95MB 模型")}
                    </div>
                )
            }
        >
            <div className={`flex flex-col gap-2 ${running ? 'pointer-events-none opacity-60' : ''}`}>
                <AdjustRow label={tUi("抠图预设")} isDark={isDark}>
                    <SlidingSegmentedRow
                        isDark={isDark}
                        options={CUTOUT_PRESET_LABELS}
                        value={presetLabel}
                        disabled={running}
                        onChange={(label) => updateSettings(applyPreset(settings, label))}
                    />
                </AdjustRow>
                <AdjustRow label={tUi("边缘精修")} isDark={isDark}>
                    <SlidingSegmentedRow
                        isDark={isDark}
                        options={['开启', '关闭']}
                        value={settings.enabled ? '开启' : '关闭'}
                        disabled={running}
                        onChange={(label) => updateSettings({ ...settings, enabled: label === '开启' })}
                    />
                </AdjustRow>
                <AdjustRow label={tUi("推理引擎")} isDark={isDark}>
                    <div className={`min-w-0 flex-1 text-[11px] ${isDark ? 'text-white/50' : 'text-zinc-500'}`}>
                        {device === 'gpu' ? 'WebGPU · ISNet' : device === 'cpu' ? 'CPU · ISNet' : tUi("检测中…")}
                    </div>
                </AdjustRow>
                <div className={`pl-[4.25rem] text-[11px] leading-relaxed ${isDark ? 'text-white/35' : 'text-zinc-400'}`}>
                    {settings.enabled ? presetHint(settings) : tUi("关闭后只出原始模型结果，不再做去色边和收边")}
                </div>
            </div>
        </MediaAdjustPanelChrome>
    );
}
