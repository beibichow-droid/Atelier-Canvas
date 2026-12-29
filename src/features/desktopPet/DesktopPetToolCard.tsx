import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FolderOpen, Loader2, Trash2 } from 'lucide-react';
import { SettingsPreferenceRow } from '../../components/settings/SettingsPreferenceRow';
import { SettingsToggle } from '../../components/settings/SettingsToggle';
import { isTauriEnvironment } from '../../utils/tauriProxy';
import { actionById, resolveAtlas, type CodexAtlas, type StandardActionId } from './desktopPetFormat';
import { loadDesktopPetSheet, deleteDesktopPetSheet } from './desktopPetAssets';
import { importDesktopPetFromDirectory, importDesktopPetFromFiles, pickDesktopPetFilesInBrowser } from './desktopPetImport';
import { resolvePetPresentation } from './desktopPetRuntime';
import {
    removeImportedPet,
    setDesktopPetSettings,
    useDesktopPetCatalog,
    useDesktopPetSettings,
    type DesktopPetLinkMode,
    type DesktopPetSize,
} from './desktopPetStore';
import { announceCareReminder } from './desktopPetNotifications';
import { DesktopPetSprite } from './DesktopPetSprite';
import './desktopPet.css';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const SIZE_OPTIONS = ['小', '中', '大'] as const;
const LINK_OPTIONS = ['全开', '仅生成', '关闭'] as const;
const PREVIEW_OPTIONS = ['待机', '跑动', '视线'] as const;
const PREFS_OPEN_KEY = 'qiaodoumayi_desktop_pet_prefs_open';

function sizeFromLabel(label: string): DesktopPetSize {
    if (label === '小') return 'small';
    if (label === '大') return 'large';
    return 'medium';
}

function sizeLabel(size: DesktopPetSize): string {
    return size === 'small' ? '小' : size === 'large' ? '大' : '中';
}

function linkFromLabel(label: string): DesktopPetLinkMode {
    if (label === '仅生成') return 'generate';
    if (label === '关闭') return 'off';
    return 'all';
}

function linkLabel(mode: DesktopPetLinkMode): string {
    return mode === 'generate' ? '仅生成' : mode === 'off' ? '关闭' : '全开';
}

function ChoicePills({
    label,
    options,
    value,
    onChange,
}: {
    label: string;
    options: readonly string[];
    value: string;
    onChange: (next: string) => void;
}) {
    useUiLanguage();
    return (
        <div className="settings-mode-pills" role="radiogroup" aria-label={label}>
            {options.map((option) => (
                <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={value === option}
                    className={`settings-pill-btn${value === option ? ' is-active' : ''}`}
                    onClick={() => onChange(option)}
                >
                    {option}
                </button>
            ))}
        </div>
    );
}

function previewActionOf(label: string, hasLook: boolean): { action: StandardActionId | 'look'; lookIndex?: number } {
    if (label === '跑动') return { action: 'running' };
    if (label === '视线' && hasLook) return { action: 'look', lookIndex: 4 };
    return { action: 'idle' };
}

export function DesktopPetToolCard({ isDark }: { isDark: boolean }) {
    useUiLanguage();
    const settings = useDesktopPetSettings();
    const catalog = useDesktopPetCatalog();
    const active = catalog.find((item) => item.id === settings.activePetId) ?? catalog[0];
    const [src, setSrc] = useState<string | null>(active?.spritesheetUrl || null);
    const [atlas, setAtlas] = useState<CodexAtlas | null>(null);
    const [previewLabel, setPreviewLabel] = useState<(typeof PREVIEW_OPTIONS)[number]>('待机');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [previewHovered, setPreviewHovered] = useState(false);
    const [helpOpen, setHelpOpen] = useState(false);
    const [prefsOpen, setPrefsOpen] = useState(() => {
        try {
            return localStorage.getItem(PREFS_OPEN_KEY) === '1';
        } catch {
            return false;
        }
    });

    useEffect(() => {
        let revoked: string | null = null;
        let cancelled = false;
        const current = catalog.find((item) => item.id === settings.activePetId) ?? catalog[0];
        const apply = async () => {
            let nextSrc = current?.spritesheetUrl || null;
            if (current?.source === 'imported') {
                const blob = await loadDesktopPetSheet(current.id);
                if (blob && !cancelled) {
                    nextSrc = URL.createObjectURL(blob);
                    revoked = nextSrc;
                }
            }
            if (!nextSrc || cancelled) return;
            const image = await new Promise<HTMLImageElement>((resolve, reject) => {
                const el = new Image();
                el.onload = () => resolve(el);
                el.onerror = () => reject(new Error('图集无法预览'));
                el.src = nextSrc;
            });
            if (cancelled) return;
            setSrc(nextSrc);
            setAtlas(resolveAtlas(image.naturalWidth, image.naturalHeight, current?.spriteVersionNumber));
        };
        void apply().catch((err) => {
            if (!cancelled) {
                setSrc(null);
                setAtlas(null);
                setError(err instanceof Error ? err.message : String(err));
            }
        });
        return () => {
            cancelled = true;
            if (revoked) URL.revokeObjectURL(revoked);
        };
    }, [catalog, settings.activePetId]);

    useEffect(() => {
        if (!helpOpen) return;
        const close = (event: PointerEvent) => {
            const target = event.target as Element;
            if (target.closest('.desktop-pet-card__help-wrap')) return;
            setHelpOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setHelpOpen(false);
        };
        document.addEventListener('pointerdown', close);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('pointerdown', close);
            document.removeEventListener('keydown', onKey);
        };
    }, [helpOpen]);

    const preview = useMemo(() => {
        const chosen = previewActionOf(previewLabel, Boolean(atlas?.hasLookRows));
        if (chosen.action === 'look') {
            return resolvePetPresentation({
                mood: 'idle',
                dragging: false,
                dragDir: 'none',
                lookIndex: chosen.lookIndex ?? 4,
                transient: null,
                hasLookRows: true,
            });
        }
        const action = actionById(chosen.action);
        return {
            action: action.id,
            row: action.row,
            col: 0,
            frames: action.frames,
            fps: action.fps,
            loop: true,
        };
    }, [atlas?.hasLookRows, previewLabel]);

    const fieldLabel = isDark ? 'text-zinc-400' : 'text-zinc-500';
    const btnDark = isDark ? ' sketch-button-dark' : '';

    const importPet = async () => {
        setBusy(true);
        setError(null);
        setMessage(null);
        try {
            const result = isTauriEnvironment()
                ? await importDesktopPetFromDirectory()
                : await importDesktopPetFromFiles(await pickDesktopPetFilesInBrowser());
            setMessage(`已导入 ${result.displayName}（v${result.spriteVersionNumber}）`);
        } catch (err) {
            const text = err instanceof Error ? err.message : String(err);
            if (!/取消/.test(text)) setError(text);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="canvas-tool-sheet">
            <SettingsPreferenceRow
                title={tUi("显示桌宠")}
                description={tUi("在画布上显示麻衣桌宠。单击展开输入，右键打开本页。")}
                action={
                    <>
                <div className="desktop-pet-card__help-wrap">
                    <button
                        type="button"
                        className={`desktop-pet-card__help-btn${isDark ? ' desktop-pet-card__help-btn--dark' : ''}`}
                        aria-expanded={helpOpen}
                        aria-label={tUi("桌宠使用说明")}
                        onClick={() => setHelpOpen((open) => !open)}
                    >
                        ?
                    </button>
                    {helpOpen ? (
                        <div className={`desktop-pet-card__help${isDark ? ' desktop-pet-card__help--dark' : ''}`} role="note">
                            <strong>{tUi("怎么用")}</strong>
                            <p>{tUi("单击桌宠展开输入栏；＋号可换模型、语音输入或开新聊天；右键打开本页设置。生图、读画布、技能直接在输入栏说即可。待机会偶尔动一下；打开「悬停播放动画」后，只有鼠标移到宠物上才播放。任务处理中会继续动，画布上可拖动。")}</p>
                            <strong>{tUi("对话与通知")}</strong>
                            <p>{tUi("聊天跟随对话中选择的模型；语音转写沿用现有语音配置，朗读使用系统声音。画布 Agent 支持生图、读取画布和技能，本地 Skill 使用你选择的工作目录。关闭画布联动会暂停画布与任务通知。")}</p>
                            <strong>{tUi("导入与切换")}</strong>
                            <p>{tUi("支持 Codex v1/v2 桌宠包（pet.json + spritesheet.webp/png）。可导入多只，在下方列表点名称切换使用。")}</p>
                        </div>
                    ) : null}
                </div>
                <SettingsToggle
                    checked={settings.enabled}
                    onChange={(enabled) => setDesktopPetSettings({ enabled })}
                    label={tUi("显示桌宠")}
                />
                    </>
                }
            />

            <div
                className={`desktop-pet-card__preview${isDark ? '' : ' desktop-pet-card__preview--light'}`}
                onPointerEnter={() => setPreviewHovered(true)}
                onPointerLeave={() => setPreviewHovered(false)}
            >
                {src && atlas ? (
                    <DesktopPetSprite
                        src={src}
                        atlas={atlas}
                        presentation={preview}
                        scale={0.78}
                        paused={!previewHovered}
                    />
                ) : (
                    <span className={fieldLabel}>{tUi("导入 Codex 桌宠后可预览")}</span>
                )}
            </div>

            <SettingsPreferenceRow
                title={tUi("快捷预览")}
                description={tUi("预览待机、跑动或视线动作。")}
                action={
                    <ChoicePills
                        label={tUi("快捷预览")}
                        options={PREVIEW_OPTIONS}
                        value={previewLabel}
                        onChange={(next) => setPreviewLabel(next as (typeof PREVIEW_OPTIONS)[number])}
                    />
                }
            />
            <SettingsPreferenceRow
                title={tUi("显示大小")}
                description={tUi("画布上桌宠的显示尺寸。")}
                action={
                    <ChoicePills
                        label={tUi("显示大小")}
                        options={SIZE_OPTIONS}
                        value={sizeLabel(settings.size)}
                        onChange={(next) => setDesktopPetSettings({ size: sizeFromLabel(next) })}
                    />
                }
            />
            <SettingsPreferenceRow
                title={tUi("画布联动")}
                description={tUi("关闭后暂停画布与任务通知。")}
                action={
                    <ChoicePills
                        label={tUi("画布联动")}
                        options={LINK_OPTIONS}
                        value={linkLabel(settings.linkMode)}
                        onChange={(next) => setDesktopPetSettings({ linkMode: linkFromLabel(next) })}
                    />
                }
            />

            <div className="desktop-pet-card__fold">
                <button
                    type="button"
                    className={`desktop-pet-card__fold-btn${isDark ? ' is-dark' : ''}`}
                    aria-expanded={prefsOpen}
                    onClick={() => {
                        const next = !prefsOpen;
                        setPrefsOpen(next);
                        try {
                            localStorage.setItem(PREFS_OPEN_KEY, next ? '1' : '0');
                        } catch { /* ignore */ }
                    }}
                >
                    <ChevronRight size={13} className={`desktop-pet-card__fold-icon${prefsOpen ? ' is-open' : ''}`} />
                    {tUi("性格与通知")}</button>
                {prefsOpen ? (
                    <div className="desktop-pet-card__fold-body">
                        <label className={`block mb-3 text-[11px] ${fieldLabel}`}>
                            {tUi("性格与称呼")}<textarea aria-label={tUi("桌宠性格")} className="desktop-pet-card__personality" rows={3} maxLength={2000} value={settings.personality} onChange={(event) => setDesktopPetSettings({ personality: event.target.value })} />
                        </label>
                        <div className="canvas-tool-sheet">
                            {([
                                ['notifyGeneration', '生成完成通知', '生成完成或失败时提醒。'],
                                ['notifyAgent', 'Agent 通知', '处理中或待批准时提醒。'],
                                ['notifyCanvas', '画布通知', '画布操作时提醒。'],
                                ['hourlyChime', '定时提醒', '到点直接朗读。'],
                                ['speakReplies', '朗读回复', '朗读聊天回复。'],
                                ['speakNotifications', '朗读通知', '朗读桌宠通知。'],
                                ['lookAtPointer', '视线跟随', '视线跟着鼠标。'],
                                ['hoverAnimate', '悬停动画', '只有鼠标移到宠物上才播放动画。'],
                            ] as const).map(([key, label, desc]) => (
                                <SettingsPreferenceRow
                                    key={key}
                                    title={label}
                                    description={desc}
                                    action={
                                        <SettingsToggle
                                            checked={settings[key]}
                                            label={label}
                                            onChange={(next) => {
                                                setDesktopPetSettings({ [key]: next });
                                                if (key === 'hourlyChime' && next) announceCareReminder();
                                            }}
                                        />
                                    }
                                />
                            ))}
                        </div>
                        {settings.hourlyChime ? (
                            <label className={`desktop-pet-card__chime-interval ${fieldLabel}`}>
                                {tUi("每隔")}<input
                                    type="number"
                                    min={1}
                                    max={240}
                                    aria-label={tUi("提醒间隔分钟")}
                                    value={settings.chimeIntervalMinutes}
                                    onChange={(event) => setDesktopPetSettings({ chimeIntervalMinutes: Number(event.target.value) })}
                                />
                                {tUi("分钟提醒一次，到点会直接朗读")}</label>
                        ) : null}
                    </div>
                ) : null}
            </div>
            <div className="desktop-pet-card__library">
                <div className={`desktop-pet-card__label ${fieldLabel}`}>{tUi("当前桌宠")}</div>
                <div className="desktop-pet-card__pets">
                    {catalog.map((item) => {
                        const activeItem = item.id === settings.activePetId;
                        return (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => setDesktopPetSettings({ activePetId: item.id, enabled: true })}
                                className={`desktop-pet-card__pet${activeItem ? ' is-active' : ''}${isDark ? ' is-dark' : ''}`}
                            >
                                {item.displayName}
                            </button>
                        );
                    })}
                </div>
                <div className="desktop-pet-card__library-bar">
                    {error || message ? (
                        <span className={`text-[10px] leading-relaxed ${error ? 'text-red-500' : 'text-emerald-500'}`}>
                            {error || message}
                        </span>
                    ) : null}
                    <div className="flex items-center gap-2">
                        {active?.source === 'imported' ? (
                            <button
                                type="button"
                                className={`sketch-button sketch-button-muted sketch-button-xs${btnDark}`}
                                onClick={() => {
                                    void deleteDesktopPetSheet(active.id);
                                    removeImportedPet(active.id);
                                }}
                                title={tUi("移除当前导入的桌宠")}
                            >
                                <Trash2 size={10} />
                                {tUi("移除")}</button>
                        ) : null}
                        <button
                            type="button"
                            className={`sketch-button sketch-button-primary sketch-button-xs${btnDark}`}
                            disabled={busy}
                            onClick={() => void importPet()}
                        >
                            {busy ? <Loader2 size={10} className="animate-spin" /> : <FolderOpen size={10} />}
                            {tUi("导入 Codex 包")}</button>
                    </div>
                </div>
            </div>
        </div>
    );
}
