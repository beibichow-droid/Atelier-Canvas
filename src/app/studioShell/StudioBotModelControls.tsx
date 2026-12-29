import { useEffect, useState } from 'react';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { apiConfigManager } from '../../config/api.manager';
import { antigravityVariant } from '../../config/antigravityModels';
import { codexEffortOptions, isCodexChatModel, useCodexChatCatalog } from '../../utils/codexChat';
import { DEFAULT_REASONING_EFFORT, getReasoningEffortOptionsForModel, supportsReasoningEffortForModel } from '../../utils/reasoningEffort';
import { configureStudioBot, type BotProfile } from './studioBots';
import { getStudioHomeChat, listStudioHomeChatModels } from './studioHomeChat';
import { useStudioContentTheme } from './studioContentTheme';

export function StudioBotModelControls({ bot, disabled, compact = false, onChange }: { bot: BotProfile; disabled: boolean; compact?: boolean; onChange?: (patch: Partial<BotProfile>) => void }) {
    const change = (patch: Partial<BotProfile>) => onChange ? onChange(patch) : configureStudioBot(bot.id, patch);
    const { isDark } = useStudioContentTheme();
    const modelId = bot.modelId || getStudioHomeChat().modelId;
    const account = antigravityVariant(modelId);
    const [menu, setMenu] = useState<ChatModelDropdownActive>(null), [models, setModels] = useState(() => listStudioHomeChatModels(modelId));
    const model = models.find(item => item.id === modelId);
    const codex = isCodexChatModel(modelId), catalog = useCodexChatCatalog(codex);
    const codexModel = catalog.catalog?.models.find(item => `codex-chat:${item.model}` === modelId), options = codexEffortOptions(codexModel);
    const effort = bot.effort || getStudioHomeChat().effort || DEFAULT_REASONING_EFFORT;
    const thinking = !account && (codex || supportsReasoningEffortForModel(modelId, model?.modelName));
    const levels = codex ? options : getReasoningEffortOptionsForModel(modelId, model?.modelName);
    const effortLabel = bot.effort ? levels.find(option => option.value === effort)?.label || effort : '默认';
    const scope = `bot-${compact ? 'composer' : 'details'}-${bot.id}`, placement = compact ? 'above' : 'auto';
    useEffect(() => {
        const sync = () => setModels(listStudioHomeChatModels(modelId));
        sync();
        const unsubscribe = apiConfigManager.subscribe(sync);
        return () => { unsubscribe(); };
    }, [modelId]);
    useEffect(() => {
        if (codex && options.length && !options.some(item => item.value === effort)) change({ effort: codexModel?.defaultReasoningEffort || options[0].value });
    }, [bot.id, codex, codexModel, effort]);
    useEffect(() => { if (disabled) setMenu(null); }, [disabled]);
    const keyGroupFooter = !account && !codex && model ? (
        <div className="studio-bot-model-menu-key"><span>模型渠道</span><PlatformGroupPicker nodeId={scope} platformGroup={bot.platformGroup ?? getStudioHomeChat().platformGroup} modelId={modelId} modelConfigId={modelId} modelName={model.modelName} isDark={isDark} onGroupChange={platformGroup => change({ platformGroup })} disabled={disabled} compact buttonVariant="bare" persistModelSettings={false} className="studio-bot-key-picker" menuClassName="studio-content-menu" /></div>
    ) : undefined;
    return <div className={`studio-bot-model-controls${compact ? ' is-compact' : ''}`}>
        <ChatModelDropdown scopeId={scope} value={modelId} models={models} isDark={isDark} activeDropdown={menu} setActiveDropdown={setMenu} onSelect={modelId => { change({ modelId }); setMenu(null); }} disabled={disabled} variant="canvas" showChannelBar buttonVariant={compact ? 'bare' : 'transparent'} menuPlacement={placement} menuMaxHeight={compact ? 320 : 540} className="studio-bot-model-label" menuClassName={`studio-content-menu${compact ? '' : ' studio-bot-model-menu'}`} buttonDetail={compact || account ? undefined : `画布模型 · ${effortLabel}`} formatEffortChip={compact ? (option, value) => (!option || value === 'none' ? null : `思考·${option.label}`) : undefined} menuFooter={compact ? (keyGroupFooter ? <div className="studio-bot-model-menu-options">{keyGroupFooter}</div> : undefined) : (account ? undefined : <div className="studio-bot-model-menu-options">
            {thinking && <><small>思考程度</small><button type="button" role="menuitemradio" aria-checked={!bot.effort} onClick={() => change({ effort: undefined })}>默认{!bot.effort && <span>✓</span>}</button>{levels.map(option => <button type="button" role="menuitemradio" aria-checked={bot.effort === option.value} key={option.value} onClick={() => change({ effort: option.value })}>{option.label}{bot.effort === option.value && <span>✓</span>}</button>)}{codex && !levels.length && <button type="button" onClick={catalog.refresh}>{catalog.loading ? '正在读取思考档位…' : '重新读取思考档位'}</button>}</>}
            {keyGroupFooter}
        </div>)} effort={compact && thinking ? {
            value: effort,
            options: levels,
            onSelect: effort => { if (!disabled) change({ effort }); },
            unavailableMessage: codex ? catalog.loading ? '正在读取 Codex 思考档位…' : catalog.error || '当前模型未提供思考档位' : undefined,
            onRetry: codex ? catalog.refresh : undefined,
        } : undefined} />
    </div>;
}
