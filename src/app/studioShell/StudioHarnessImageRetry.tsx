import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiConfigManager } from '../../config/api.manager';
import { FloatingPortalMenu } from '../../components/UI/FloatingPortalMenu';
import { ChatGenerationPrefsContent } from '../../components/panels/ChatGenerationPrefsContent';
import { conversationImageModels, getChatAgentQualityControls, resolveChatAgentImagePolicyControls, type ChatAgentGenPrefs } from '../../utils/chatAgentGenPrefs';
import { useStudioContentTheme } from './studioContentTheme';
import { studioGenerationDraft, studioGenerationOptions } from './studioGeneration';
import type { HarnessImageRecord } from './studioHarnessImages';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioHarnessImageRetry({ record, onRetry }: {
    record: HarnessImageRecord;
    onRetry: (historyId: string, prefs: ChatAgentGenPrefs) => Promise<void>;
}) {
    useUiLanguage();
    const { isDark } = useStudioContentTheme();
    const anchor = useRef<HTMLButtonElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const [prefs, setPrefs] = useState<ChatAgentGenPrefs | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const models = conversationImageModels(apiConfigManager.getConfigsByType('Image'));
    const unknown = record.item.status === 'generating';
    useEffect(() => {
        if (!prefs) return;
        const close = (event: PointerEvent) => {
            const target = event.target as Element | null;
            if (anchor.current?.contains(target) || panel.current?.contains(target) || target?.closest('[data-platform-group-picker-menu], .model-source-popover')) return;
            if (!busy) { setPrefs(null); setError(''); }
        };
        const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) { setPrefs(null); setError(''); anchor.current?.focus(); } };
        document.addEventListener('pointerdown', close, true); document.addEventListener('keydown', escape);
        return () => { document.removeEventListener('pointerdown', close, true); document.removeEventListener('keydown', escape); };
    }, [Boolean(prefs), busy]);
    return <>
        <button type="button" ref={anchor} aria-haspopup="dialog" aria-expanded={!!prefs} onClick={() => {
            const model = models.find(model => model.id === record.item.harnessImage?.modelId) || models[0];
            if (!model) { setError('请先添加可用的图片模型'); return; }
            const options = studioGenerationOptions(model), defaults = studioGenerationDraft(model);
            const quality = getChatAgentQualityControls(model.id);
            const policy = resolveChatAgentImagePolicyControls(model.id);
            setPrefs({ auto: false, mediaType: 'image', modelId: model.id,
                ratio: options.ratios.includes(record.item.harnessImage?.ratio || '') ? record.item.harnessImage!.ratio : defaults.ratio,
                resolution: options.resolutions.includes(record.item.harnessImage?.resolution || '') ? record.item.harnessImage!.resolution : defaults.resolution,
                quality: quality.options?.some(option => option.value === record.item.harnessImage?.quality) ? record.item.harnessImage!.quality : quality.selected,
                background: policy.background?.options.some(option => option.value === record.item.harnessImage?.background) ? record.item.harnessImage!.background : policy.background?.selected,
                moderation: policy.moderation?.options.some(option => option.value === record.item.harnessImage?.moderation) ? record.item.harnessImage!.moderation : policy.moderation?.selected,
                geminiImageFormat: record.item.harnessImage?.geminiImageFormat, reasoningEffort: record.item.harnessImage?.reasoningEffort,
                platformGroup: record.item.harnessImage?.platformGroup });
            setError('');
        }}><RefreshCw size={12} />{unknown ? tUi("重新提交…") : tUi("选择模型重试")}</button>
        {!prefs && error && <p role="alert">{error}</p>}
        <FloatingPortalMenu open={!!prefs} anchorRef={anchor} isDark={isDark} placement="auto" gap={8} unstyled zIndex={10250}
            dataPortalAttr="data-harness-image-retry" className={`harness-picker harness-image-picker ${isDark ? 'is-dark' : ''}`}>
            {prefs && <div ref={panel}>
                <fieldset className="harness-image-retry-settings" aria-busy={busy} disabled={busy}>
                    <ChatGenerationPrefsContent prefs={prefs} onChange={next => { setPrefs(next); setError(''); }} imageConfigs={models} isDark={isDark} allowAutoSelection={false} showRunMode={false} onClose={() => { setPrefs(null); setError(''); }} />
                </fieldset>
                <div className="harness-image-retry-footer">
                    <p>{unknown ? tUi("原任务状态尚未确认，可能仍在生成。重新提交会创建新任务，可能产生额外费用。") : tUi("沿用原提示词和参考图，创建一条新的生成记录。")}</p>
                    {error && <p role="alert">{error}</p>}
                    <button type="button" disabled={busy || !models.some(model => model.id === prefs.modelId)} onClick={async () => {
                        if (busy) return;
                        setBusy(true); setError('');
                        try { await onRetry(record.item.id, prefs); setPrefs(null); }
                        catch (failure) { setError(failure instanceof Error ? failure.message : '重新提交失败'); }
                        finally { setBusy(false); }
                    }}>{busy ? tUi("正在提交…") : unknown ? tUi("作为新任务提交") : tUi("重新生成")}</button>
                </div>
            </div>}
        </FloatingPortalMenu>
    </>;
}
