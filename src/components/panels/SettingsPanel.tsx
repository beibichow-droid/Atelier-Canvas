import { ApiConnectionTestControl } from './settings/ApiConnectionTestControl';
import { PlatformGroupTokenList } from './settings/PlatformGroupTokenList';
import { ANTIGRAVITY_MODELS } from '../../config/antigravityModels';
import { AntigravityModelList } from '../UI/AntigravityModelList';
import { MetasoBalanceButton } from '../UI/MetasoBalanceButton';
import { CustomModelDialog } from './settings/CustomModelDialog';
import { canCopyModelTemplate, copyModelTemplate } from '../../config/customModelTemplates';
import { createCustomMediaProtocol } from '../../config/customMediaProtocol';
import { DEFAULT_API_CONFIGS, METASO_HAPPYWAN_MODEL } from '../../config/api.constants';
import { API_ENDPOINT_WILL_CHANGE_EVENT, isOtherEndpointKey, sharedEndpointId } from '../../config/endpointConnections';
import { PLATFORM_AUTH_CHANGED_EVENT, platformRequestGuard, readPlatformEndpointState, savePlatformAuth } from '../../utils/platformEndpointState';
import { GenModelChannelBar } from '../nodes/genImageVideo/GenModelChannelBar';
import '../settings/modelSettings.css';
import { SettingsFieldDropdown } from '../settings/SettingsFieldDropdown';
import { isReplicateModel } from '../../utils/replicate';
import { isRunningHubModel } from '../../utils/runningHubApi';
import type { ApiTestProgressSource } from '../../hooks/apiTestProgress';
import React, { memo, startTransition, useState, useCallback, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { X, Plus, Loader2, Check, Eye, EyeOff, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager, API_ENDPOINTS } from '../../config';
import { getModelProviderDisplayLabel } from '../../config/api.constants';
import { resolveGenModelChannel, resolveChatModelChannel, resolveAudioModelChannel, filterModelsBySelectedChatChannel, GEN_MODEL_CHANNEL_TABS, TEXT_NODE_CHAT_CHANNEL_TABS, AUDIO_MODEL_CHANNEL_TABS } from '../../utils/genModelChannel';

const resolveSettingsChannel = (config: Parameters<typeof resolveGenModelChannel>[0], tab: string): string =>
    tab === 'Chat' ? resolveChatModelChannel(config)
        : tab === 'Music' || tab === 'Speech' ? resolveAudioModelChannel(config)
            : resolveGenModelChannel(config);
const settingsChannelTabs = (tab: string): { id: string; label: string }[] =>
    tab === 'Chat' ? TEXT_NODE_CHAT_CHANNEL_TABS : tab === 'Music' || tab === 'Speech' ? AUDIO_MODEL_CHANNEL_TABS : GEN_MODEL_CHANNEL_TABS;
import { scheduleApiSettingsDiskSync } from '../../utils/apiSettingsDiskCache';
import { deleteSavedApiKey } from '../../utils/deleteSavedApiKey';
import { resetCurrentPlatformCache } from '../../utils/resetCurrentPlatformCache';
import { JIMENG_SUPER_RES_OFFICIAL_URL } from '../../utils/jimengSuperResUrl';
import { isVolcArkOfficialBuiltinModel, SEEDANCE_ARK_OFFICIAL_URL } from '../../utils/seedanceArkUrl';
import { DEEPSEEK_OFFICIAL_BASE_URL, isDeepSeekOfficialChatModel } from '../../utils/deepseekOfficial';
import { MIMO_OFFICIAL_BASE_URL, isMimoOfficialChatModel } from '../../utils/mimoOfficial';
import { isOpenRouterModel } from '../../config/openRouterModels';
import { isOpenAiOfficialModel } from '../../config/openAiOfficialModels';
import { GOOGLE_OFFICIAL_BASE_URL, isGoogleOfficialModel } from '../../config/googleOfficialModels';
import { isRunwareModel } from '../../utils/runwareSoon';
import { isElectronNativeShell, isTauriEnvironment } from '../../utils/tauriProxy';
import {
    loadSavedApiKeys,
    maskApiKey,
    notifySavedApiKeysChanged,
    resolveModelConfigApiKey,
    isModelConfigUsingGlobalKey,
    isModelConfigSavedApiKeySelected,
    SAVED_API_KEYS_CHANGED_EVENT,
    SAVED_API_KEYS_STORAGE_KEY,
    type SavedApiKeyItem,
} from '../../utils/savedApiKeys';
import { DEFAULT_GLOBAL_BASE_URL_OPTIONS, GLOBAL_BASE_URL_OPTIONS_CHANGED_EVENT, GLOBAL_BASE_URL_OPTIONS_STORAGE_KEY, isModelConfigUsingGlobalBaseUrl, listGlobalBaseUrlOptions, maskBaseUrl } from '../../utils/modelBaseUrl';
import {
    loadPlatformGroupTokens,
    listExpectedCanvasPlatformGroups,
    syncPlatformGroupTokens,
    getCanvasThirdPartyModelNames,
    isValidStoredTokenKey,
    isThirdPartyGatewayApiConfig,
    PLATFORM_GROUP_TOKENS_CHANGED_EVENT,
    type PlatformGroupTokenItem,
    type SyncPlatformGroupTokensResult,
} from '../../utils/platformGroupTokens';
import { useHideNavBalance } from '../../utils/platformBalanceVisibility';
import { sanitizePlatformUserFacingMessage } from '../../utils/platformUserMessage';
import {
    loadMediaHostingOssConfig,
    saveMediaHostingOssConfig,
    MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT,
    getMediaHostingProvider,
    isMediaHostingConfigured,
    testMediaHostingUpload,
    getMediaHostingProviderDisplayName,
    normalizeQiniuDomain,
    getQiniuDomainConfigWarning,
    switchMediaHostingProviderConfig,
    isMediaHostingDomainHidden,
    setMediaHostingDomainHidden,
    isMediaHostingBucketHidden,
    setMediaHostingBucketHidden,
    type MediaHostingOssConfig,
    type MediaHostingProvider,
} from '../../utils/mediaHostingOss';
import { consumeSettingsTabHint, isSettingsPanelTabHint, markSettingsPanelAlive, SETTINGS_TAB_HINT_EVENT, type SettingsPanelTabHint } from '../../utils/settingsStorageModalStore';
import { SettingsWorkspaceShell } from '../settings/SettingsWorkspaceShell';
import { PrivacySettings } from '../settings/PrivacySettings';
import { NetworkSettings } from '../settings/NetworkSettings';
import { LanguageSettings } from '../settings/LanguageSettings';
import { CanvasFeatureSettingsSlot } from '../settings/CanvasFeatureSettingsSlot';
import { useCanvasFeaturePage, useCanvasToolContentHost } from '../canvasFeatures/canvasFeatureTools';
import { createPortal } from 'react-dom';
import { SETTINGS_PAGE_TITLES } from '../settings/settingsNav';
import { SettingsModelFilterBar } from '../settings/SettingsModelFilterBar';
import { JimengCliToolCard } from './JimengCliToolCard';
import { CodexLocalBridgeToolCard } from './CodexLocalBridgeToolCard';
import { OpenAiBillingToolCard } from './OpenAiBillingToolCard';
import { GoogleBillingToolCard } from './GoogleBillingToolCard';
import { WebviewCacheCleanupToolCard } from './WebviewCacheCleanupToolCard';
import { SettingsPreferenceRow } from '../settings/SettingsPreferenceRow';
import { SettingsToggle } from '../settings/SettingsToggle';
import { isSettingsModelTab, resolveSettingsModelVendor } from '../settings/settingsModelVendor';
import { normalizeProviderBaseUrl } from '../../features/apiAccess/providerConfig';

function SettingsVendorMark({ url, isDark, size }: { url: string; isDark: boolean; size: number }) {
    useUiLanguage();
    return (
        <span
            className={`model-brand-logo${isDark ? ' model-brand-logo--dark' : ' model-brand-logo--light'}`}
            style={{
                width: size,
                height: size,
                ['--model-brand-logo' as string]: `url(${JSON.stringify(url)})`,
            }}
            aria-hidden
        />
    );
}
import type { HistoryItem } from '../../types';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const LazyApiAccessPane = React.lazy(() => import('../../features/apiAccess/ApiAccessPane').then((m) => ({ default: m.ApiAccessPane })));
const LazyDirectorySettingsPane = React.lazy(() => import('../settings/StorageSettingsPane'));

const LazyDesktopPetToolCard = React.lazy(() =>
    import('../../features/desktopPet/DesktopPetToolCardLazy').then((m) => ({
        default: m.DesktopPetToolCardLazy,
    })),
);

const EMPTY_MODEL_CONFIGS: ApiConfig[] = [];
const MODEL_CARD_FIRST_PAINT = 6;

/**
 * 【性能】受控文本输入防抖 hook：
 * 输入时仅更新本地草稿（只有设置面板自身重渲染），停顿后一次性提交到外部 store，
 * 避免每个按键都触发 apiConfigManager → App 级状态更新与整树重渲染。
 * 返回 [草稿值, 更新+防抖提交, 立即提交 flush, 丢弃草稿 cancel]
 */
function useDebouncedProp<T>(
    propValue: T,
    onCommit: (value: T) => void,
    delayMs = 300,
): [T, (value: T) => void, () => void, (value?: T) => void] {
    const [draft, setDraft] = useState<T>(propValue);
    const draftRef = useRef<T>(propValue);
    const dirtyRef = useRef(false);
    const timerRef = useRef<number | null>(null);
    const onCommitRef = useRef(onCommit);
    onCommitRef.current = onCommit;

    // 外部值变化且非输入中 → 同步草稿（下拉选择 / 平台同步等）
    useEffect(() => {
        if (!dirtyRef.current) {
            draftRef.current = propValue;
            setDraft(propValue);
        }
    }, [propValue]);

    useEffect(
        () => () => {
            // 关闭面板时立即提交未落地的草稿，避免丢最后几个字符
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
                timerRef.current = null;
            }
            if (dirtyRef.current) {
                dirtyRef.current = false;
                onCommitRef.current(draftRef.current);
            }
        },
        [],
    );

    const update = useCallback(
        (value: T) => {
            draftRef.current = value;
            setDraft(value);
            dirtyRef.current = true;
            if (timerRef.current !== null) window.clearTimeout(timerRef.current);
            timerRef.current = window.setTimeout(() => {
                timerRef.current = null;
                dirtyRef.current = false;
                onCommitRef.current(draftRef.current);
            }, delayMs);
        },
        [delayMs],
    );

    const flush = useCallback(() => {
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        if (!dirtyRef.current) return;
        dirtyRef.current = false;
        onCommitRef.current(draftRef.current);
    }, []);

    const cancel = useCallback((value?: T) => {
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
        dirtyRef.current = false;
        if (value !== undefined) {
            draftRef.current = value;
            setDraft(value);
        }
    }, []);

    return [draft, update, flush, cancel];
}

interface Endpoint {
    id: string;
    name: string;
    baseUrl: string;
}

const CUSTOM_KEY_TAG_PRESETS_STORAGE_KEY = 'qiaodoumayi_custom_key_tag_presets';
const MODEL_FIELD_HISTORY_STORAGE_KEY = 'qiaodoumayi_model_field_history_v1';

const QINIU_REGION_OPTIONS = [
    { value: 'z0', label: '华东（z0）' },
    { value: 'z1', label: '华北（z1）' },
    { value: 'z2', label: '华南-广东（z2）' },
    { value: 'na0', label: '北美（na0）' },
    { value: 'as0', label: '东南亚（as0）' },
    { value: 'cn-east-2', label: '华东-浙江2（cn-east-2）' },
] as const;

type ModelFieldHistory = {
    baseUrls: Record<string, string[]>;
    modelIds: Record<string, string[]>;
    /** 从该模型 BASE URL 下拉里隐藏（仍可作为当前值使用） */
    hiddenBaseUrls?: Record<string, string[]>;
};

const normalizeBaseUrlOption = (url: string) => (url || '').trim().replace(/\/+$/, '');

const isLockedDefaultGlobalBaseUrl = (url: string) =>
    DEFAULT_GLOBAL_BASE_URL_OPTIONS.some(
        (d) => normalizeBaseUrlOption(d) === normalizeBaseUrlOption(url),
    );

/** Saved API key tag color rotation */
const CUSTOM_TAG_COLOR_ROTATION: Pick<KeyTagPreset, 'color' | 'textColor'>[] = [
    { color: '#e0e7ff', textColor: '#312e81' },
    { color: '#fce7f3', textColor: '#9d174d' },
    { color: '#dcfce7', textColor: '#365314' },
    { color: '#ffedd5', textColor: '#9a3412' },
    { color: '#e0f2fe', textColor: '#0c4a6e' },
    { color: '#ede9fe', textColor: '#5b21b6' },
    { color: '#fef9c3', textColor: '#854d0e' },
    { color: '#fee2e2', textColor: '#991b1b' },
];

type KeyTagPreset = { id: string; label: string; color: string; textColor: string };
const KEY_TAG_PRESETS: KeyTagPreset[] = [
    { id: 'default', label: 'default', color: '#e5e7eb', textColor: '#374151' },
    { id: 'claude-official', label: '\u0063\u006c\u0061\u0075\u0064\u0065\u4f18\u8d28', color: '#dbeafe', textColor: '#334155' },
    { id: 'ssvip', label: 'ssvip', color: '#dcfce7', textColor: '#365314' },
    { id: 'openai-hq', label: '\u006f\u0070\u0065\u006e\u0061\u0069\u4f18\u8d28-\u9ad8\u901f', color: '#ffedd5', textColor: '#9a3412' },
    { id: 'origin', label: 'origin', color: '#fce7f3', textColor: '#9d174d' },
    { id: 'claude-standard', label: '\u0063\u006c\u0061\u0075\u0064\u0065\u6807\u51c6', color: '#fef9c3', textColor: '#854d0e' },
    { id: 'az-hq', label: '\u0041\u005a-\u4f18\u8d28', color: '#f3e8ff', textColor: '#6b21a8' },
    { id: 'svip', label: 'svip', color: '#fee2e2', textColor: '#991b1b' },
    { id: 'vvip', label: 'vvip', color: '#fee2e2', textColor: '#7f1d1d' },
    { id: 'vip', label: 'vip', color: '#cffafe', textColor: '#155e75' },
    { id: 'domestic-special', label: '\u56fd\u5185\u4e13\u7ebf', color: '#e0f2fe', textColor: '#1e3a8a' },
    { id: 'gemini-hq', label: '\u0067\u0065\u006d\u0069\u006e\u0069\u4f18\u8d28', color: '#fef9c3', textColor: '#854d0e' },
    { id: 'cc', label: 'cc', color: '#ede9fe', textColor: '#5b21b6' },
    { id: 'fal', label: 'fal', color: '#dbeafe', textColor: '#1e40af' },
    { id: 'cc-hq', label: '\u0063\u0063\u4f18\u8d28', color: '#ffedd5', textColor: '#9a3412' },
    { id: 'domestic-special-2', label: '\u56fd\u5185\u4e13\u7ebf2', color: '#e0e7ff', textColor: '#312e81' },
    { id: 'image-standard', label: '\u0069\u006d\u0061\u0067\u0065\u6807\u51c6', color: '#e0f2fe', textColor: '#0c4a6e' },
    { id: 'sora-vip', label: 'sora-vip', color: '#e0e7ff', textColor: '#3730a3' },
];

interface SettingsPanelProps {
    agentModel: string;
    agentGroup: string;
    isOpen: boolean;
    onClose: () => void;
    isDark: boolean;
    apiConfigs: ApiConfig[];
    globalApiKey: string;
    globalBaseUrl?: string; // ????? BASE URL
    activeEndpoint: Endpoint;
    apiTestProgress: ApiTestProgressSource;
    apiStatus: Record<string, 'idle' | 'success' | 'error'>;
    showBaseUrl?: boolean; // ????BASE URL???
    /** 画布模型下拉隐藏；设置列表默认同步隐藏，可勾选「显示不常用模型」恢复 */
    isModelHiddenInList?: (modelId: string) => boolean;
    onSetModelHiddenInList?: (modelId: string, hidden: boolean) => void;
    /** 一次去掉全部「不常用」标记 */
    onClearUncommonModels?: () => void;
    /** 是否显示已勾选「不常用」的模型（设置列表 + 绘画/视频节点下拉） */
    showHiddenModelsInGenNodes?: boolean;
    onSetShowHiddenModelsInGenNodes?: (show: boolean) => void;
    /** 功能控制面板过滤（如 Gemini 官方等） */
    filterModels?: <T extends { id: string }>(items: T[]) => T[];
    onSetGlobalApiKey: (key: string) => void;
    onSetGlobalBaseUrl?: (url: string) => void; // 顶部输入：仅改全局值
    onApplyGlobalBaseUrlFromPicker?: (url: string) => void; // 顶部点选 / 确认应用：批量同步下方
    /** ????????????????????????? */
    jimengSuperResUrl?: string;
    jimengSuperResApiKey?: string;
    onSetJimengSuperResUrl?: (url: string) => void;
    onSetJimengSuperResApiKey?: (key: string) => void;
    /** ??????????????? { success, message } */
    onTestJimengSuperResConnection?: (url: string, apiKey: string) => Promise<{ success: boolean; message?: string }>;
    onUpdateConfig: (id: string, updates: Partial<ApiConfig>) => void;
    onUpdateConfigs: (configs: ApiConfig[]) => void;
    onTestApiConnection: (id: string) => Promise<void>;
    onSwitchEndpoint: (id: string) => void;
    getEndpoints: () => Endpoint[];
    history?: HistoryItem[];
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
    agentModel,
    agentGroup,
    isOpen,
    onClose,
    isDark,
    apiConfigs,
    globalApiKey,
    globalBaseUrl, // ??
    activeEndpoint,
    apiTestProgress,
    apiStatus,
    showBaseUrl = true, // ????
    isModelHiddenInList,
    onSetModelHiddenInList,
    onClearUncommonModels,
    showHiddenModelsInGenNodes = false,
    onSetShowHiddenModelsInGenNodes,
    filterModels,
    onSetGlobalApiKey,
    onSetGlobalBaseUrl, // ??
    onApplyGlobalBaseUrlFromPicker,
    jimengSuperResUrl = '',
    jimengSuperResApiKey = '',
    onSetJimengSuperResUrl,
    onSetJimengSuperResApiKey,
    onTestJimengSuperResConnection,
    onUpdateConfig,
    onUpdateConfigs,
    onTestApiConnection,
    onSwitchEndpoint,
    getEndpoints,
    history = [],
}) => {
    useUiLanguage();
    const keyTagPresetDropdownRef = useRef<HTMLDivElement | null>(null);
    const qiniuRegionDropdownRef = useRef<HTMLDivElement | null>(null);
    const filteredConfigs = useMemo(() => {
        const source = Array.isArray(apiConfigs) ? apiConfigs : [];
        const raw = filterModels ? filterModels(source) : source;
        return Array.isArray(raw) ? raw : [];
    }, [apiConfigs, filterModels]);
    
    // ?????????????????????????
    const [activeTab, setActiveTab] = useState<SettingsPanelTabHint>('Chat');
    const featurePage = useCanvasFeaturePage();
    const toolHost = useCanvasToolContentHost();
    useEffect(() => {
        const applyHint = (tab?: ReturnType<typeof consumeSettingsTabHint>) => {
            const next = tab ?? consumeSettingsTabHint();
            if (tab) consumeSettingsTabHint();
            if (isSettingsPanelTabHint(next)) {
                setActiveTab(next);
                setModelSearchQuery('');
                setSelectedVendorId(null);
            }
        };
        if (isOpen) applyHint();
        const onHint = (event: Event) => {
            const tab = (event as CustomEvent).detail;
            if (isSettingsPanelTabHint(tab)) applyHint(tab);
        };
        window.addEventListener(SETTINGS_TAB_HINT_EVENT, onHint);
        return () => window.removeEventListener(SETTINGS_TAB_HINT_EVENT, onHint);
    }, [isOpen]);
    
    const groupedConfigs = useMemo(() => ({
        Chat: filteredConfigs.filter(c => c.type === 'Chat'),
        Image: filteredConfigs.filter(c => c.type === 'Image'),
        Video: filteredConfigs.filter(c => c.type === 'Video'),
        '3D': filteredConfigs.filter(c => c.type === '3D'),
        Music: filteredConfigs.filter(c => c.type === 'Music'),
        Speech: filteredConfigs.filter(c => c.type === 'Speech'),
    }), [filteredConfigs]);

    const currentConfigs = useMemo(
        () => activeTab === 'ApiAccess' || activeTab === 'Directories' || activeTab === 'Canvas' || activeTab === 'Privacy' || activeTab === 'Network' || activeTab === 'Language'
            ? EMPTY_MODEL_CONFIGS
            : (groupedConfigs[activeTab] ?? EMPTY_MODEL_CONFIGS).filter((config) => !config.isCustom),
        [activeTab, groupedConfigs],
    );

    // ?????????????????????????????????? Chat ?????
    const sortedCurrentConfigs = useMemo(() => {
        if (activeTab !== 'Chat') return currentConfigs;

        const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

        const getProviderRank = (c: ApiConfig): number => {
            const id = String(c.id || '').toLowerCase();
            const provider = String(c.provider || '').toLowerCase();
            const s = `${provider} ${id}`;


            if (s.includes('gemini')) return 10;
            if (s.includes('gpt') || s.includes('openai')) return 20;
            if (s.includes('deepseek')) return 30;
            if (s.includes('claude')) return 40;
            if (s.includes('kimi') || s.includes('moonshot')) return 50;
            if (s.includes('grok')) return 60;
            if (s.includes('minimax')) return 70;
            if (s.includes('glm')) return 80;
            if (s.includes('qwen')) return 85;
            if (s.includes('doubao') || s.includes('seed')) return 90;
            return 999;
        };

        const getWithinGroupKey = (c: ApiConfig): string => {
            // ??? modelName??????????????? id
            const modelName = String(c.modelName || '').trim();
            const id = String(c.id || '').trim();
            // ?????????? numeric collator ?????
            const normalized = (modelName || id).toLowerCase().replace(/[_\s]+/g, '-');
            return normalized;
        };

        return [...currentConfigs].sort((a, b) => {
            const ra = getProviderRank(a);
            const rb = getProviderRank(b);
            if (ra !== rb) return ra - rb;
            return collator.compare(getWithinGroupKey(a), getWithinGroupKey(b));
        });
    }, [activeTab, currentConfigs]);

    const filterSettingsListByHiddenState = useCallback(
        (configs: ApiConfig[] | undefined) => {
            let next = Array.isArray(configs) ? configs : [];
            if (!showHiddenModelsInGenNodes && isModelHiddenInList) {
                next = next.filter((config) => !isModelHiddenInList(config.id));
            }
            return next;
        },
        [showHiddenModelsInGenNodes, isModelHiddenInList],
    );

    const visibleCurrentConfigs = useMemo(
        () => filterSettingsListByHiddenState(sortedCurrentConfigs),
        [sortedCurrentConfigs, filterSettingsListByHiddenState],
    );

    const uncommonModelCount = useMemo(() => {
        if (!isModelHiddenInList) return 0;
        let count = 0;
        for (const config of filteredConfigs) {
            if (isModelHiddenInList(config.id)) count += 1;
        }
        return count;
    }, [filteredConfigs, isModelHiddenInList]);

    const [modelSearchQuery, setModelSearchQuery] = useState('');
    const [selectedVendorId, setSelectedVendorId] = useState<string | null>(null);
    const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
    useEffect(() => { setSelectedChannelId(null); }, [activeTab]);
    const selectSettingsTab = useCallback((id: SettingsPanelTabHint) => {
        setActiveTab(id);
        setModelSearchQuery('');
        setSelectedVendorId(null);
    }, []);

    const [customModelDraft, setCustomModelDraft] = useState<{ config: ApiConfig; editing: boolean } | null>(null);
    const customTemplates = DEFAULT_API_CONFIGS.filter((c) => c.type === activeTab && canCopyModelTemplate(c));
    const copyCustomModel = (source: ApiConfig, generic = false) => {
        const config = copyModelTemplate(source, `custom-${crypto.randomUUID()}`);
        config.url = apiConfigManager.getEffectiveModelBaseUrl(source.id) || source.url;
        if (generic && source.type !== 'Chat') {
            config.templateId = undefined;
            config.customProtocol = { ...createCustomMediaProtocol(), ...(source.type === 'Video' ? { path: '/v1/videos', base64Paths: [] } : {}) };
            config.provider = source.type === 'Video' ? '自定义视频接口' : '自定义图片接口';
            config.modelName = ''; config.url = ''; config.resolutions = [];
            config.ratios = source.type === 'Video' ? ['16:9', '9:16'] : ['1:1', '16:9', '9:16'];
        }
        setCustomModelDraft({ config, editing: false });
    };
    const displayedCurrentConfigs = useMemo(() => {
        const q = modelSearchQuery.trim().toLowerCase();
        let searchableConfigs = filterSettingsListByHiddenState(sortedCurrentConfigs);
        if (selectedVendorId && isSettingsModelTab(activeTab)) {
            searchableConfigs = searchableConfigs.filter(
                (config) => selectedVendorId === 'official'
                    ? resolveGenModelChannel(config) === 'official'
                    : resolveSettingsModelVendor(config, activeTab, isDark).id === selectedVendorId,
            );
        }
        if (selectedChannelId === 'platform' && activeTab === 'Chat') {
            searchableConfigs = filterModelsBySelectedChatChannel(searchableConfigs, 'platform', sharedEndpointId(globalBaseUrl ?? apiConfigManager.getGlobalBaseUrl()) === 'soonstudio');
        } else if (selectedChannelId && selectedChannelId !== 'all' && isSettingsModelTab(activeTab)) {
            searchableConfigs = searchableConfigs.filter((config) => resolveSettingsChannel(config, activeTab) === selectedChannelId);
        }
        if (!q) return searchableConfigs;
        return searchableConfigs.filter((config) =>
            getModelProviderDisplayLabel(config.provider).toLowerCase().includes(q),
        );
    }, [sortedCurrentConfigs, modelSearchQuery, filterSettingsListByHiddenState, selectedVendorId, selectedChannelId, activeTab, isDark, globalBaseUrl]);
    const modelChannelOptions = useMemo(() => {
        if (!isSettingsModelTab(activeTab)) return [];
        const gatewayOptions = API_ENDPOINTS
            .filter((endpoint) => sharedEndpointId(endpoint.baseUrl))
            .map((endpoint) => ({ value: `platform:${endpoint.id}`, label: endpoint.id === 'comfly' ? 'Comfly' : endpoint.name }));
        return [
            { value: 'all', label: tUi('全部渠道') },
            ...settingsChannelTabs(activeTab)
                .filter((tab) => tab.id !== 'replicate' || activeTab === 'Video')
                .flatMap((tab) => tab.id === 'platform'
                    ? gatewayOptions
                    : [{ value: tab.id, label: tUi(tab.label) }]),
        ];
    }, [activeTab]);
    const currentGatewayId = sharedEndpointId(apiConfigManager.getGlobalBaseUrl());
    const modelChannelValue = selectedChannelId === 'platform' ? `platform:${currentGatewayId}` : (selectedChannelId ?? 'all');
    const handleModelChannelChange = useCallback((value: string) => {
        if (value.startsWith('platform:')) {
            apiConfigManager.switchEndpoint(value.slice('platform:'.length));
            setSelectedChannelId('platform');
        } else setSelectedChannelId(value === 'all' ? null : value);
    }, []);
    const modelVendors = useMemo(() => {
        if (!isSettingsModelTab(activeTab)) return [];
        const seen = new Map<string, ReturnType<typeof resolveSettingsModelVendor>>();
        for (const config of visibleCurrentConfigs) {
            const vendor = resolveSettingsModelVendor(config, activeTab, isDark);
            if (!seen.has(vendor.id)) seen.set(vendor.id, vendor);
        }
        return [...seen.values()];
    }, [visibleCurrentConfigs, activeTab, isDark]);
    const modelListToken = `${activeTab}|${selectedVendorId ?? ''}|${selectedChannelId ?? ''}|${modelSearchQuery}`;
    const modelListRef = useRef<HTMLDivElement>(null);
    const modelListEndRef = useRef<HTMLDivElement>(null);
    // 厂商按钮横向滚动：鼠标滚轮转为横滚，rAF 缓动做丝滑惯性，到底可无缝循环回绕，并阻止冒泡避免竖向滚动
    const [vendorChipsLoop, setVendorChipsLoop] = useState(false);
    const vendorLoopRef = useRef(false);
    const vendorChipsWheelCleanupRef = useRef<(() => void) | null>(null);
    const vendorChipsWheelRef = useCallback((node: HTMLDivElement | null) => {
        vendorChipsWheelCleanupRef.current?.();
        vendorChipsWheelCleanupRef.current = null;
        if (!node) return;
        let target = node.scrollLeft;
        let raf = 0;
        // 一份集合的回绕距离（集合宽度 + 容器列间距），实测以保证无缝衔接
        let wrapSpan = 0;
        const measure = () => {
            const set = node.querySelector<HTMLElement>('.settings-vendor-chips-set');
            const setWidth = set ? set.getBoundingClientRect().width : node.scrollWidth;
            const gap = parseFloat(getComputedStyle(node).columnGap || '0') || 0;
            wrapSpan = setWidth + gap;
            const loop = setWidth > node.clientWidth + 1;
            if (loop !== vendorLoopRef.current) {
                vendorLoopRef.current = loop;
                setVendorChipsLoop(loop);
            }
        };
        const tick = () => {
            let current = node.scrollLeft;
            const diff = target - current;
            if (Math.abs(diff) < 0.4) {
                node.scrollLeft = target;
                raf = 0;
                return;
            }
            // 每帧向目标靠近 24%，减速缓动
            current += diff * 0.24;
            if (vendorLoopRef.current && wrapSpan > 0) {
                // 渲染了两份内容，越过一份宽度就回绕，无缝衔接开头
                if (current >= wrapSpan) { current -= wrapSpan; target -= wrapSpan; }
                else if (current < 0) { current += wrapSpan; target += wrapSpan; }
            } else {
                const max = node.scrollWidth - node.clientWidth;
                if (current < 0) { current = 0; target = 0; }
                else if (current > max) { current = max; target = max; }
            }
            node.scrollLeft = current;
            raf = requestAnimationFrame(tick);
        };
        const onWheel = (e: WheelEvent) => {
            if (node.scrollWidth <= node.clientWidth) return;
            // 触控板横向手势已有 deltaX，交给浏览器默认横滚即可
            if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
            e.preventDefault();
            e.stopPropagation();
            // 归一化不同滚轮的上报单位（行/页），再放大一点让滚动更灵敏
            const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? node.clientWidth : 1;
            if (!raf) target = node.scrollLeft;
            target += e.deltaY * unit * 1.1;
            if (!raf) raf = requestAnimationFrame(tick);
        };
        node.addEventListener('wheel', onWheel, { passive: false });
        measure();
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
        ro?.observe(node);
        vendorChipsWheelCleanupRef.current = () => {
            node.removeEventListener('wheel', onWheel);
            ro?.disconnect();
            if (raf) cancelAnimationFrame(raf);
        };
    }, []);
    const [modelCardWindow, setModelCardWindow] = useState({ token: modelListToken, limit: MODEL_CARD_FIRST_PAINT });
    if (modelCardWindow.token !== modelListToken) {
        setModelCardWindow({ token: modelListToken, limit: MODEL_CARD_FIRST_PAINT });
    }
    const modelCardLimit = modelCardWindow.token === modelListToken ? modelCardWindow.limit : MODEL_CARD_FIRST_PAINT;
    useLayoutEffect(() => {
        const scroller = modelListRef.current?.closest('.settings-workspace-body');
        if (scroller) scroller.scrollTop = 0;
    }, [modelListToken]);
    useEffect(() => {
        if (!isOpen) {
            setModelCardWindow(current => current.limit === MODEL_CARD_FIRST_PAINT ? current : { ...current, limit: MODEL_CARD_FIRST_PAINT });
            return;
        }
        const end = modelListEndRef.current;
        if (!end || modelCardLimit >= displayedCurrentConfigs.length) return;
        // Only grow the list as it is read; idle frames must not mount every model.
        const observer = new IntersectionObserver(entries => {
            if (!entries.some(entry => entry.isIntersecting)) return;
            observer.disconnect();
            startTransition(() => {
                setModelCardWindow((current) => {
                    if (current.token !== modelListToken) return current;
                    const next = Math.min(displayedCurrentConfigs.length, current.limit + 12);
                    return next === current.limit ? current : { token: current.token, limit: next };
                });
            });
        }, { root: end.closest('.settings-workspace-body'), rootMargin: '0px 0px 600px 0px' });
        observer.observe(end);
        return () => observer.disconnect();
    }, [isOpen, modelListToken, modelCardLimit, displayedCurrentConfigs.length]);

    // ??????????????? Tool ??????
    const [mediaHostingOss, setMediaHostingOss] = useState<MediaHostingOssConfig>(() =>
        loadMediaHostingOssConfig()
    );
    const mediaHostingOssRef = useRef(mediaHostingOss);
    useEffect(() => {
        mediaHostingOssRef.current = mediaHostingOss;
    }, [mediaHostingOss]);
    const [showMediaHostingOssSecret, setShowMediaHostingOssSecret] = useState(false);
    const [showPosBucket, setShowPosBucket] = useState(false);
    const [showPosEndpoint, setShowPosEndpoint] = useState(false);
    const [showPosAccessKey, setShowPosAccessKey] = useState(false);
    const [showQiniuDomain, setShowQiniuDomain] = useState(() => !isMediaHostingDomainHidden());
    const [showMediaHostingBucket, setShowMediaHostingBucket] = useState(() => !isMediaHostingBucketHidden());
    const [showCloudinaryApiSecret, setShowCloudinaryApiSecret] = useState(false);
    const [mediaHostingTesting, setMediaHostingTesting] = useState(false);
    const [mediaHostingTestResult, setMediaHostingTestResult] = useState<'idle' | 'success' | 'error'>('idle');
    const [mediaHostingTestMessage, setMediaHostingTestMessage] = useState('');

    // 【性能】全局字段输入防抖：打字只改面板本地草稿，停顿后一次性提交，避免每键整树重渲染
    const [globalBaseUrlDraft, setGlobalBaseUrlDraft, flushGlobalBaseUrlDraft, cancelGlobalBaseUrlDraft] =
        useDebouncedProp(globalBaseUrl || '', onSetGlobalBaseUrl || (() => {}), 300);
    const [globalApiKeyDraft, setGlobalApiKeyDraft, flushGlobalApiKeyDraft, cancelGlobalApiKeyDraft] =
        useDebouncedProp(globalApiKey, onSetGlobalApiKey, 300);
    const [jimengSuperResUrlDraft, setJimengSuperResUrlDraft, flushJimengSuperResUrlDraft, cancelJimengSuperResUrlDraft] =
        useDebouncedProp(jimengSuperResUrl, onSetJimengSuperResUrl || (() => {}), 300);
    const [jimengSuperResApiKeyDraft, setJimengSuperResApiKeyDraft, flushJimengSuperResApiKeyDraft, cancelJimengSuperResApiKeyDraft] =
        useDebouncedProp(jimengSuperResApiKey, onSetJimengSuperResApiKey || (() => {}), 300);

    // 【性能】模型卡片字段（MODEL ID / API KEY / BASE URL）输入防抖：
    // 每个字段一个待提交草稿，暂停 300ms 后一次性 onUpdateConfig（App 级只更新一次）
    const [pendingFieldValues, setPendingFieldValues] = useState<Record<string, string>>({});
    const pendingFieldTimersRef = useRef<Map<string, { timer: number; commit: () => void }>>(new Map());
    const scheduleFieldCommit = useCallback((fieldKey: string, value: string, commit: () => void) => {
        const existing = pendingFieldTimersRef.current.get(fieldKey);
        if (existing) window.clearTimeout(existing.timer);
        pendingFieldTimersRef.current.set(fieldKey, {
            timer: window.setTimeout(() => {
                pendingFieldTimersRef.current.delete(fieldKey);
                setPendingFieldValues((s) => {
                    if (!(fieldKey in s)) return s;
                    const n = { ...s };
                    delete n[fieldKey];
                    return n;
                });
                commit();
            }, 300),
            commit,
        });
        setPendingFieldValues((s) => (s[fieldKey] === value ? s : { ...s, [fieldKey]: value }));
    }, []);
    const flushFieldCommit = useCallback((fieldKey: string, commit: () => void) => {
        const entry = pendingFieldTimersRef.current.get(fieldKey);
        if (!entry) return;
        window.clearTimeout(entry.timer);
        pendingFieldTimersRef.current.delete(fieldKey);
        setPendingFieldValues((s) => {
            if (!(fieldKey in s)) return s;
            const n = { ...s };
            delete n[fieldKey];
            return n;
        });
        commit();
    }, []);
    const cancelFieldCommit = useCallback((fieldKey: string) => {
        const entry = pendingFieldTimersRef.current.get(fieldKey);
        if (entry) window.clearTimeout(entry.timer);
        pendingFieldTimersRef.current.delete(fieldKey);
        setPendingFieldValues((s) => {
            if (!(fieldKey in s)) return s;
            const n = { ...s };
            delete n[fieldKey];
            return n;
        });
    }, []);
    useEffect(() => {
        const flushEndpointDrafts = () => {
            const pending = [...pendingFieldTimersRef.current.values()];
            pendingFieldTimersRef.current.clear();
            pending.forEach(entry => window.clearTimeout(entry.timer));
            setPendingFieldValues({});
            pending.forEach(entry => entry.commit());
            flushGlobalApiKeyDraft();
            flushGlobalBaseUrlDraft();
        };
        window.addEventListener(API_ENDPOINT_WILL_CHANGE_EVENT, flushEndpointDrafts);
        return () => window.removeEventListener(API_ENDPOINT_WILL_CHANGE_EVENT, flushEndpointDrafts);
    }, [flushGlobalApiKeyDraft, flushGlobalBaseUrlDraft]);
    useEffect(
        () => () => {
            // 关闭面板时把未到防抖时长的模型字段草稿立即提交，避免丢最后几个字符
            pendingFieldTimersRef.current.forEach((entry) => {
                window.clearTimeout(entry.timer);
                entry.commit();
            });
            pendingFieldTimersRef.current.clear();
        },
        [],
    );

    const updateMediaHostingOss = useCallback((patch: Partial<MediaHostingOssConfig>) => {
        const next = { ...mediaHostingOssRef.current, ...patch };
        mediaHostingOssRef.current = next;
        setMediaHostingOss(next);
        saveMediaHostingOssConfig(next);
        setMediaHostingTestResult('idle');
        setMediaHostingTestMessage('');
    }, []);

    const switchMediaHostingProvider = useCallback(
        (provider: MediaHostingProvider) => {
            const next = switchMediaHostingProviderConfig(mediaHostingOssRef.current, provider);
            mediaHostingOssRef.current = next;
            setMediaHostingOss(next);
            setMediaHostingTestResult('idle');
            setMediaHostingTestMessage('');
        },
        [],
    );

    const handleTestMediaHosting = useCallback(async () => {
        setMediaHostingTesting(true);
        setMediaHostingTestResult('idle');
        setMediaHostingTestMessage('');
        try {
            const result = await testMediaHostingUpload(mediaHostingOssRef.current);
            if (result.success) {
                setMediaHostingTestResult('success');
                setMediaHostingTestMessage(
                    result.url ? `${result.message}\n${result.url}` : result.message,
                );
            } else {
                setMediaHostingTestResult('error');
                setMediaHostingTestMessage(result.message);
            }
        } catch (e) {
            setMediaHostingTestResult('error');
            setMediaHostingTestMessage(e instanceof Error ? e.message : String(e));
        } finally {
            setMediaHostingTesting(false);
        }
    }, []);

    // 打开「工具」页时与磁盘合并一次；切换提供商后仅刷新表单，不再用旧磁盘覆盖 localStorage
    useEffect(() => {
        if (!isOpen || activeTab !== 'Canvas' || featurePage !== 'media') return;
        const reload = () => setMediaHostingOss(loadMediaHostingOssConfig());
        window.addEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, reload);
        void import('../../hooks/alibabaCloudOssCacheSync')
            .then((m) => (m as { syncMediaHostingOssWithCacheDirectory?: () => Promise<void> }).syncMediaHostingOssWithCacheDirectory?.())
            .then(reload)
            .catch(() => {});
        return () => window.removeEventListener(MEDIA_HOSTING_OSS_CONFIG_CHANGED_EVENT, reload);
    }, [isOpen, activeTab, featurePage]);

    const [jimengSuperResTesting, setJimengSuperResTesting] = useState(false);
    const [jimengSuperResTestResult, setJimengSuperResTestResult] = useState<'idle' | 'success' | 'error'>('idle');
    const [jimengSuperResTestMessage, setJimengSuperResTestMessage] = useState<string>('');
    const [showGlobalApiKey, setShowGlobalApiKey] = useState(false);
    const [savedApiKeys, setSavedApiKeys] = useState<SavedApiKeyItem[]>(() => loadSavedApiKeys());
    useEffect(() => {
        const reload = () => setSavedApiKeys(previous => {
            const next = loadSavedApiKeys();
            return JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
        });
        window.addEventListener(SAVED_API_KEYS_CHANGED_EVENT, reload);
        return () => window.removeEventListener(SAVED_API_KEYS_CHANGED_EVENT, reload);
    }, []);
    /** 下拉列表：平台分组令牌优先，其余保持原顺序 */
    const savedApiKeysForPicker = useMemo(() => {
        const platform = savedApiKeys.filter((x) => String(x.id || '').startsWith('platform-group-'));
        const rest = savedApiKeys.filter((x) => !String(x.id || '').startsWith('platform-group-'));
        platform.sort((a, b) => a.label.localeCompare(b.label, 'zh-CN'));
        return [...platform, ...rest];
    }, [savedApiKeys]);
    const [selectedKeyTagPresetId, setSelectedKeyTagPresetId] = useState(KEY_TAG_PRESETS[0].id);
    const [customKeyTagPresets, setCustomKeyTagPresets] = useState<KeyTagPreset[]>(() => {
        try {
            const raw = localStorage.getItem(CUSTOM_KEY_TAG_PRESETS_STORAGE_KEY);
            const parsed = raw ? (JSON.parse(raw) as KeyTagPreset[]) : [];
            if (!Array.isArray(parsed)) return [];
            return parsed
                .filter((x) => x && typeof x.id === 'string' && typeof x.label === 'string' && x.label.trim())
                .map((x, i) => ({
                    id: String(x.id || `custom-tag-${Date.now()}-${i}`),
                    label: String(x.label || '').trim().slice(0, 32),
                    color: String(x.color || '').trim() || CUSTOM_TAG_COLOR_ROTATION[0].color,
                    textColor: String(x.textColor || '').trim() || CUSTOM_TAG_COLOR_ROTATION[0].textColor,
                }));
        } catch {
            return [];
        }
    });
    const [newCustomKeyTagName, setNewCustomKeyTagName] = useState('');
    const [showKeyTagPresetDropdown, setShowKeyTagPresetDropdown] = useState(false);
    const [showQiniuRegionDropdown, setShowQiniuRegionDropdown] = useState(false);

    const allKeyTagPresets = useMemo(
        () => [...KEY_TAG_PRESETS, ...customKeyTagPresets],
        [customKeyTagPresets]
    );
    const [showGlobalBaseUrl, setShowGlobalBaseUrl] = useState(false);
    const [globalBaseUrlApplyResult, setGlobalBaseUrlApplyResult] = useState<'idle' | 'success' | 'error'>('idle');
    const [showBaseUrlId, setShowBaseUrlId] = useState<string | null>(null);
    const modelBaseUrlVisible = (configId: string) => showGlobalBaseUrl || showBaseUrlId === configId;
    const [globalBaseUrlOptions, setGlobalBaseUrlOptions] = useState<string[]>(listGlobalBaseUrlOptions);
    useEffect(() => {
        if (!isOpen) return;
        const options = listGlobalBaseUrlOptions();
        setGlobalBaseUrlOptions(previous => previous.length === options.length && previous.every((url, index) => url === options[index]) ? previous : options);
    }, [isOpen]);
    const [showJimengSuperResApiKey, setShowJimengSuperResApiKey] = useState(false);
    const [showApiKeyId, setShowApiKeyId] = useState<string | null>(null);
    const [modelFieldHistory, setModelFieldHistory] = useState<ModelFieldHistory>(() => {
        try {
            const raw = localStorage.getItem(MODEL_FIELD_HISTORY_STORAGE_KEY);
            const p = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
            const baseUrls =
                p.baseUrls && typeof p.baseUrls === 'object' && !Array.isArray(p.baseUrls)
                    ? (p.baseUrls as Record<string, string[]>)
                    : {};
            const modelIds =
                p.modelIds && typeof p.modelIds === 'object' && !Array.isArray(p.modelIds)
                    ? (p.modelIds as Record<string, string[]>)
                    : {};
            const hiddenBaseUrls =
                p.hiddenBaseUrls && typeof p.hiddenBaseUrls === 'object' && !Array.isArray(p.hiddenBaseUrls)
                    ? (p.hiddenBaseUrls as Record<string, string[]>)
                    : {};
            const sanitizeMap = (m: Record<string, string[]>) => {
                const out: Record<string, string[]> = {};
                for (const [k, arr] of Object.entries(m)) {
                    if (!Array.isArray(arr)) continue;
                    out[k] = Array.from(
                        new Set(arr.map((x) => String(x || '').trim()).filter(Boolean))
                    );
                }
                return out;
            };
            return {
                baseUrls: sanitizeMap(baseUrls),
                modelIds: sanitizeMap(modelIds),
                hiddenBaseUrls: sanitizeMap(hiddenBaseUrls),
            };
        } catch {
            return { baseUrls: {}, modelIds: {}, hiddenBaseUrls: {} };
        }
    });
    // ??API????? + ??ID?????????/?????
    const [platformAuth, setPlatformAuth] = useState(readPlatformEndpointState);
    const { systemToken: platformSystemToken, userId: platformUserId } = platformAuth;
    const currentEndpointId = sharedEndpointId(String(globalBaseUrl || ''));
    const isSoonPlatform = currentEndpointId === 'soonstudio';
    const currentPlatformDisplayName =
        currentEndpointId === 'comfly'
            ? 'Comfly'
            : currentEndpointId === 't8star'
              ? 'T8Star'
              : currentEndpointId === 'soonstudio'
                ? 'Soon'
                : tUi('当前平台');
    const [showPlatformSystemToken, setShowPlatformSystemToken] = useState(false);
    const [platformGroupSyncing, setPlatformGroupSyncing] = useState(false);
    const [platformGroupSyncMode, setPlatformGroupSyncMode] = useState<'idle' | 'generate' | 'import'>('idle');
    const [platformGroupSyncResult, setPlatformGroupSyncResult] = useState<SyncPlatformGroupTokensResult | null>(null);
    const [platformGroupSyncError, setPlatformGroupSyncError] = useState('');
    const [platformGroupTokens, setPlatformGroupTokens] = useState<PlatformGroupTokenItem[]>(() => loadPlatformGroupTokens());
    const [platformResetConfirming, setPlatformResetConfirming] = useState(false);
    const [platformResetFeedback, setPlatformResetFeedback] = useState('');
    const platformGroupSyncAbortRef = useRef<AbortController | null>(null);
    const platformGroupAutoSyncKeyRef = useRef('');
    const handleResetCurrentPlatform = useCallback(() => {
        platformGroupSyncAbortRef.current?.abort();
        platformGroupSyncAbortRef.current = null;
        platformGroupAutoSyncKeyRef.current = '';
        cancelGlobalApiKeyDraft();
        setGlobalApiKeyDraft('');
        for (const config of apiConfigs) {
            if (pendingFieldValues[`${config.id}:key`]) {
                cancelFieldCommit(`${config.id}:key`);
            }
        }
        resetCurrentPlatformCache(String(globalBaseUrl || ''));
        setPlatformAuth(readPlatformEndpointState());
        setPlatformGroupTokens(loadPlatformGroupTokens());
        setSavedApiKeys(loadSavedApiKeys());
        setPlatformGroupSyncResult(null);
        setPlatformGroupSyncError('');
        setPlatformGroupSyncing(false);
        setPlatformGroupSyncMode('idle');
        setShowPlatformSystemToken(false);
        setPlatformResetConfirming(false);
        setPlatformResetFeedback(tUi('已清除 {0} 的全部 API Key 与本地缓存', currentPlatformDisplayName));
    }, [apiConfigs, cancelFieldCommit, cancelGlobalApiKeyDraft, currentPlatformDisplayName, globalBaseUrl, pendingFieldValues, setGlobalApiKeyDraft]);
    const handleDeleteSavedApiKey = (item: SavedApiKeyItem) => {
        platformGroupSyncAbortRef.current?.abort();
        if (globalApiKeyDraft.trim() === item.key || globalApiKey.trim() === item.key) {
            cancelGlobalApiKeyDraft();
            setGlobalApiKeyDraft('');
            cancelGlobalApiKeyDraft();
        }
        if (jimengSuperResApiKeyDraft.trim() === item.key || jimengSuperResApiKey.trim() === item.key) {
            cancelJimengSuperResApiKeyDraft();
            setJimengSuperResApiKeyDraft('');
            cancelJimengSuperResApiKeyDraft();
        }
        for (const config of apiConfigs) {
            if (config.key.trim() === item.key || config.savedApiKeyId === item.id
                || pendingFieldValues[`${config.id}:key`]?.trim() === item.key) {
                cancelFieldCommit(`${config.id}:key`);
            }
        }
        deleteSavedApiKey(item);
        setSavedApiKeys(loadSavedApiKeys());
        setPlatformGroupSyncResult(null);
    };
    const { hideNavBalance, setHideNavBalance } = useHideNavBalance();
    const canvasThirdPartyModelNames = useMemo(
        () =>
            getCanvasThirdPartyModelNames(filteredConfigs, String(globalBaseUrl || ''), {
                isModelHidden: isModelHiddenInList,
                onlyWhenPlatformTokens: false,
            }),
        [filteredConfigs, globalBaseUrl, isModelHiddenInList],
    );
    const expectedPlatformGroups = useMemo(() => {
        const extraGroups: string[] = [];
        if (platformGroupSyncResult?.targetGroups) {
            extraGroups.push(...platformGroupSyncResult.targetGroups);
        }
        if (platformGroupSyncResult?.failed) {
            for (const f of platformGroupSyncResult.failed) {
                if (f.group && f.group !== '公开分组' && f.group !== '价格') {
                    extraGroups.push(f.group);
                }
            }
        }
        for (const item of platformGroupTokens) {
            extraGroups.push(item.group);
        }
        return listExpectedCanvasPlatformGroups(String(globalBaseUrl || ''), canvasThirdPartyModelNames, extraGroups);
    }, [globalBaseUrl, canvasThirdPartyModelNames, platformGroupSyncResult, platformGroupTokens]);

    const runPlatformGroupTokenSync = useCallback(async (syncFromPlatform = false) => {
        const systemToken = platformSystemToken.trim();
        const userId = platformUserId.trim();
        const baseUrl = String(globalBaseUrl || '').trim().replace(/\/+$/, '');
        if (!systemToken || !userId) {
            setPlatformGroupSyncError(isSoonPlatform ? '请先填写账号 ID 与集成令牌' : '请先填写 USER ID 与 TOKEN');
            return;
        }
        if (!baseUrl) {
            setPlatformGroupSyncError('请先填写全局 BASE URL');
            return;
        }

        platformGroupSyncAbortRef.current?.abort();
        const ac = new AbortController();
        platformGroupSyncAbortRef.current = ac;
        const assertCurrent = platformRequestGuard({ baseUrl, systemToken, userId }, ac.signal);
        setPlatformGroupSyncing(true);
        setPlatformGroupSyncMode(syncFromPlatform ? 'import' : 'generate');
        setPlatformGroupSyncError('');
        const previousGlobalGroup = isSoonPlatform
            ? loadPlatformGroupTokens().find(item => item.key === String(globalApiKey || '').trim())?.group
            : undefined;
        try {
            assertCurrent();
            const result = await syncPlatformGroupTokens(
                { baseUrl, systemToken, userId },
                { signal: ac.signal, syncFromPlatform, canvasModelNames: canvasThirdPartyModelNames },
            );
            assertCurrent();
            setPlatformGroupSyncResult(result);
            setSavedApiKeys(loadSavedApiKeys());
            if (previousGlobalGroup) {
                onSetGlobalApiKey(result.items.find(item => item.group === previousGlobalGroup)?.key || '');
            } else if ((result.imported.length > 0 || result.created.length > 0) && !String(globalApiKey || '').trim()) {
                const tokens = loadPlatformGroupTokens();
                const preferred =
                    tokens.find((t) => t.group === 'default') ||
                    tokens.find((t) => result.imported.includes(t.group)) ||
                    tokens[0];
                if (preferred?.key) {
                    onSetGlobalApiKey(preferred.key);
                }
            }
            if (isSoonPlatform && result.failed.length > 0) {
                setPlatformGroupSyncError(result.failed.slice(0, 3).map(f => `${f.group}：${f.error}`).join('；'));
            } else if (syncFromPlatform) {
                const readyCount = result.skippedExisting.length + result.imported.length;
                if (readyCount >= result.remoteGroupCount && result.remoteGroupCount > 0) {
                    setPlatformGroupSyncError('');
                } else if (result.remoteGroupCount > 0 && readyCount < result.remoteGroupCount) {
                    setPlatformGroupSyncError(
                        `平台 ${result.remoteGroupCount} 组，已有 ${result.skippedExisting.length} 组跳过，本次新拉 ${result.imported.length} 组${result.failed.length > 0 ? `；仍缺：${result.failed.slice(0, 5).map((f) => f.group).join('、')}${result.failed.length > 5 ? ` 等 ${result.failed.length} 组` : ''}（再点「从平台同步」只补缺的）` : ''}`,
                    );
                } else if (result.failed.length > 0) {
                    setPlatformGroupSyncError('平台未找到分组令牌，请确认已在后台创建或改用手动生成');
                }
            } else if (result.failed.length > 0) {
                const limitHit = result.failed.some((f) =>
                    f.error.includes('最大') ||
                    f.error.includes('令牌数量') ||
                    f.error.includes('令牌上限'),
                );
                if (limitHit) {
                    setPlatformGroupSyncError(
                        `画布 ${result.canvasReady}/${result.totalGroups} 组已就绪；${result.failed.length} 组未创建（平台令牌可能已达上限，可点「从平台同步」拉取已有令牌）`,
                    );
                } else if (result.canvasReady >= result.totalGroups) {
                    setPlatformGroupSyncError('');
                } else {
                    setPlatformGroupSyncError(
                        `画布 ${result.canvasReady}/${result.totalGroups} 组已就绪；${result.failed.length} 组未完成：${result.failed.slice(0, 3).map((f) => f.group).join('、')}${result.failed.length > 3 ? '…' : ''}`,
                    );
                }
            }
        } catch (e) {
            if (ac.signal.aborted || platformGroupSyncAbortRef.current !== ac || (e instanceof DOMException && e.name === 'AbortError')) return;
            setPlatformGroupSyncError(
                sanitizePlatformUserFacingMessage(
                    e instanceof Error ? e.message : String(e),
                    '分组令牌同步失败，请稍后重试',
                ),
            );
        } finally {
            if (platformGroupSyncAbortRef.current === ac) {
                setPlatformGroupSyncing(false);
                setPlatformGroupSyncMode('idle');
            }
        }
    }, [platformSystemToken, platformUserId, globalBaseUrl, globalApiKey, canvasThirdPartyModelNames, onSetGlobalApiKey, isSoonPlatform]);

    useEffect(() => {
        if (isSoonPlatform) return;
        const systemToken = platformSystemToken.trim();
        const userId = platformUserId.trim();
        const baseUrl = String(globalBaseUrl || '').trim();
        if (!systemToken || !userId || !baseUrl) return;

        const syncKey = `${baseUrl}|${userId}|${systemToken.slice(0, 8)}`;
        if (platformGroupAutoSyncKeyRef.current === syncKey) return;
        const existing = loadPlatformGroupTokens();
        if (existing.length > 0 && existing.every((t) => isValidStoredTokenKey(t.key))) {
            platformGroupAutoSyncKeyRef.current = syncKey;
            return;
        }

        const timer = window.setTimeout(() => {
            platformGroupAutoSyncKeyRef.current = syncKey;
            void runPlatformGroupTokenSync(true);
        }, 1800);
        return () => window.clearTimeout(timer);
    }, [platformSystemToken, platformUserId, globalBaseUrl, runPlatformGroupTokenSync, isSoonPlatform]);


    useEffect(() => {
        const reload = () => {
            platformGroupSyncAbortRef.current?.abort();
            platformGroupSyncAbortRef.current = null;
            platformGroupAutoSyncKeyRef.current = '';
            setPlatformAuth(readPlatformEndpointState());
            setPlatformGroupTokens(loadPlatformGroupTokens());
            setPlatformGroupSyncResult(null);
            setPlatformGroupSyncError('');
            setPlatformGroupSyncing(false);
            setPlatformGroupSyncMode('idle');
            setShowPlatformSystemToken(false);
            setPlatformResetConfirming(false);
        };
        const reloadGroupTokens = () => {
            setPlatformGroupTokens(loadPlatformGroupTokens());
        };
        window.addEventListener(PLATFORM_AUTH_CHANGED_EVENT, reload);
        window.addEventListener(PLATFORM_GROUP_TOKENS_CHANGED_EVENT, reloadGroupTokens);
        return () => {
            window.removeEventListener(PLATFORM_AUTH_CHANGED_EVENT, reload);
            window.removeEventListener(PLATFORM_GROUP_TOKENS_CHANGED_EVENT, reloadGroupTokens);
            platformGroupSyncAbortRef.current?.abort();
        };
    }, []);

    useEffect(() => {
        setPlatformResetConfirming(false);
        setPlatformResetFeedback('');
    }, [currentEndpointId, isOpen]);

    useEffect(() => {
        try {
            localStorage.setItem(
                GLOBAL_BASE_URL_OPTIONS_STORAGE_KEY,
                JSON.stringify(globalBaseUrlOptions)
            );
            window.dispatchEvent(new Event(GLOBAL_BASE_URL_OPTIONS_CHANGED_EVENT));
        } catch {}
    }, [globalBaseUrlOptions]);

    useEffect(() => {
        try {
            localStorage.setItem(SAVED_API_KEYS_STORAGE_KEY, JSON.stringify(savedApiKeys));
            notifySavedApiKeysChanged();
        } catch {}
    }, [savedApiKeys]);

    useEffect(() => {
        try {
            localStorage.setItem(CUSTOM_KEY_TAG_PRESETS_STORAGE_KEY, JSON.stringify(customKeyTagPresets));
        } catch {}
    }, [customKeyTagPresets]);

    useEffect(() => {
        try {
            localStorage.setItem(MODEL_FIELD_HISTORY_STORAGE_KEY, JSON.stringify(modelFieldHistory));
        } catch {}
    }, [modelFieldHistory]);

    useEffect(() => {
        const id = window.setTimeout(() => scheduleApiSettingsDiskSync(), 600);
        return () => window.clearTimeout(id);
    }, [apiConfigs, globalApiKey, globalBaseUrl, savedApiKeys, customKeyTagPresets, globalBaseUrlOptions, modelFieldHistory]);

    useEffect(() => {
        if (!isOpen) {
            setShowGlobalBaseUrl(false);
            setShowBaseUrlId(null);
            setGlobalBaseUrlApplyResult('idle');
        }
    }, [isOpen]);

    useEffect(() => {
        if (!showKeyTagPresetDropdown) return;
        const onDocMouseDown = (e: MouseEvent) => {
            if (keyTagPresetDropdownRef.current && !keyTagPresetDropdownRef.current.contains(e.target as Node)) {
                setShowKeyTagPresetDropdown(false);
            }
        };
        document.addEventListener('mousedown', onDocMouseDown, true);
        return () => document.removeEventListener('mousedown', onDocMouseDown, true);
    }, [showKeyTagPresetDropdown]);

    useEffect(() => {
        if (!showQiniuRegionDropdown) return;
        const onDocMouseDown = (e: MouseEvent) => {
            if (qiniuRegionDropdownRef.current && !qiniuRegionDropdownRef.current.contains(e.target as Node)) {
                setShowQiniuRegionDropdown(false);
            }
        };
        document.addEventListener('mousedown', onDocMouseDown, true);
        return () => document.removeEventListener('mousedown', onDocMouseDown, true);
    }, [showQiniuRegionDropdown]);

    useEffect(() => {
        if (!isOpen) setShowKeyTagPresetDropdown(false);
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) setShowQiniuRegionDropdown(false);
    }, [isOpen]);

    const addGlobalBaseUrlOption = useCallback((rawUrl: string) => {
        const nextUrl = (rawUrl || '').trim();
        if (!nextUrl) return;
        setGlobalBaseUrlOptions((prev) => {
            if (prev.includes(nextUrl)) return prev;
            return [...prev, nextUrl];
        });
    }, []);

    const applyGlobalBaseUrl = useCallback((rawUrl: string) => {
        cancelGlobalBaseUrlDraft();
        let url: string;
        try {
            url = normalizeProviderBaseUrl(rawUrl);
        } catch {
            setGlobalBaseUrlApplyResult('error');
            return false;
        }
        cancelGlobalBaseUrlDraft(url);
        (onApplyGlobalBaseUrlFromPicker ?? onSetGlobalBaseUrl)?.(url);
        addGlobalBaseUrlOption(url);
        setGlobalBaseUrlApplyResult('success');
        return true;
    }, [cancelGlobalBaseUrlDraft, onApplyGlobalBaseUrlFromPicker, onSetGlobalBaseUrl, addGlobalBaseUrlOption]);

    const removeGlobalBaseUrlOption = useCallback((rawUrl: string) => {
        const target = (rawUrl || '').trim();
        if (!target) return;
        setGlobalBaseUrlOptions((prev) => prev.filter((u) => u !== target));
    }, []);

    const addModelBaseUrlToHistory = useCallback((configId: string, rawUrl: string) => {
        const nextUrl = (rawUrl || '').trim();
        if (!nextUrl) return;
        setModelFieldHistory((prev) => {
            const cur = prev.baseUrls[configId] || [];
            const hidden = (prev.hiddenBaseUrls?.[configId] || []).filter(
                (u) => normalizeBaseUrlOption(u) !== normalizeBaseUrlOption(nextUrl),
            );
            if (cur.includes(nextUrl)) {
                if (hidden.length === (prev.hiddenBaseUrls?.[configId] || []).length) return prev;
                return {
                    ...prev,
                    hiddenBaseUrls: { ...prev.hiddenBaseUrls, [configId]: hidden },
                };
            }
            return {
                ...prev,
                baseUrls: { ...prev.baseUrls, [configId]: [...cur, nextUrl] },
                hiddenBaseUrls: { ...prev.hiddenBaseUrls, [configId]: hidden },
            };
        });
    }, []);

    const removeModelBaseUrlOption = useCallback((configId: string, rawUrl: string) => {
        const target = (rawUrl || '').trim();
        if (!target) return;
        setModelFieldHistory((prev) => {
            const cur = prev.baseUrls[configId] || [];
            const nextHistory = cur.filter((u) => u !== target);
            const hiddenSet = new Set(prev.hiddenBaseUrls?.[configId] || []);
            hiddenSet.add(target);
            return {
                ...prev,
                baseUrls: { ...prev.baseUrls, [configId]: nextHistory },
                hiddenBaseUrls: {
                    ...prev.hiddenBaseUrls,
                    [configId]: Array.from(hiddenSet),
                },
            };
        });
        if (globalBaseUrlOptions.includes(target) && !isLockedDefaultGlobalBaseUrl(target)) {
            removeGlobalBaseUrlOption(target);
        }
    }, [globalBaseUrlOptions, removeGlobalBaseUrlOption]);

    const addModelIdToHistory = useCallback((configId: string, rawId: string) => {
        const next = (rawId || '').trim();
        if (!next) return;
        setModelFieldHistory((prev) => {
            const cur = prev.modelIds[configId] || [];
            if (cur.includes(next)) return prev;
            return { ...prev, modelIds: { ...prev.modelIds, [configId]: [...cur, next] } };
        });
    }, []);

    const buildBaseUrlOptionList = useCallback(
        (configId: string, configUrl: string) => {
            const fromGlobal = [...DEFAULT_GLOBAL_BASE_URL_OPTIONS, ...globalBaseUrlOptions];
            const fromModel = modelFieldHistory.baseUrls[configId] || [];
            const hidden = new Set(
                (modelFieldHistory.hiddenBaseUrls?.[configId] || []).map((u) => normalizeBaseUrlOption(u)),
            );
            const merged = [...fromGlobal, ...fromModel, (configUrl || '').trim()]
                .map((v) => String(v || '').trim())
                .filter(Boolean);
            return Array.from(new Set(merged)).filter(
                (u) => !hidden.has(normalizeBaseUrlOption(u)),
            );
        },
        [globalBaseUrlOptions, modelFieldHistory.baseUrls, modelFieldHistory.hiddenBaseUrls]
    );

    const buildModelIdOptionList = useCallback(
        (configId: string, modelName: string) => {
            const hist = modelFieldHistory.modelIds[configId] || [];
            const merged = [...hist, (modelName || '').trim()]
                .map((v) => String(v || '').trim())
                .filter(Boolean);
            return Array.from(new Set(merged));
        },
        [modelFieldHistory.modelIds]
    );

    const getSavedApiKeyMeta = useCallback((key: string | undefined | null): SavedApiKeyItem | undefined => {
        const k = String(key || '').trim();
        if (!k) return undefined;
        return savedApiKeys.find((item) => item.key === k);
    }, [savedApiKeys]);

    const saveCurrentGlobalApiKey = useCallback((keyOverride?: string) => {
        const key = String((keyOverride ?? globalApiKey) || '').trim();
        if (!key) return;
        const preset = allKeyTagPresets.find((p) => p.id === selectedKeyTagPresetId) || KEY_TAG_PRESETS[0];
        const label = preset.label;
        const color = preset.color;
        const textColor = preset.textColor;
        setSavedApiKeys((prev) => {
            const idx = prev.findIndex((p) => p.key === key);
            if (idx >= 0) {
                const next = [...prev];
                next[idx] = { ...next[idx], label, color, textColor };
                return next;
            }
            return [...prev, { id: `saved-key-${Date.now()}`, key, label, color, textColor }];
        });
    }, [globalApiKey, selectedKeyTagPresetId, allKeyTagPresets]);

    const handleAddCustomKeyTag = useCallback(() => {
        const name = newCustomKeyTagName.trim();
        if (!name) return;
        const exists = allKeyTagPresets.some((p) => p.label.trim() === name);
        if (exists) return;
        const id = `custom-tag-${Date.now()}`;
        setCustomKeyTagPresets((prev) => {
            const pick = CUSTOM_TAG_COLOR_ROTATION[prev.length % CUSTOM_TAG_COLOR_ROTATION.length];
            return [...prev, { id, label: name.slice(0, 32), ...pick }];
        });
        setNewCustomKeyTagName('');
        setSelectedKeyTagPresetId(id);
    }, [newCustomKeyTagName, allKeyTagPresets]);

    const handleRemoveCustomKeyTag = useCallback((id: string) => {
        setCustomKeyTagPresets((prev) => prev.filter((p) => p.id !== id));
        setSelectedKeyTagPresetId((cur) => (cur === id ? KEY_TAG_PRESETS[0].id : cur));
    }, []);
    const handleTestJimengSuperRes = useCallback(async () => {
        if (!onTestJimengSuperResConnection) return;
        const url = (jimengSuperResUrl || JIMENG_SUPER_RES_OFFICIAL_URL).trim().replace(/\/+$/, '');
        const effectiveKey = (jimengSuperResApiKey || globalApiKey || '').trim();
        setJimengSuperResTesting(true);
        setJimengSuperResTestResult('idle');
        setJimengSuperResTestMessage('');
        try {
            const result = await onTestJimengSuperResConnection(url, effectiveKey);
            setJimengSuperResTestResult(result.success ? 'success' : 'error');
            setJimengSuperResTestMessage(result.message || (result.success ? '\u8fde\u63a5\u6210\u529f' : '\u8fde\u63a5\u5931\u8d25'));
        } catch (e) {
            setJimengSuperResTestResult('error');
            setJimengSuperResTestMessage(e instanceof Error ? e.message : '\u6d4b\u8bd5\u5931\u8d25');
        } finally {
            setJimengSuperResTesting(false);
        }
    }, [onTestJimengSuperResConnection, jimengSuperResUrl, jimengSuperResApiKey, globalApiKey]);

    useLayoutEffect(() => {
        markSettingsPanelAlive();
    }, []);

    if (!isOpen) return null;

    const sectionCard = isDark ? 'sketch-section-card sketch-section-card-dark' : 'sketch-section-card';
    const btnDark = isDark ? ' sketch-button-dark' : '';
    const testBtnDark = isDark ? ' sketch-test-btn-dark' : '';
    const fieldLabel = isDark ? 'sketch-field-label sketch-field-label-dark' : 'sketch-field-label';
    const sectionLabel = isDark ? 'sketch-section-label sketch-section-label-dark' : 'sketch-section-label';
    const inp = isDark ? 'sketch-input-inline sketch-input-inline-dark' : 'sketch-input-inline';
    const inpBlock = isDark ? 'sketch-input-block sketch-input-block-dark' : 'sketch-input-block';
    const hint = isDark ? 'sketch-hint sketch-hint-dark' : 'sketch-hint';
    const dropdown = isDark ? 'sketch-dropdown sketch-dropdown-dark sketch-scrollbar' : 'sketch-dropdown sketch-scrollbar';
    const divider = isDark ? 'sketch-divider-dark' : 'sketch-divider';
    const nestedPanel = isDark ? 'sketch-nested-panel sketch-nested-panel-dark' : 'sketch-nested-panel';
    const iconBtn = isDark ? 'sketch-icon-btn sketch-icon-btn-dark' : 'sketch-icon-btn';
    const checkbox = isDark ? 'sketch-checkbox sketch-checkbox-dark' : 'sketch-checkbox';
    const titleText = isDark ? 'text-zinc-200' : 'text-zinc-800';

    return (
        <SettingsWorkspaceShell
            isDark={isDark}
            onClose={onClose}
            activeId={activeTab}
            onSelect={selectSettingsTab}
            counts={{
                Chat: groupedConfigs.Chat.length,
                Image: groupedConfigs.Image.length,
                Video: groupedConfigs.Video.length,
                '3D': groupedConfigs['3D'].length,
                Music: groupedConfigs.Music.length,
                Speech: groupedConfigs.Speech.length,
            }}
        >
            {toolHost ? createPortal(
                <>
{featurePage === 'platform' && (
                        <div className="canvas-tool-sheet">
                            <GenModelChannelBar isDark={isDark} selected="platform" onSelect={() => {}} channels={[{ id: 'platform', label: '平台' }]} showCustomProviders={false} ignoreVisibilityFilter forceClassicSwitcher />
                            <SettingsPreferenceRow
                                title={tUi("隐藏顶栏余额")}
                                description={tUi("顶栏不再显示平台余额。")}
                                action={<SettingsToggle checked={hideNavBalance} onChange={setHideNavBalance} label={tUi("隐藏顶栏余额")} />}
                            />
                            <SettingsPreferenceRow title={isSoonPlatform ? tUi("账号 ID") : 'USER ID'} description={isSoonPlatform ? tUi("Soon 个人资料 → 外部接入中的账号 ID，按原样填写。") : tUi("平台用户 ID。")}>
                                <input
                                    type="text"
                                    value={platformUserId}
                                    onChange={(e) => savePlatformAuth({ userId: e.target.value })}
                                    placeholder={isSoonPlatform ? tUi("Soon 账号 ID") : tUi("平台用户 ID")}
                                    className={`${inp} w-full mt-3`}
                                />
                            </SettingsPreferenceRow>
                            <SettingsPreferenceRow title={isSoonPlatform ? tUi("集成令牌") : 'TOKEN'} description={isSoonPlatform ? tUi("用于同步公开分组及补建缺失分组。") : tUi("平台系统 Token，形如 Bearer …")}>
                                <div className="relative mt-3">
                                    <input
                                        type={showPlatformSystemToken ? 'text' : 'password'}
                                        value={platformSystemToken}
                                        onChange={(e) => savePlatformAuth({ systemToken: e.target.value })}
                                        placeholder={isSoonPlatform ? 'sk-soon-integration_…' : tUi("平台系统 Token，形如 Bearer ...")}
                                        className={`${inp} w-full pr-8`}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => setShowPlatformSystemToken(v => !v)}
                                        className={`${iconBtn} right-2`}
                                        title={showPlatformSystemToken ? tUi("隐藏") : tUi("显示")}
                                    >
                                        {showPlatformSystemToken ? <EyeOff size={14} /> : <Eye size={14} />}
                                    </button>
                                </div>
                            </SettingsPreferenceRow>
                            <div className="canvas-tool-actions flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        <button
                                            type="button"
                                            disabled={platformGroupSyncing}
                                            onClick={() => {
                                                setPlatformResetFeedback('');
                                                setPlatformResetConfirming(false);
                                                void runPlatformGroupTokenSync(true);
                                            }}
                                            className={`sketch-button sketch-button-muted sketch-button-xs${btnDark}${platformGroupSyncing ? ' opacity-60 cursor-not-allowed' : ''}`}
                                            title={isSoonPlatform ? tUi("核对 Soon 公开分组。已有密钥不会再次下发，本地已保存的会保留。") : tUi("从平台拉取已有分组令牌并刷新本地 Key 列表")}
                                        >
                                            {platformGroupSyncing && platformGroupSyncMode === 'import'
                                                ? tUi("同步中…")
                                                : tUi("从平台同步")}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={platformGroupSyncing}
                                            onClick={() => {
                                                setPlatformResetFeedback('');
                                                setPlatformResetConfirming(false);
                                                void runPlatformGroupTokenSync(false);
                                            }}
                                            className={`sketch-button sketch-button-muted sketch-button-xs${btnDark}${platformGroupSyncing ? ' opacity-60 cursor-not-allowed' : ''}`}
                                            title={isSoonPlatform ? tUi("同步 Soon 公开分组并补建缺失密钥；已保存的不会被清空。") : tUi("一键生成全部分组令牌")}
                                        >
                                            {platformGroupSyncing && platformGroupSyncMode === 'generate'
                                                ? tUi("生成中…")
                                                : tUi("生成缺失令牌")}
                                        </button>
                                        <button
                                            type="button"
                                            disabled={platformGroupSyncing}
                                            onClick={() => {
                                                setPlatformResetFeedback('');
                                                setPlatformResetConfirming((v) => !v);
                                            }}
                                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] transition-colors${
                                                isDark ? ' text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]' : ' text-zinc-500 hover:text-zinc-800 hover:bg-zinc-900/[0.05]'
                                            }${platformGroupSyncing ? ' opacity-60 cursor-not-allowed' : ''}`}
                                            style={platformResetConfirming ? { color: isDark ? '#fca5a5' : '#dc2626' } : undefined}
                                            title={tUi("重置当前平台（清除当前平台的鉴权信息、全部分组 Key 与本地缓存）")}
                                        >
                                            <RotateCcw size={11} />
                                            {tUi("重置")}
                                        </button>
                                    </div>
                                    {platformGroupSyncResult ? (
                                        <span className={`text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                                            {tUi("画布 ")}{platformGroupSyncResult.canvasReady}/{platformGroupSyncResult.totalGroups}
                                            {platformGroupSyncResult.skippedExisting.length > 0
                                                ? tUi(" · 已有 {0}", platformGroupSyncResult.skippedExisting.length)
                                                : ''}
                                            {platformGroupSyncResult.imported.length > 0
                                                ? tUi(" · 新拉 {0}", platformGroupSyncResult.imported.length)
                                                : ''}
                                            {(platformGroupSyncResult.createdCount ?? platformGroupSyncResult.created.length) > 0
                                                ? tUi(" · 新建 {0}", platformGroupSyncResult.createdCount ?? platformGroupSyncResult.created.length)
                                                : ''}
                                            {platformGroupSyncResult.repaired.length > 0
                                                ? tUi(" · 修复 {0}", platformGroupSyncResult.repaired.length)
                                                : ''}
                                            {platformGroupSyncResult.skippedOutOfCanvas > 0
                                                ? tUi(" · 略过 {0}", platformGroupSyncResult.skippedOutOfCanvas)
                                                : ''}
                                        </span>
                                    ) : platformGroupTokens.length > 0 ? (
                                        <span className={`text-[11px] tabular-nums ${isDark ? 'text-zinc-500' : 'text-zinc-500'}`}>
                                            {tUi("已存 {0} 组", platformGroupTokens.length)}
                                        </span>
                                    ) : null}
                                </div>
                                {platformResetConfirming ? (
                                    <div
                                        className={`rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 flex-wrap ${
                                            isDark
                                                ? 'bg-red-500/[0.10] text-red-200/90'
                                                : 'bg-red-500/[0.08] text-red-700'
                                        }`}
                                    >
                                        <span className="text-[12px] leading-relaxed">
                                            {tUi("确认初始化 {0}？将清空该平台的 USER ID、TOKEN、全部分组 API Key、全局 Key 及价格/余额本地缓存，不影响其他平台。", currentPlatformDisplayName)}
                                        </span>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <button
                                                type="button"
                                                onClick={handleResetCurrentPlatform}
                                                className="text-[11px] px-3 py-1 rounded-full font-medium bg-red-600 text-white hover:bg-red-500 transition-colors"
                                            >
                                                {tUi("确认清除")}
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setPlatformResetConfirming(false)}
                                                className={`text-[11px] px-2.5 py-1 rounded-full transition-colors ${
                                                    isDark
                                                        ? 'bg-white/[0.08] text-zinc-300 hover:bg-white/[0.14]'
                                                        : 'bg-zinc-900/[0.06] text-zinc-600 hover:bg-zinc-900/[0.10]'
                                                }`}
                                            >
                                                {tUi("取消")}
                                            </button>
                                        </div>
                                    </div>
                                ) : null}
                                {platformResetFeedback ? (
                                    <p className={`text-[10px] mt-1.5 ${isDark ? 'text-emerald-400' : 'text-emerald-600'}`}>
                                        {platformResetFeedback}
                                    </p>
                                ) : null}
                                {platformGroupSyncError ? (
                                    <p className={`text-[10px] mt-1 ${isDark ? 'text-red-400' : 'text-red-600'}`}>
                                        {platformGroupSyncError}
                                    </p>
                                ) : null}
                                <PlatformGroupTokenList
                                    isDark={isDark}
                                    isSoonPlatform={isSoonPlatform}
                                    baseUrl={String(globalBaseUrl || '')}
                                    groups={expectedPlatformGroups}
                                    tokens={platformGroupTokens}
                                    onTokenSaved={(item) => {
                                        setPlatformResetFeedback('');
                                        const latestTokens = loadPlatformGroupTokens();
                                        setPlatformGroupTokens(latestTokens);
                                        setSavedApiKeys(loadSavedApiKeys());
                                        if (!String(globalApiKey || '').trim() && (item.group === 'default' || latestTokens.length === 1)) {
                                            onSetGlobalApiKey(item.key);
                                        }
                                        setPlatformGroupSyncResult((prev) => {
                                            if (!prev) return prev;
                                            const failed = prev.failed.filter((x) => x.group !== item.group);
                                            const items = [...prev.items.filter((x) => x.group !== item.group), item];
                                            const readySet = new Set(items.map((t) => t.group));
                                            const target = prev.targetGroups && prev.targetGroups.length > 0 ? prev.targetGroups : [];
                                            const canvasReady = target.length > 0
                                                ? target.filter((g) => readySet.has(g)).length
                                                : items.length;
                                            if (failed.length === 0) {
                                                setPlatformGroupSyncError('');
                                            } else if (isSoonPlatform) {
                                                setPlatformGroupSyncError(failed.slice(0, 3).map((x) => `${x.group}：${x.error}`).join('；'));
                                            }
                                            return {
                                                ...prev,
                                                failed,
                                                items,
                                                imported: prev.imported.includes(item.group) ? prev.imported : [...prev.imported, item.group],
                                                canvasReady,
                                            };
                                        });
                                    }}
                                    onTokenRemoved={(group) => {
                                        setPlatformResetFeedback('');
                                        const latestTokens = loadPlatformGroupTokens();
                                        setPlatformGroupTokens(latestTokens);
                                        setSavedApiKeys(loadSavedApiKeys());
                                        setPlatformGroupSyncResult((prev) => {
                                            if (!prev) return prev;
                                            const items = prev.items.filter((x) => x.group !== group);
                                            const readySet = new Set(items.map((t) => t.group));
                                            const target = prev.targetGroups && prev.targetGroups.length > 0 ? prev.targetGroups : [];
                                            const canvasReady = target.length > 0
                                                ? target.filter((g) => readySet.has(g)).length
                                                : items.length;
                                            return { ...prev, items, canvasReady };
                                        });
                                    }}
                                />
                        </div>
                    )}

                    {featurePage === 'media' && (
                        <div className="canvas-tool-sheet">
                            <SettingsPreferenceRow
                                title={tUi("全局素材上传")}
                                description={tUi("画布素材默认走当前图床。Cloudinary 免费额度有限，建议只在需要的节点单独上传。")}
                                action={
                                    <SettingsToggle
                                        checked={Boolean(mediaHostingOss.globalUploadEnabled)}
                                        onChange={(next) => updateMediaHostingOss({ globalUploadEnabled: next })}
                                        label={tUi("全局素材上传")}
                                    />
                                }
                            />
                            <SettingsPreferenceRow
                                title={tUi("提供商")}
                                description={
                                    getMediaHostingProvider(mediaHostingOss) === 'cloudinary'
                                        ? tUi("使用此方案建议不要开「全局素材上传」；免费版有流量额度，建议仅在节点勾选单链上传即可。")
                                        : tUi("选择图床服务。")
                                }
                                action={
                                    <div className="settings-mode-pills settings-media-providers" role="group" aria-label={tUi("提供商")}>
                                        {(
                                            [
                                                { id: 'aliyun-oss' as MediaHostingProvider, label: '阿里云 OSS' },
                                                { id: 'cloudinary' as MediaHostingProvider, label: 'Cloudinary（免费）' },
                                                { id: 'qiniu' as MediaHostingProvider, label: '七牛云' },
                                                { id: 'pos' as MediaHostingProvider, label: 'POS' },
                                            ] as const
                                        ).map((opt) => {
                                            const active = (mediaHostingOss.provider || 'aliyun-oss') === opt.id;
                                            return (
                                                <button
                                                    key={opt.id}
                                                    type="button"
                                                    onClick={() => switchMediaHostingProvider(opt.id)}
                                                    aria-pressed={active}
                                                    className={`settings-pill-btn${active ? ' is-active' : ''}`}
                                                >
                                                    <span>{tUi(opt.label)}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                }
                            />
                            {(mediaHostingOss.provider || 'aliyun-oss') === 'cloudinary' ? (
                                <div className="space-y-2">
                                    <div className="flex items-center gap-3">
                                        <label className={`${fieldLabel}`}>Cloud Name</label>
                                        <input
                                            type="text"
                                            value={mediaHostingOss.cloudinaryCloudName ?? ''}
                                            onChange={(e) => updateMediaHostingOss({ cloudinaryCloudName: e.target.value })}
                                            placeholder={tUi("与控制台 Dashboard 中 Cloud name 完全一致")}
                                            className={`${inp} flex-1`}
                                        />
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <label className={`${fieldLabel}`}>API Key</label>
                                        <input
                                            type="text"
                                            value={mediaHostingOss.cloudinaryApiKey ?? ''}
                                            onChange={(e) => updateMediaHostingOss({ cloudinaryApiKey: e.target.value })}
                                            className={`${inp} flex-1`}
                                        />
                                    </div>
                                    <div className="flex items-center gap-3">
                                        <label className={`${fieldLabel}`}>API Secret</label>
                                        <div className="flex-1 relative">
                                            <input
                                                type={showCloudinaryApiSecret ? 'text' : 'password'}
                                                value={mediaHostingOss.cloudinaryApiSecret ?? ''}
                                                onChange={(e) => updateMediaHostingOss({ cloudinaryApiSecret: e.target.value })}
                                                className={`${inp} w-full pr-8`}
                                            />
                                            <button
                                                type="button"
                                                onClick={() => setShowCloudinaryApiSecret((v) => !v)}
                                                className={`${iconBtn} right-2`}
                                            >
                                                {showCloudinaryApiSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            ) : (mediaHostingOss.provider || 'aliyun-oss') === 'qiniu' ? (
                            <div className="space-y-2">
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>Bucket</label>
                                    <div className="flex-1 relative">
                                        <input
                                            type={showMediaHostingBucket ? 'text' : 'password'}
                                            value={mediaHostingOss.bucket}
                                            onChange={(e) => updateMediaHostingOss({ bucket: e.target.value })}
                                            className={`${inp} w-full pr-8`}
                                            autoComplete="off"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowMediaHostingBucket((v) => {
                                                    const next = !v;
                                                    setMediaHostingBucketHidden(!next);
                                                    return next;
                                                });
                                            }}
                                            className={`${iconBtn} right-2`}
                                            title={showMediaHostingBucket ? tUi("隐藏 Bucket") : tUi("显示 Bucket")}
                                        >
                                            {showMediaHostingBucket ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>{tUi("存储区域")}</label>
                                    <div ref={qiniuRegionDropdownRef} className="relative flex-1 min-w-0">
                                        <button
                                            type="button"
                                            onClick={() => setShowQiniuRegionDropdown((v) => !v)}
                                            className={`${inp} w-full flex items-center justify-between gap-2 text-left`}
                                        >
                                            <span className="truncate min-w-0">
                                                {QINIU_REGION_OPTIONS.find(
                                                    (opt) => opt.value === (mediaHostingOss.endpoint || 'z2'),
                                                )?.label ?? tUi("华南-广东（z2）")}
                                            </span>
                                            <ChevronDown
                                                size={14}
                                                className={`shrink-0 opacity-60 transition-transform ${
                                                    showQiniuRegionDropdown ? 'rotate-180' : ''
                                                }`}
                                            />
                                        </button>
                                        {showQiniuRegionDropdown ? (
                                            <div className={`${dropdown} left-0 right-0 top-full z-[130] max-h-48 shadow-lg`}>
                                                {QINIU_REGION_OPTIONS.map((opt) => {
                                                    const selected = (mediaHostingOss.endpoint || 'z2') === opt.value;
                                                    return (
                                                        <button
                                                            key={opt.value}
                                                            type="button"
                                                            onMouseDown={(e) => e.preventDefault()}
                                                            onClick={() => {
                                                                updateMediaHostingOss({ endpoint: opt.value });
                                                                setShowQiniuRegionDropdown(false);
                                                            }}
                                                            className={`sketch-dropdown-item flex items-center justify-between gap-2 ${
                                                                selected
                                                                    ? isDark
                                                                        ? 'bg-zinc-800/90 text-zinc-100'
                                                                        : 'bg-zinc-100 text-zinc-900'
                                                                    : ''
                                                            }`}
                                                        >
                                                            <span>{tUi(opt.label)}</span>
                                                            {selected ? <Check size={12} className="shrink-0 opacity-80" /> : null}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        ) : null}
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>{tUi("外链域名")}</label>
                                    <div className="flex-1 relative">
                                        <input
                                            type={showQiniuDomain ? 'text' : 'password'}
                                            value={mediaHostingOss.qiniuDomain ?? ''}
                                            onChange={(e) => updateMediaHostingOss({ qiniuDomain: e.target.value })}
                                            onBlur={(e) => {
                                                const normalized = normalizeQiniuDomain(e.target.value);
                                                if (normalized !== String(e.target.value || '').trim()) {
                                                    updateMediaHostingOss({ qiniuDomain: normalized });
                                                }
                                            }}
                                            placeholder={tUi("CDN 测试域名，如 th1b3suy7.hn-bkt.clouddn.com")}
                                            className={`${inp} w-full pr-8`}
                                            autoComplete="off"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowQiniuDomain((v) => {
                                                    const next = !v;
                                                    setMediaHostingDomainHidden(!next);
                                                    return next;
                                                });
                                            }}
                                            className={`${iconBtn} right-2`}
                                            title={showQiniuDomain ? tUi("隐藏外链域名") : tUi("显示外链域名")}
                                        >
                                            {showQiniuDomain ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                                {getQiniuDomainConfigWarning(mediaHostingOss.qiniuDomain) ? (
                                    <p className={`${hint} ${isDark ? 'text-amber-300/90' : 'text-amber-700'}`}>
                                        {getQiniuDomainConfigWarning(mediaHostingOss.qiniuDomain)}
                                    </p>
                                ) : null}
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>Access Key</label>
                                    <input type="text" value={mediaHostingOss.accessKeyId} onChange={(e) => updateMediaHostingOss({ accessKeyId: e.target.value })} placeholder={tUi("个人中心 → 密钥管理")} className={`${inp} flex-1`} />
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>Secret Key</label>
                                    <div className="flex-1 relative">
                                        <input type={showMediaHostingOssSecret ? 'text' : 'password'} value={mediaHostingOss.accessKeySecret} onChange={(e) => updateMediaHostingOss({ accessKeySecret: e.target.value })} className={`${inp} w-full pr-8`} />
                                        <button type="button" onClick={() => setShowMediaHostingOssSecret((v) => !v)} className={`${iconBtn} right-2`}>
                                            {showMediaHostingOssSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                            </div>
                            ) : (mediaHostingOss.provider || 'aliyun-oss') === 'pos' ? (
                            <div className="space-y-2">
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>Bucket</label>
                                    <div className="flex-1 relative">
                                        <input
                                            type={showPosBucket ? 'text' : 'password'}
                                            value={mediaHostingOss.bucket}
                                            onChange={(e) => updateMediaHostingOss({ bucket: e.target.value })}
                                            placeholder={tUi("存储桶名称")}
                                            className={`${inp} w-full pr-8`}
                                            autoComplete="off"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPosBucket((v) => !v)}
                                            className={`${iconBtn} right-2`}
                                            title={showPosBucket ? tUi("隐藏 Bucket") : tUi("显示 Bucket")}
                                        >
                                            {showPosBucket ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>Endpoint</label>
                                    <div className="flex-1 relative">
                                        <input
                                            type={showPosEndpoint ? 'text' : 'password'}
                                            value={mediaHostingOss.endpoint}
                                            onChange={(e) => updateMediaHostingOss({ endpoint: e.target.value })}
                                            className={`${inp} w-full pr-8`}
                                            autoComplete="off"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPosEndpoint((v) => !v)}
                                            className={`${iconBtn} right-2`}
                                            title={showPosEndpoint ? tUi("隐藏 Endpoint") : tUi("显示 Endpoint")}
                                        >
                                            {showPosEndpoint ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>Region</label>
                                    <input type="text" value="auto" readOnly className={`${inp} flex-1`} />
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>Access Key</label>
                                    <div className="flex-1 relative">
                                        <input
                                            type={showPosAccessKey ? 'text' : 'password'}
                                            value={mediaHostingOss.accessKeyId}
                                            onChange={(e) => updateMediaHostingOss({ accessKeyId: e.target.value })}
                                            placeholder={tUi("Access Key")}
                                            className={`${inp} w-full pr-8`}
                                            autoComplete="off"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPosAccessKey((v) => !v)}
                                            className={`${iconBtn} right-2`}
                                            title={showPosAccessKey ? tUi("隐藏 Access Key") : tUi("显示 Access Key")}
                                        >
                                            {showPosAccessKey ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>Secret Key</label>
                                    <div className="flex-1 relative">
                                        <input type={showMediaHostingOssSecret ? 'text' : 'password'} value={mediaHostingOss.accessKeySecret} onChange={(e) => updateMediaHostingOss({ accessKeySecret: e.target.value })} placeholder={tUi("Secret Key")} className={`${inp} w-full pr-8`} autoComplete="off" />
                                        <button type="button" onClick={() => setShowMediaHostingOssSecret((v) => !v)} className={`${iconBtn} right-2`}>
                                            {showMediaHostingOssSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                                <p className={`${hint}`}>{tUi("路径式 S3（Region 固定 auto）。桶是私有的，上传链接带 7 天签名，再次打开画布时用当前密钥续签。")}</p>
                            </div>
                            ) : (
                            <div className="space-y-2">
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>Bucket</label>
                                    <div className="flex-1 relative">
                                        <input
                                            type={showMediaHostingBucket ? 'text' : 'password'}
                                            value={mediaHostingOss.bucket}
                                            onChange={(e) => updateMediaHostingOss({ bucket: e.target.value })}
                                            placeholder={tUi("填写 Bucket 名称")}
                                            className={`${inp} w-full pr-8`}
                                            autoComplete="off"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setShowMediaHostingBucket((v) => {
                                                    const next = !v;
                                                    setMediaHostingBucketHidden(!next);
                                                    return next;
                                                });
                                            }}
                                            className={`${iconBtn} right-2`}
                                            title={showMediaHostingBucket ? tUi("隐藏 Bucket") : tUi("显示 Bucket")}
                                        >
                                            {showMediaHostingBucket ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>Endpoint</label>
                                    <input type="text" value={mediaHostingOss.endpoint} onChange={(e) => updateMediaHostingOss({ endpoint: e.target.value })} placeholder={tUi("如 oss-cn-beijing.aliyuncs.com")} className={`${inp} flex-1`} />
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>AK ID</label>
                                    <input type="text" value={mediaHostingOss.accessKeyId} onChange={(e) => updateMediaHostingOss({ accessKeyId: e.target.value })} className={`${inp} flex-1`} />
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>AK Secret</label>
                                    <div className="flex-1 relative">
                                        <input type={showMediaHostingOssSecret ? 'text' : 'password'} value={mediaHostingOss.accessKeySecret} onChange={(e) => updateMediaHostingOss({ accessKeySecret: e.target.value })} className={`${inp} w-full pr-8`} />
                                        <button type="button" onClick={() => setShowMediaHostingOssSecret((v) => !v)} className={`${iconBtn} right-2`}>
                                            {showMediaHostingOssSecret ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                            </div>
                            )}
                            <div className="canvas-tool-actions">
                                {mediaHostingTestMessage ? (
                                    <span
                                        className={`text-[10px] whitespace-pre-wrap break-all max-w-full ${
                                            mediaHostingTestResult === 'success' ? 'text-green-500' : 'text-red-500'
                                        }`}
                                    >
                                        {mediaHostingTestMessage}
                                    </span>
                                ) : null}
                                <button
                                    type="button"
                                    onClick={() => void handleTestMediaHosting()}
                                    disabled={mediaHostingTesting || !isMediaHostingConfigured(mediaHostingOss)}
                                    className={`sketch-test-btn${isDark ? ' sketch-test-btn-dark' : ''}${
                                        mediaHostingTesting
                                            ? ''
                                            : mediaHostingTestResult === 'success'
                                              ? ' sketch-test-btn-success'
                                              : mediaHostingTestResult === 'error'
                                                ? ' sketch-test-btn-error'
                                                : ''
                                    }`}
                                    title={
                                        isTauriEnvironment()
                                            ? tUi("向{0}上传 1×1 测试图", getMediaHostingProviderDisplayName(getMediaHostingProvider(mediaHostingOss)))
                                            : tUi("测试上传需在桌面端运行")
                                    }
                                >
                                    {mediaHostingTesting ? (
                                        <>
                                            <Loader2 size={10} className="animate-spin" />{tUi(" 测试中...")}</>
                                    ) : mediaHostingTestResult === 'success' ? (
                                        <>
                                            <Check size={10} />{tUi(" 上传成功")}</>
                                    ) : mediaHostingTestResult === 'error' ? (
                                        <>
                                            <X size={10} />{tUi(" 上传失败")}</>
                                    ) : (
                                        tUi("测试上传")
                                    )}
                                </button>
                            </div>
                        </div>
                    )}

                    {featurePage === 'pet' && (
                        <React.Suspense fallback={null}>
                            <LazyDesktopPetToolCard isDark={isDark} />
                        </React.Suspense>
                    )}
                    {featurePage === 'jimeng' && <JimengCliToolCard isDark={isDark} layout="sheet" />}
                    {featurePage === 'codex' && <CodexLocalBridgeToolCard isDark={isDark} />}
                    {featurePage === 'openai' && <OpenAiBillingToolCard isDark={isDark} />}
                    {featurePage === 'google' && <GoogleBillingToolCard isDark={isDark} />}
                    {featurePage === 'cache' && <WebviewCacheCleanupToolCard />}

                    {featurePage === 'superRes' && onSetJimengSuperResUrl && onSetJimengSuperResApiKey && (
                        <div className="canvas-tool-sheet">
                            <SettingsPreferenceRow
                                title={tUi("凭证格式")}
                                description={tUi("官方火山 API 使用 Access Key ID 与 Secret Access Key，按 AccessKeyId:SecretAccessKey 写入全局或本工具 API Key。")}
                            />
                            {isElectronNativeShell() && (
                                <SettingsPreferenceRow
                                    title={tUi("桌面转发")}
                                    description={tUi("桌面版已内置转发，填写官方地址即可，无需单独启动代理。")}
                                />
                            )}
                            <div className="space-y-2">
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>
                                        BASE URL
                                    </label>
                                    <input
                                        type="text"
                                        value={jimengSuperResUrlDraft}
                                        onChange={(e) => setJimengSuperResUrlDraft(e.target.value)}
                                        onBlur={() => flushJimengSuperResUrlDraft()}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') flushJimengSuperResUrlDraft();
                                        }}
                                        placeholder={JIMENG_SUPER_RES_OFFICIAL_URL}
                                        className={`${inp} flex-1`}
                                    />
                                </div>
                                <div className="flex items-center gap-3">
                                    <label className={`${fieldLabel}`}>
                                        API KEY
                                    </label>
                                    <div className="flex-1 relative">
                                        <input
                                            type={showJimengSuperResApiKey ? 'text' : 'password'}
                                            value={jimengSuperResApiKeyDraft}
                                            onChange={(e) => setJimengSuperResApiKeyDraft(e.target.value)}
                                            onBlur={() => flushJimengSuperResApiKeyDraft()}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') flushJimengSuperResApiKeyDraft();
                                            }}
                                            placeholder={tUi("填写 AK:SK 或普通 API Key")}
                                            className={`${inp} w-full pr-8`}
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowJimengSuperResApiKey(v => !v)}
                                            className={`${iconBtn} right-2`}
                                            title={showJimengSuperResApiKey ? tUi("隐藏") : tUi("显示")}
                                        >
                                            {showJimengSuperResApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                                        </button>
                                    </div>
                                </div>
                            </div>
                            {/* ???? */}
                            {onTestJimengSuperResConnection && (
                                <div className="canvas-tool-actions">
                                    {jimengSuperResTestMessage && (
                                        <span className={`text-[10px] ${jimengSuperResTestResult === 'success' ? 'text-green-500' : 'text-red-500'}`}>
                                            {jimengSuperResTestMessage}
                                        </span>
                                    )}
                                    <button
                                        onClick={handleTestJimengSuperRes}
                                        disabled={jimengSuperResTesting}
                                        className={`sketch-test-btn${testBtnDark}${
                                            jimengSuperResTesting
                                                ? ''
                                                : jimengSuperResTestResult === 'success'
                                                    ? ' sketch-test-btn-success'
                                                    : jimengSuperResTestResult === 'error'
                                                        ? ' sketch-test-btn-error'
                                                        : ''
                                        }`}
                                    >
                                        {jimengSuperResTesting ? (
                                            <>
                                                <Loader2 size={10} className="animate-spin" /> {tUi("测试中...")}
                                            </>
                                        ) : jimengSuperResTestResult === 'success' ? (
                                            <>
                                                <Check size={10} /> {tUi("连接成功")}
                                            </>
                                        ) : jimengSuperResTestResult === 'error' ? (
                                            <>
                                                <X size={10} /> {tUi("连接失败")}
                                            </>
                                        ) : (
                                            tUi("测试连接")
                                        )}
                                    </button>
                                </div>
                            )}
                        </div>
                    )}

                    {/* ?? BASE URL?? Tool ?????? */}
                                    </>,
                toolHost,
            ) : null}
            {activeTab === 'Network' ? <NetworkSettings agentModel={agentModel} agentGroup={agentGroup} /> : activeTab === 'Language' ? <LanguageSettings /> : activeTab === 'ApiAccess' ? <React.Suspense fallback={<div className="settings-pref-desc">{tUi("加载 API 接入…")}</div>}><LazyApiAccessPane isDark={isDark} /></React.Suspense> : activeTab === 'Privacy' ? <PrivacySettings /> : activeTab === 'Canvas' ? <CanvasFeatureSettingsSlot /> : activeTab === 'Directories' ? (
                <React.Suspense fallback={<div className="settings-pref-desc">{tUi("加载存储设置…")}</div>}>
                    <LazyDirectorySettingsPane isDark={isDark} history={history} active={isOpen} />
                </React.Suspense>
            ) : (
            <div className="space-y-5 settings-model-config">
                    <>
                    <div className="settings-global-card">
                    {onSetGlobalBaseUrl && (
                        <div className="settings-model-global-field settings-global-row-group">
                            <div className="settings-global-row">
                            <label className={`block ${sectionLabel}`}>
                                {tUi("全局地址")}
                            </label>
                            <div className="settings-global-row-control">
                            <SettingsFieldDropdown className="relative flex-1 min-w-0">
                                {(showGlobalBaseUrlOptions, setShowGlobalBaseUrlOptions) => <>
                                <input
                                    type={showGlobalBaseUrl ? 'text' : 'password'}
                                    autoComplete="off"
                                    spellCheck={false}
                                    aria-label={tUi("全局地址")}
                                    value={globalBaseUrlDraft}
                                    onChange={(e) => {
                                        setGlobalBaseUrlApplyResult('idle');
                                        setGlobalBaseUrlDraft(e.target.value);
                                    }}
                                    aria-invalid={globalBaseUrlApplyResult === 'error' || undefined}
                                    onBlur={() => {
                                        flushGlobalBaseUrlDraft();
                                        addGlobalBaseUrlOption(globalBaseUrlDraft);
                                    }}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                            e.preventDefault();
                                            if (applyGlobalBaseUrl(globalBaseUrlDraft)) setShowGlobalBaseUrlOptions(false);
                                        }
                                    }}
                                    placeholder={showGlobalBaseUrl ? 'https://ai.comfly.chat/' : '••••••••'}
                                    className={`${inpBlock} pr-16`}
                                />
                                <button
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    aria-expanded={showGlobalBaseUrlOptions}
                                    onClick={() => setShowGlobalBaseUrlOptions((v) => !v)}
                                    className={`${iconBtn} right-8`}
                                    title={tUi("选择常用 BASE URL")}
                                >
                                    <ChevronDown size={14} />
                                </button>
                                <button
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => setShowGlobalBaseUrl((v) => !v)}
                                    className={`${iconBtn} right-2`}
                                    title={showGlobalBaseUrl ? tUi("隐藏") : tUi("显示")}
                                    aria-label={`${showGlobalBaseUrl ? tUi("隐藏") : tUi("显示")} ${tUi("全局地址")}`}
                                    aria-pressed={showGlobalBaseUrl}
                                >
                                    {showGlobalBaseUrl ? <EyeOff size={14} /> : <Eye size={14} />}
                                </button>
                                {showGlobalBaseUrlOptions && (
                                    <div
                                        className={`${dropdown} max-h-56`}
                                    >
                                        {globalBaseUrlOptions.length === 0 ? (
                                            <div className="settings-dropdown-empty">
                                                {tUi("暂无常用 BASE URL")}
                                            </div>
                                        ) : (
                                            globalBaseUrlOptions.map((url) => {
                                                const isSelected = (globalBaseUrl || '').trim() === url;
                                                return (
                                                    <div
                                                        key={url}
                                                        className={`settings-dropdown-row${isSelected ? ' is-selected' : ''}`}
                                                    >
                                                        <button
                                                            type="button"
                                                            onMouseDown={(e) => e.preventDefault()}
                                                            onClick={() => {
                                                                if (applyGlobalBaseUrl(url)) setShowGlobalBaseUrlOptions(false);
                                                            }}
                                                            className="settings-dropdown-row-main"
                                                            title={showGlobalBaseUrl ? url : maskBaseUrl(url)}
                                                        >
                                                            <span className="truncate settings-mono-value">{showGlobalBaseUrl ? url : maskBaseUrl(url)}</span>
                                                            <span className="settings-dropdown-check" aria-hidden>
                                                                {isSelected ? <Check size={12} /> : null}
                                                            </span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onMouseDown={(e) => e.preventDefault()}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                removeGlobalBaseUrlOption(url);
                                                            }}
                                                            className="settings-dropdown-remove"
                                                            title={tUi("从列表中删除")}
                                                            aria-label={tUi("从列表中删除")}
                                                        >
                                                            <X size={12} />
                                                        </button>
                                                    </div>
                                                );
                                            })
                                        )}
                                    </div>
                                )}
                                </>}
                            </SettingsFieldDropdown>
                            {onApplyGlobalBaseUrlFromPicker && (
                                <button
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => applyGlobalBaseUrl(globalBaseUrlDraft)}
                                    className={`sketch-button sketch-button-muted settings-global-apply-btn shrink-0${btnDark}`}
                                    title={tUi("将当前地址同步到支持全局地址的模型，独立接口保留原配置")}
                                >
                                    {tUi("应用到全局")}
                                </button>
                            )}
                            </div>
                            </div>
                            {globalBaseUrlApplyResult !== 'idle' && (
                                <p role={globalBaseUrlApplyResult === 'error' ? 'alert' : 'status'} className={`settings-global-feedback ${globalBaseUrlApplyResult === 'error' ? 'text-red-500' : isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                    {globalBaseUrlApplyResult === 'error' ? tUi("请输入有效的 HTTP/HTTPS 接口地址，不包含密钥或查询参数") : tUi("已应用到支持全局地址的模型")}
                                </p>
                            )}
                        </div>
                    )}
                    
                    {/* ?? API Key?? Tool ?????? */}
                    <div className="settings-model-global-field settings-global-row-group">
                        <div className="settings-global-row">
                        <label className={`block ${sectionLabel}`}>
                            {tUi("全局默认Key")}
                        </label>
                        <div className="settings-global-row-control settings-global-row-control--full">
                        <SettingsFieldDropdown className="relative flex-1 min-w-0">
                            {(showGlobalApiKeyOptions, setShowGlobalApiKeyOptions) => <>
                            <input
                                type={showGlobalApiKey ? 'text' : 'password'}
                                value={globalApiKeyDraft}
                                onChange={(e) => setGlobalApiKeyDraft(e.target.value)}
                                onBlur={() => {
                                    flushGlobalApiKeyDraft();
                                    saveCurrentGlobalApiKey(globalApiKeyDraft);
                                }}
                                placeholder="sk-..."
                                className={`${inpBlock} pr-16`}
                            />
                            <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                aria-expanded={showGlobalApiKeyOptions}
                                onClick={() => setShowGlobalApiKeyOptions(v => !v)}
                                className={`${iconBtn} right-8`}
                                title={tUi("选择常用 API KEY")}
                            >
                                <ChevronDown size={14} />
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowGlobalApiKey(v => !v)}
                                className={`${iconBtn} right-2`}
                                title={showGlobalApiKey ? tUi("隐藏") : tUi("显示")}
                            >
                                {showGlobalApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                            </button>
                            {showGlobalApiKeyOptions && (
                                <div
                                    className={`${dropdown} max-h-60`}
                                >
                                    {savedApiKeysForPicker.length === 0 ? (
                                        <div className="settings-dropdown-empty">{tUi("暂无常用 API KEY")}</div>
                                    ) : (
                                        savedApiKeysForPicker.map((item) => {
                                            const isSelected = Boolean((globalApiKey || '').trim()) && item.key === globalApiKey;
                                            return (
                                            <div
                                                key={item.id}
                                                className={`settings-dropdown-row${isSelected ? ' is-selected' : ''}`}
                                            >
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        cancelGlobalApiKeyDraft();
                                                        onSetGlobalApiKey(item.key);
                                                        const preset = allKeyTagPresets.find(
                                                            (p) => p.label === item.label && p.color === item.color
                                                        );
                                                        if (preset) setSelectedKeyTagPresetId(preset.id);
                                                        setShowGlobalApiKeyOptions(false);
                                                    }}
                                                    className="settings-dropdown-row-main"
                                                >
                                                    <span className="flex items-center gap-2 min-w-0">
                                                        <span
                                                            className="settings-key-tag-badge shrink-0"
                                                            style={{ ['--tag-color' as string]: item.color } as React.CSSProperties}
                                                        >
                                                            {item.label}
                                                        </span>
                                                        <span className="truncate settings-mono-value">{maskApiKey(item.key)}</span>
                                                    </span>
                                                    <span className="settings-dropdown-check" aria-hidden>
                                                        {isSelected ? <Check size={12} /> : null}
                                                    </span>
                                                </button>
                                                <button
                                                    type="button"
                                                    className="settings-dropdown-delete"
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        handleDeleteSavedApiKey(item);
                                                    }}
                                                >
                                                    {tUi("删除")}
                                                </button>
                                            </div>
                                            );
                                        })
                                    )}
                                </div>
                            )}
                            </>}
                        </SettingsFieldDropdown>
                        </div>
                        </div>
                        <div className="settings-global-row settings-global-row--tags">
                        <label className={`block ${sectionLabel}`}>
                            {tUi("密钥标签")}
                        </label>
                        <div
                            className="settings-model-key-actions flex items-center gap-2 min-w-0 w-full"
                            title={tUi("为当前全局 KEY 选择或保存标签")}
                        >
                            <div ref={keyTagPresetDropdownRef} className={`settings-key-tag-dropdown relative min-w-[8rem] flex-[2.2]${showKeyTagPresetDropdown ? ' is-open' : ''}`}>
                                {(() => {
                                    const selectedPreset =
                                        allKeyTagPresets.find((p) => p.id === selectedKeyTagPresetId) || KEY_TAG_PRESETS[0];
                                    return (
                                        <button
                                            type="button"
                                            onClick={() => setShowKeyTagPresetDropdown((v) => !v)}
                                            aria-expanded={showKeyTagPresetDropdown}
                                            className={`w-full relative flex items-center justify-center ${inp}`}
                                        >
                                            <span className="truncate text-left text-xs pr-5">
                                                {selectedPreset.label}
                                            </span>
                                            <ChevronDown
                                                size={13}
                                                className="absolute right-2 top-1/2 -translate-y-1/2 shrink-0 opacity-60 pointer-events-none"
                                            />
                                        </button>
                                    );
                                })()}
                                {showKeyTagPresetDropdown ? (
                                    <div
                                        className={`${
                                            isDark ? 'sketch-dropdown sketch-dropdown-dark' : 'sketch-dropdown'
                                        } left-0 right-0 top-full z-[130] max-h-56 sketch-scrollbar-hidden`}
                                    >
                                        <div className="settings-dropdown-heading">
                                            {tUi("常用标签")}
                                        </div>
                                        {KEY_TAG_PRESETS.map((preset) => {
                                            const isSel = selectedKeyTagPresetId === preset.id;
                                            return (
                                            <button
                                                key={preset.id}
                                                type="button"
                                                onClick={() => {
                                                    setSelectedKeyTagPresetId(preset.id);
                                                    setShowKeyTagPresetDropdown(false);
                                                }}
                                                className={`sketch-dropdown-item settings-dropdown-preset-item${isSel ? ' is-selected' : ''}`}
                                            >
                                                <span
                                                    className="settings-key-tag-badge max-w-full truncate shrink-0"
                                                    style={{ ['--tag-color' as string]: preset.color } as React.CSSProperties}
                                                >
                                                    {preset.label}
                                                </span>
                                                <span className="settings-dropdown-check" aria-hidden>
                                                    {isSel ? <Check size={12} /> : null}
                                                </span>
                                            </button>
                                            );
                                        })}
                                        {customKeyTagPresets.length > 0 ? (
                                            <>
                                                <div className="settings-dropdown-separator" />
                                                <div className="settings-dropdown-heading">
                                                    {tUi("自定义标签")}
                                                </div>
                                                {customKeyTagPresets.map((p) => {
                                                    const isSel = selectedKeyTagPresetId === p.id;
                                                    return (
                                                    <div
                                                        key={p.id}
                                                        className={`settings-dropdown-row${isSel ? ' is-selected' : ''}`}
                                                    >
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setSelectedKeyTagPresetId(p.id);
                                                                setShowKeyTagPresetDropdown(false);
                                                            }}
                                                            className="settings-dropdown-row-main"
                                                        >
                                                            <span
                                                                className="settings-key-tag-badge max-w-full truncate shrink-0"
                                                                style={{ ['--tag-color' as string]: p.color } as React.CSSProperties}
                                                            >
                                                                {p.label}
                                                            </span>
                                                            <span className="settings-dropdown-check" aria-hidden>
                                                                {isSel ? <Check size={12} /> : null}
                                                            </span>
                                                        </button>
                                                        <button
                                                            type="button"
                                                            title={tUi("删除标签")}
                                                            aria-label={tUi("删除标签")}
                                                            className="settings-dropdown-remove"
                                                            onMouseDown={(e) => e.preventDefault()}
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                handleRemoveCustomKeyTag(p.id);
                                                            }}
                                                        >
                                                            <X size={12} strokeWidth={2} />
                                                        </button>
                                                    </div>
                                                    );
                                                })}
                                            </>
                                        ) : null}
                                    </div>
                                ) : null}
                            </div>
                            <input
                                type="text"
                                value={newCustomKeyTagName}
                                onChange={(e) => setNewCustomKeyTagName(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleAddCustomKeyTag();
                                    }
                                }}
                                maxLength={32}
                                placeholder={tUi("自定义标签")}
                                title={tUi("给当前 API Key 添加自定义标签")}
                                className={`min-w-[6rem] !flex-[1.6] ${inp}`}
                            />
                            <button
                                type="button"
                                onClick={handleAddCustomKeyTag}
                                className={`settings-key-action-btn shrink-0 flex-none cursor-pointer px-3 ${inp}`}
                                title={tUi("添加自定义标签")}
                            >
                                {tUi("添加")}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    flushGlobalApiKeyDraft();
                                    saveCurrentGlobalApiKey(globalApiKeyDraft);
                                }}
                                className={`settings-key-action-btn is-primary shrink-0 flex-none cursor-pointer px-3 ${inp}`}
                            >
                                {tUi("保存Key")}
                            </button>
                        </div>
                        </div>
                    </div>
                    </div>

                    {(modelVendors.length > 0 || customTemplates.length > 0) && (
                    <div className="settings-vendor-bar">
                        {(() => {
                            const renderChipSet = (dup: boolean) => (
                                <div className="settings-vendor-chips-set" aria-hidden={dup || undefined}>
                                    {modelVendors.map((vendor) => (
                                        <button
                                            key={vendor.id}
                                            type="button"
                                            role={dup ? undefined : 'tab'}
                                            tabIndex={dup ? -1 : undefined}
                                            aria-selected={dup ? undefined : selectedVendorId === vendor.id}
                                            className={`settings-vendor-chip${selectedVendorId === vendor.id ? ' is-active' : ''}`}
                                            onClick={() => setSelectedVendorId((current) => (current === vendor.id ? null : vendor.id))}
                                        >
                                            {vendor.logoUrl ? <SettingsVendorMark url={vendor.logoUrl} isDark={isDark} size={16} /> : null}
                                            <span>{vendor.name}</span>
                                        </button>
                                    ))}
                                    <button
                                        type="button"
                                        role={dup ? undefined : 'tab'}
                                        tabIndex={dup ? -1 : undefined}
                                        aria-selected={dup ? undefined : selectedVendorId === 'official'}
                                        className={`settings-vendor-chip${selectedVendorId === 'official' ? ' is-active' : ''}`}
                                        onClick={() => setSelectedVendorId((current) => (current === 'official' ? null : 'official'))}
                                    >
                                        <span>{tUi("官渠")}</span>
                                    </button>
                                </div>
                            );
                            return (
                                <div
                                    className="settings-vendor-chips"
                                    role="tablist"
                                    aria-label={tUi("厂商")}
                                    ref={vendorChipsWheelRef}
                                >
                                    {renderChipSet(false)}
                                    {vendorChipsLoop ? renderChipSet(true) : null}
                                </div>
                            );
                        })()}
                        <div className="settings-vendor-actions">
                        {customTemplates.length > 0 && (
                        <button
                            onClick={() => setActiveTab('ApiAccess')}
                            className={`sketch-button sketch-button-primary shrink-0 flex items-center gap-1${btnDark}`}
                        >
                            <Plus size={14} />
                            {tUi("管理 API 接入")}</button>
                        )}
                        </div>
                    </div>
                    )}

                    {/* ?????? Tool ???? */}
                    <div ref={modelListRef} className="space-y-4">
                        <SettingsModelFilterBar
                            isDark={isDark}
                            checkboxClassName={checkbox}
                            showHiddenModelsInGenNodes={showHiddenModelsInGenNodes}
                            onSetShowHiddenModelsInGenNodes={onSetShowHiddenModelsInGenNodes}
                            uncommonModelCount={uncommonModelCount}
                            onClearUncommonModels={onClearUncommonModels}
                            searchQuery={modelSearchQuery}
                            onSearchQueryChange={setModelSearchQuery}
                            channelOptions={modelChannelOptions}
                            channelValue={modelChannelValue}
                            onChannelChange={handleModelChannelChange}
                        />
                        {activeTab === 'Chat' && selectedChannelId === 'antigravity' ? (
                            <AntigravityModelList isDark={isDark} models={ANTIGRAVITY_MODELS.filter(model =>
                                (!selectedVendorId || resolveSettingsModelVendor(model, 'Chat', isDark).id === selectedVendorId) &&
                                model.provider.toLowerCase().includes(modelSearchQuery.trim().toLowerCase()))} />
                        ) : visibleCurrentConfigs.length === 0 ? (
                            <div className={`text-center py-8 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                <p className="text-sm">{tUi("暂无")} {SETTINGS_PAGE_TITLES[activeTab]} {tUi("类型模型")}</p>
                            </div>
                        ) : displayedCurrentConfigs.length === 0 ? (
                            <div className={`text-center py-8 ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                <p className="text-sm">{!modelSearchQuery.trim() && (selectedVendorId === 'official' || (selectedChannelId && selectedChannelId !== 'all'))
                                    ? tUi("暂无官渠模型")
                                    : <>{tUi("没有匹配「")}{modelSearchQuery.trim()}{tUi("」的模型")}</>}</p>
                            </div>
                        ) : (
                            displayedCurrentConfigs.slice(0, modelCardLimit).map((config) => (
                            <div
                                key={config.id}
                                className={`${sectionCard} settings-model-card p-4`}
                            >
                                {null}
                                {/* ???? */}
                                <div className="settings-model-card-header flex items-center justify-between mb-3">
                                    <div className="flex items-center gap-2">
                                        {isSettingsModelTab(activeTab) && (() => {
                                            const vendor = resolveSettingsModelVendor(config, activeTab, isDark);
                                            return vendor.logoUrl ? (
                                                <span className="settings-model-vendor-badge" aria-hidden>
                                                    <SettingsVendorMark url={vendor.logoUrl} isDark={isDark} size={14} />
                                                </span>
                                            ) : null;
                                        })()}
                                        <span className={`sketch-section-title text-sm ${titleText}`}>
                                            {getModelProviderDisplayLabel(config.provider)}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {canCopyModelTemplate(config) && config.isCustom && (
                                            <button type="button" className={`text-xs ${isDark ? 'text-zinc-400 hover:text-zinc-100' : 'text-zinc-500 hover:text-zinc-900'}`}
                                                onClick={() => setCustomModelDraft({ config, editing: true })}>
                                                {tUi("编辑自定义模型")}
                                            </button>
                                        )}
                                        {onSetModelHiddenInList && isModelHiddenInList && (
                                            <label
                                                className={`settings-model-uncommon-toggle flex items-center gap-1 cursor-pointer select-none ${
                                                    isDark ? 'text-zinc-400' : 'text-zinc-500'
                                                }`}
                                                title={tUi("勾选后标记为不常用，不在画布各处的模型下拉列表中显示")}
                                                onMouseDown={(e) => e.stopPropagation()}
                                            >
                                                <input
                                                    type="checkbox"
                                                    className={checkbox}
                                                    checked={isModelHiddenInList(config.id)}
                                                    onChange={(e) =>
                                                        onSetModelHiddenInList(config.id, e.target.checked)
                                                    }
                                                />
                                                <span className="text-[10px]">{tUi("不常用")}</span>
                                            </label>
                                        )}
                                        {config.isCustom && (
                                            <button
                                                onClick={() => onUpdateConfigs(apiConfigs.filter(c => c.id !== config.id))}
                                                aria-label={tUi("删除自定义模型 {0}", config.provider)}
                                                className={`p-1 rounded ${isDark ? 'text-zinc-500 hover:text-red-400' : 'text-zinc-400 hover:text-red-500'}`}
                                            >
                                                <X size={14} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                                
                                {/* ?????? */}
                                <div className="settings-model-fields space-y-2">
                                    <div className="settings-model-field-row flex items-center gap-3">
                                        <label className={`${fieldLabel}`}>
                                            Model ID
                                        </label>
                                        <SettingsFieldDropdown className="flex-1 relative" data-model-id-dropdown-id={config.id}>
                                            {(showModelIdOptions, setShowModelIdOptions) => <>
                                            {(() => {
                                                const modelNameDraftKey = `${config.id}:modelName`;
                                                const modelNameDraft = pendingFieldValues[modelNameDraftKey] ?? config.modelName;
                                                return (
                                            <input
                                                type="text"
                                                value={modelNameDraft}
                                                onChange={(e) => {
                                                    const v = e.target.value;
                                                    scheduleFieldCommit(modelNameDraftKey, v, () =>
                                                        onUpdateConfig(config.id, { modelName: v }),
                                                    );
                                                }}
                                                onBlur={() => {
                                                    const finalValue = pendingFieldValues[modelNameDraftKey] ?? config.modelName;
                                                    flushFieldCommit(modelNameDraftKey, () =>
                                                        onUpdateConfig(config.id, { modelName: finalValue }),
                                                    );
                                                    addModelIdToHistory(config.id, finalValue);
                                                }}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        const finalValue = pendingFieldValues[modelNameDraftKey] ?? config.modelName;
                                                        flushFieldCommit(modelNameDraftKey, () =>
                                                            onUpdateConfig(config.id, { modelName: finalValue }),
                                                        );
                                                        addModelIdToHistory(config.id, finalValue);
                                                        setShowModelIdOptions(false);
                                                    }
                                                }}
                                                placeholder={tUi("模型 ID…")}
                                                className={`${inp} w-full pr-10`}
                                            />
                                                );
                                            })()}
                                            <button
                                                type="button"
                                                onMouseDown={(e) => e.preventDefault()}
                                                aria-expanded={showModelIdOptions}
                                                onClick={() => setShowModelIdOptions((value) => !value)}
                                                className={`${iconBtn} right-2`}
                                                title={tUi("选择已保存的 MODEL ID")}
                                            >
                                                <ChevronDown size={14} />
                                            </button>
                                            {showModelIdOptions && (
                                                <div
                                                    className={`${dropdown} max-h-52`}
                                                >
                                                    {buildModelIdOptionList(config.id, config.modelName).length === 0 ? (
                                                        <div className={`px-3 py-2 text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                                                            {tUi("暂无保存的 MODEL ID")}
                                                        </div>
                                                    ) : (
                                                        buildModelIdOptionList(config.id, config.modelName).map((mid) => {
                                                            const isSel = (config.modelName || '').trim() === mid;
                                                            return (
                                                                <button
                                                                    key={mid}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        cancelFieldCommit(`${config.id}:modelName`);
                                                                        onUpdateConfig(config.id, { modelName: mid });
                                                                        addModelIdToHistory(config.id, mid);
                                                                        setShowModelIdOptions(false);
                                                                    }}
                                                                    className="sketch-dropdown-item flex items-center justify-between"
                                                                    title={mid}
                                                                >
                                                                    <span className="truncate">{mid}</span>
                                                                    {isSel ? <Check size={12} className="shrink-0 ml-2" /> : null}
                                                                </button>
                                                            );
                                                        })
                                                    )}
                                                </div>
                                            )}
                                            </>}
                                        </SettingsFieldDropdown>
                                    </div>
                                    <div className="settings-model-field-row flex items-center gap-3">
                                        <label className={`${fieldLabel}`}>
                                            API Key
                                        </label>
                                        <SettingsFieldDropdown className="flex-1 relative" data-model-api-key-dropdown-id={config.id}>
                                            {(showModelApiKeyOptions, setShowModelApiKeyOptions) => <>
                                            {(() => {
                                                const displayKey = resolveModelConfigApiKey(config, globalApiKey);
                                                const keyMeta = getSavedApiKeyMeta(displayKey);
                                                const modelKeyDraftKey = `${config.id}:key`;
                                                const keyValue = pendingFieldValues[modelKeyDraftKey] ?? (() => {
                                                    const savedId = String(config.savedApiKeyId || '').trim();
                                                    if (savedId) {
                                                        const item = savedApiKeys.find((s) => s.id === savedId);
                                                        return item?.key && !isOtherEndpointKey(item.key, config.url) ? item.key : config.key;
                                                    }
                                                    return config.key;
                                                })();
                                                return (
                                                    <div
                                                        className={`${inp} w-full flex items-center gap-1.5 overflow-hidden`}
                                                        style={{ paddingTop: 0, paddingBottom: 0, paddingLeft: 0, paddingRight: '3.5rem' }}
                                                    >
                                                        {keyMeta ? (
                                                            <span
                                                                className="settings-key-tag-badge shrink-0 ml-2"
                                                                style={{ ['--tag-color' as string]: keyMeta.color } as React.CSSProperties}
                                                            >
                                                                {keyMeta.label}
                                                            </span>
                                                        ) : null}
                                                        <input
                                                            type={showApiKeyId === config.id ? 'text' : 'password'}
                                                            value={keyValue}
                                                            onChange={(e) => {
                                                                const v = e.target.value;
                                                                scheduleFieldCommit(modelKeyDraftKey, v, () =>
                                                                    onUpdateConfig(config.id, {
                                                                        key: v,
                                                                        savedApiKeyId: undefined,
                                                                    }),
                                                                );
                                                            }}
                                                            placeholder={isReplicateModel(config.id) ? 'Replicate API Token（r8_…）' : isGoogleOfficialModel(config.id) ? 'Google AI Studio Key（AIza…，修改自动同步全部 20 款）' : 'sk-...'}
                                                            className={`min-w-0 flex-1 bg-transparent border-0 outline-none py-1.5 text-xs text-inherit ${
                                                                keyMeta ? 'pl-0' : 'pl-3'
                                                            } pr-1`}
                                                        />
                                                    </div>
                                                );
                                            })()}
                                            <button
                                                type="button"
                                                onMouseDown={(e) => e.preventDefault()}
                                                aria-expanded={showModelApiKeyOptions}
                                                onClick={() => setShowModelApiKeyOptions((value) => !value)}
                                                className={`${iconBtn} right-7`}
                                                title={tUi("选择常用 API KEY")}
                                            >
                                                <ChevronDown size={14} />
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => setShowApiKeyId(showApiKeyId === config.id ? null : config.id)}
                                                className={`${iconBtn} right-2`}
                                                title={showApiKeyId === config.id ? tUi("隐藏") : tUi("显示")}
                                            >
                                                {showApiKeyId === config.id ? <EyeOff size={14} /> : <Eye size={14} />}
                                            </button>
                                            {showModelApiKeyOptions && (
                                                <div
                                                    className={`${dropdown} max-h-52`}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            cancelFieldCommit(`${config.id}:key`);
                                                            onUpdateConfig(config.id, { key: '', savedApiKeyId: undefined });
                                                            setShowModelApiKeyOptions(false);
                                                        }}
                                                        className="sketch-dropdown-item flex items-center justify-between"
                                                        title={tUi(isOpenAiOfficialModel(config.id) ? '清空 OpenAI KEY' : isGoogleOfficialModel(config.id) ? '清空 Google KEY' : isReplicateModel(config.id) ? '清空 Replicate KEY' : isRunningHubModel(config.id) ? '清空 RunningHub KEY' : isRunwareModel(config.id) ? '清空 Runware KEY' : isOpenRouterModel(config.id) ? '清空 OpenRouter KEY' : '使用全局 KEY')}
                                                    >
                                                        <span className="truncate">{tUi(isOpenAiOfficialModel(config.id) ? '清空 OpenAI KEY' : isGoogleOfficialModel(config.id) ? '清空 Google KEY' : isReplicateModel(config.id) ? '清空 Replicate KEY' : isRunningHubModel(config.id) ? '清空 RunningHub KEY' : isRunwareModel(config.id) ? '清空 Runware KEY' : isOpenRouterModel(config.id) ? '清空 OpenRouter KEY' : '使用全局 KEY（不单独填写）')}</span>
                                                        {isModelConfigUsingGlobalKey(config) ? (
                                                            <Check size={12} className="shrink-0 ml-2" />
                                                        ) : null}
                                                    </button>
                                                    {savedApiKeysForPicker.length === 0 ? (
                                                        <div className={`px-3 py-2 text-xs ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>{tUi("暂无常用 API KEY")}</div>
                                                    ) : (
                                                        savedApiKeysForPicker.map((item) => (
                                                            <button
                                                                key={item.id}
                                                                type="button"
                                                                onClick={() => {
                                                                    cancelFieldCommit(`${config.id}:key`);
                                                                    onUpdateConfig(config.id, {
                                                                        savedApiKeyId: item.id,
                                                                        key: item.key,
                                                                    });
                                                                    setShowModelApiKeyOptions(false);
                                                                }}
                                                                className="sketch-dropdown-item flex items-center justify-between"
                                                            >
                                                                <span className="flex items-center gap-2 min-w-0">
                                                                    <span
                                                                        className="settings-key-tag-badge shrink-0"
                                                                        style={{ ['--tag-color' as string]: item.color } as React.CSSProperties}
                                                                    >
                                                                        {item.label}
                                                                    </span>
                                                                    <span className="truncate settings-mono-value">{maskApiKey(item.key)}</span>
                                                                </span>
                                                                {isModelConfigSavedApiKeySelected(config, item) ? (
                                                                    <Check size={12} className="shrink-0 ml-2" />
                                                                ) : null}
                                                            </button>
                                                        ))
                                                    )}
                                                </div>
                                            )}
                                            </>}
                                        </SettingsFieldDropdown>
                                    </div>
                                    {/* BASE URL - ? showBaseUrl ?? */}
                                    {showBaseUrl && !isReplicateModel(config.id) && (
                                        <div className="settings-model-field-group">
                                        <div className="settings-model-field-row flex items-center gap-3">
                                            <label className={`${fieldLabel}`}>
                                                Base URL
                                            </label>
                                            <SettingsFieldDropdown className="flex-1 relative" data-model-base-url-dropdown-id={config.id}>
                                                {(showModelBaseUrlOptions, setShowModelBaseUrlOptions) => <>
                                                {(() => {
                                                    const modelFollowsGlobal =
                                                        apiConfigManager.modelFollowsGlobalBaseUrl(config.id);
                                                    const isThirdPartyModel = isThirdPartyGatewayApiConfig(
                                                        config,
                                                        globalBaseUrl || '',
                                                    );
                                                    const usingGlobalBaseUrl = isModelConfigUsingGlobalBaseUrl(
                                                        config,
                                                        modelFollowsGlobal,
                                                    );
                                                    const modelUrlDraftKey = `${config.id}:url`;
                                                    const displayBaseUrl = pendingFieldValues[modelUrlDraftKey] ?? (isThirdPartyModel
                                                        ? (config.url || '')
                                                        : usingGlobalBaseUrl
                                                          ? (globalBaseUrl || config.url || '')
                                                          : (config.url || ''));
                                                    return (
                                                <input
                                                    type={modelBaseUrlVisible(config.id) ? 'text' : 'password'}
                                                    autoComplete="off"
                                                    spellCheck={false}
                                                    aria-label="BASE URL"
                                                    value={displayBaseUrl}
                                                    onChange={(e) => {
                                                        const v = e.target.value;
                                                        scheduleFieldCommit(modelUrlDraftKey, v, () =>
                                                            onUpdateConfig(config.id, {
                                                                url: v,
                                                                followGlobalBaseUrl: false,
                                                            }),
                                                        );
                                                    }}
                                                    onBlur={() => {
                                                        const finalValue = (pendingFieldValues[modelUrlDraftKey] ?? config.url) || '';
                                                        const trimmed = String(finalValue || '').trim();
                                                        if (!trimmed) {
                                                            cancelFieldCommit(modelUrlDraftKey);
                                                            onUpdateConfig(config.id, {
                                                                followGlobalBaseUrl: true,
                                                                url: globalBaseUrl || '',
                                                            });
                                                        } else {
                                                            flushFieldCommit(modelUrlDraftKey, () =>
                                                                onUpdateConfig(config.id, {
                                                                    url: finalValue,
                                                                    followGlobalBaseUrl: false,
                                                                }),
                                                            );
                                                        }
                                                        addModelBaseUrlToHistory(config.id, finalValue);
                                                    }}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Enter') {
                                                            const finalValue = (pendingFieldValues[modelUrlDraftKey] ?? config.url) || '';
                                                            flushFieldCommit(modelUrlDraftKey, () =>
                                                                onUpdateConfig(config.id, {
                                                                    url: finalValue,
                                                                    followGlobalBaseUrl: false,
                                                                }),
                                                            );
                                                            addModelBaseUrlToHistory(config.id, finalValue);
                                                            setShowModelBaseUrlOptions(false);
                                                        }
                                                    }}
                                                    placeholder={
                                                        !modelBaseUrlVisible(config.id)
                                                            ? '••••••••'
                                                            : isVolcArkOfficialBuiltinModel(config.id)
                                                            ? SEEDANCE_ARK_OFFICIAL_URL
                                                            : isDeepSeekOfficialChatModel(config.id)
                                                              ? DEEPSEEK_OFFICIAL_BASE_URL
                                                              : isMimoOfficialChatModel(config.id)
                                                                ? MIMO_OFFICIAL_BASE_URL
                                                                : isGoogleOfficialModel(config.id)
                                                                  ? GOOGLE_OFFICIAL_BASE_URL
                                                                  : 'https://...'
                                                    }
                                                    className={`${inp} w-full pr-16`}
                                                />
                                                    );
                                                })()}
                                                <button
                                                    type="button"
                                                    onMouseDown={(e) => e.preventDefault()}
                                                    aria-expanded={showModelBaseUrlOptions}
                                                    onClick={() => setShowModelBaseUrlOptions((value) => !value)}
                                                    className={`${iconBtn} right-8`}
                                                    title={tUi("选择常用 BASE URL（含全局列表与本模型历史）")}
                                                >
                                                    <ChevronDown size={14} />
                                                </button>
                                                <button
                                                    type="button"
                                                    onMouseDown={(e) => e.preventDefault()}
                                                    onClick={() => setShowBaseUrlId(showBaseUrlId === config.id ? null : config.id)}
                                                    className={`${iconBtn} right-2`}
                                                    title={showBaseUrlId === config.id ? tUi("隐藏") : tUi("显示")}
                                                    aria-label={`${showBaseUrlId === config.id ? tUi("隐藏") : tUi("显示")} BASE URL`}
                                                    aria-pressed={showBaseUrlId === config.id}
                                                >
                                                    {showBaseUrlId === config.id ? <EyeOff size={14} /> : <Eye size={14} />}
                                                </button>
                                                {showModelBaseUrlOptions && (
                                                    <div
                                                        className={`${dropdown} max-h-52`}
                                                    >
                                                        {(() => {
                                                            const modelFollowsGlobal =
                                                                apiConfigManager.modelFollowsGlobalBaseUrl(config.id);
                                                            const usingGlobalBaseUrl = isModelConfigUsingGlobalBaseUrl(
                                                                config,
                                                                modelFollowsGlobal,
                                                            );
                                                            return (
                                                                <>
                                                        <button
                                                            type="button"
                                                            onMouseDown={(e) => e.preventDefault()}
                                                            onClick={() => {
                                                                cancelFieldCommit(`${config.id}:url`);
                                                                onUpdateConfig(config.id, {
                                                                    followGlobalBaseUrl: true,
                                                                    url: globalBaseUrl || '',
                                                                });
                                                                setShowModelBaseUrlOptions(false);
                                                            }}
                                                            className="sketch-dropdown-item flex items-center justify-between"
                                                            title={tUi("使用全局 BASE URL")}
                                                        >
                                                            <span className="truncate">{tUi("使用全局 BASE URL（随全局切换）")}</span>
                                                            {usingGlobalBaseUrl ? (
                                                                <Check size={12} className="shrink-0 ml-2" />
                                                            ) : null}
                                                        </button>
                                                        {buildBaseUrlOptionList(config.id, config.url).map((u) => {
                                                            const isSel =
                                                                !usingGlobalBaseUrl &&
                                                                (config.url || '').trim() === u;
                                                            return (
                                                                <div
                                                                    key={u}
                                                                    className={`settings-dropdown-row${isSel ? ' is-selected' : ''}`}
                                                                >
                                                                    <button
                                                                        type="button"
                                                                        onMouseDown={(e) => e.preventDefault()}
                                                                        onClick={() => {
                                                                            cancelFieldCommit(`${config.id}:url`);
                                                                            onUpdateConfig(config.id, {
                                                                                url: u,
                                                                                followGlobalBaseUrl: false,
                                                                            });
                                                                            addModelBaseUrlToHistory(config.id, u);
                                                                            addGlobalBaseUrlOption(u);
                                                                            setShowModelBaseUrlOptions(false);
                                                                        }}
                                                                        className="settings-dropdown-row-main"
                                                                        title={modelBaseUrlVisible(config.id) ? u : maskBaseUrl(u)}
                                                                    >
                                                                        <span className="truncate settings-mono-value">{modelBaseUrlVisible(config.id) ? u : maskBaseUrl(u)}</span>
                                                                        <span className="settings-dropdown-check" aria-hidden>
                                                                            {isSel ? <Check size={12} /> : null}
                                                                        </span>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onMouseDown={(e) => e.preventDefault()}
                                                                        onClick={(e) => {
                                                                            e.stopPropagation();
                                                                            removeModelBaseUrlOption(config.id, u);
                                                                        }}
                                                                        className="settings-dropdown-remove"
                                                                        title={tUi("从列表中删除")}
                                                                        aria-label={tUi("从列表中删除")}
                                                                    >
                                                                        <X size={12} />
                                                                    </button>
                                                                </div>
                                                            );
                                                        })}
                                                                </>
                                                            );
                                                        })()}
                                                    </div>
                                                )}
                                                </>}
                                            </SettingsFieldDropdown>
                                        </div>
                                        {isVolcArkOfficialBuiltinModel(config.id) && (isElectronNativeShell() || isTauriEnvironment()) && (
                                            <p className={`text-[10px] mt-1 pl-[calc(theme(spacing.20)+0.75rem)] ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                                                {tUi("桌面版已内置方舟转发，填写官方地址即可，无需单独启动代理。")}
                                            </p>
                                        )}
                                        </div>
                                    )}

                                </div>

                                <ApiConnectionTestControl
                                    modelId={config.id}
                                    validationOnly={Boolean(config.customProtocol) && !isRunningHubModel(config.id) && !isReplicateModel(config.id)}
                                    status={apiStatus[config.id]}
                                    progress={apiTestProgress}
                                    isDark={isDark}
                                    onTest={onTestApiConnection}
                                />
                                {(config.id === 'minimax-h3-metaso' || config.id === METASO_HAPPYWAN_MODEL.id) && <MetasoBalanceButton modelId={config.id} />}
                            </div>
                        ))
                        )}
                        {modelCardLimit < displayedCurrentConfigs.length && (
                            <div ref={modelListEndRef} aria-hidden style={{ height: 1 }} />
                        )}
                    </div>

                    <div className={`hidden pt-4 ${divider}`}>
                        <label className={`block ${sectionLabel} mb-2`}>
                            {tUi("API 端点切换")}
                        </label>
                        <div className="flex flex-wrap gap-2">
                            {getEndpoints().map(endpoint => (
                                <button
                                    key={endpoint.id}
                                    onClick={() => onSwitchEndpoint(endpoint.id)}
                                    className={`sketch-button sketch-button-xs${btnDark}${
                                        activeEndpoint.id === endpoint.id
                                            ? ' sketch-button-primary'
                                            : ' sketch-button-muted'
                                    }`}
                                >
                                    {endpoint.name}
                                </button>
                            ))}
                        </div>
                    </div>
                    </>
            </div>
            )}
            {customModelDraft && <CustomModelDialog
                initial={customModelDraft.config}
                templates={DEFAULT_API_CONFIGS.filter((c) => c.type === customModelDraft.config.type && canCopyModelTemplate(c))}
                editing={customModelDraft.editing} isDark={isDark}
                onClose={() => setCustomModelDraft(null)}
                onSave={(config) => {
                    onUpdateConfigs(customModelDraft.editing ? apiConfigs.map((c) => c.id === config.id ? config : c) : [...apiConfigs, config]);
                    setModelSearchQuery('');
                }}
            />}
        </SettingsWorkspaceShell>
    );
};

export default memo(SettingsPanel);
