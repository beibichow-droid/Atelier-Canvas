import { useState } from 'react';
import { ChatModelDropdown, type ChatModelDropdownActive } from '../../components/UI/ChatModelDropdown';
import { PlatformGroupPicker } from '../../components/UI/PlatformGroupPicker';
import { ReasoningEffortDropdown } from '../../components/UI/ReasoningEffortDropdown';
import { apiConfigManager } from '../../config/api.manager';
import { isCodexChatModel } from '../../utils/codexChat';
import { shouldShowGatewayKeyPicker } from '../../utils/platformGroupTokens';
import { useOpenRouterSendPlatform } from '../../hooks/usePlatformGroupTokens';
import { supportsReasoningEffortForModel, type ReasoningEffort } from '../../utils/reasoningEffort';

export function ScriptChatModelBar({ scopeId, modelId, models, isDark, disabled, onModel, effort, onEffort, platformGroup, onPlatformGroup, buttonTitle, menuPlacement = 'above' }: {
    scopeId: string;
    modelId: string;
    models: Array<{ id: string; modelName?: string; url?: string }>;
    isDark: boolean;
    disabled?: boolean;
    onModel: (id: string) => void;
    effort: ReasoningEffort;
    onEffort: (effort: ReasoningEffort) => void;
    platformGroup: string;
    onPlatformGroup: (group: string) => void;
    buttonTitle: string;
    menuPlacement?: 'above' | 'below' | 'auto';
}) {
    const [dropdown, setDropdown] = useState<ChatModelDropdownActive>(null);
    const config = apiConfigManager.getConfigById(modelId) || models.find(item => item.id === modelId);
    useOpenRouterSendPlatform();
    const showReasoning = supportsReasoningEffortForModel(modelId, config?.modelName);
    const showKey = Boolean(config && !isCodexChatModel(modelId) && shouldShowGatewayKeyPicker(config, apiConfigManager.getGlobalBaseUrl()));
    return <span className="sw-chat-picks">
        <ChatModelDropdown scopeId={scopeId} dropdownType="model" value={modelId} models={models} isDark={isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} onSelect={onModel} showChannelBar menuMaxHeight={360} disabled={disabled} buttonTitle={buttonTitle} className="sw-model-picker" menuPlacement={menuPlacement} buttonVariant="transparent" />
        {showReasoning ? <ReasoningEffortDropdown nodeId={scopeId} dropdownType="effort" value={effort} isDark={isDark} activeDropdown={dropdown} setActiveDropdown={setDropdown} onSelect={onEffort} menuPlacement={menuPlacement} buttonVariant="bare" buttonClassName="sw-effort" modelId={modelId} modelName={config?.modelName} /> : null}
        {showKey ? <PlatformGroupPicker nodeId={scopeId} platformGroup={platformGroup} modelName={config?.modelName} modelId={modelId} modelConfigId={modelId} isDark={isDark} onGroupChange={onPlatformGroup} compact buttonVariant="bare" persistModelSettings menuPlacement={menuPlacement} className="sw-key-picker" disabled={disabled} /> : null}
    </span>;
}
