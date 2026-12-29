import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Loader2, MessageSquare, ChevronDown } from 'lucide-react';
import type { DetectedRegion, SelectedRegion } from '../../types/textEdit';
import type { ApiConfig } from '../../config/api.types';
import { apiConfigManager } from '../../config';
import { getChatModelProviderDisplayLabel, getModelProviderDisplayLabel } from '../../config/api.constants';
import { PlatformGroupPicker } from '../UI/PlatformGroupPicker';
import { ModelBrandLogo } from '../UI/ModelBrandLogo';
import { GenNodePortalDropdownMenu } from '../UI/GenNodePortalDropdownMenu';
import { GenModelChannelBar, GenModelChannelRail, GenModelChannelSubBar } from './genImageVideo/GenModelChannelBar';
import { useModelChannelStyle } from '../../utils/modelChannelStyle';
import { useChatModelChannelFilter } from './genImageVideo/useGenModelChannelFilter';
import { CHAT_MODEL_CHANNEL_TABS, resolveChatModelChannel, stripChannelFromModelLabel } from '../../utils/genModelChannel';
import { collectNonEmptyChannelValues } from '../../utils/modelChannelVisibility';
import { PLATFORM_GROUP_AUTO } from '../../utils/platformGroupTokens';
import { useShowGatewayKeyPicker } from '../../hooks/usePlatformGroupTokens';
import { getModelSettings } from '../../utils/modelSettingsMemory';
import { resolveNodeApiKey } from '../../utils/nodeApiKeyResolver';
import {
  DROPDOWN_OPTION_SELECTED_ATTR,
  DROPDOWN_OPTION_KEY_ATTR,
  measureDropdownMenuMinWidth,
} from '../../utils/dropdownScrollToSelected';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


interface TextEditPanelProps {
  imageContent: string;
  imageMimeType: string;
  isDark: boolean;
  apiConfigs: ApiConfig[];
  globalApiKey: string;
  onClose: () => void;
  /**
   * 取消：清除已保存标记（textEditData / 草稿）。
   * keepOpen=true 时仅回到识别前配置层，不关侧栏；不传则回退到 onClose。
   */
  onCancel?: (options?: { keepOpen?: boolean }) => void;
  onGenerated: (textEditData: string) => void;
  savedState?: {
    detectedRegions: DetectedRegion[];
    selectedRegions: SelectedRegion[];
    selectedLLMModel: string;
    platformGroup?: string;
  };
  initialPlatformGroup?: string;
  onStateChange?: (state: {
    detectedRegions: DetectedRegion[];
    selectedRegions: SelectedRegion[];
    selectedLLMModel: string;
    platformGroup?: string;
  }) => void;
}

function regionsToSelected(regions: DetectedRegion[]): SelectedRegion[] {
  return regions.map((region, index) => ({
    id: `text_${Date.now()}_${index}`,
    displayId: index + 1,
    originalText: region.text,
    newText: region.text,
    bbox: { ...region.bbox },
    originalBbox: {
      x: region.bbox.x,
      y: region.bbox.y,
      width: region.bbox.width,
      height: region.bbox.height,
    },
    isModified: false,
  }));
}

export const TextEditPanel: React.FC<TextEditPanelProps> = ({
  imageContent,
  imageMimeType,
  isDark,
  apiConfigs = [],
  globalApiKey = '',
  onClose,
  onCancel,
  onGenerated,
  savedState,
  initialPlatformGroup = '',
  onStateChange,
}) => {
    useUiLanguage();
  const isSplitChannelStyle = useModelChannelStyle() === 'split';
  const [detectedRegions, setDetectedRegions] = useState<DetectedRegion[]>(
    savedState?.detectedRegions || [],
  );
  const [selectedRegions, setSelectedRegions] = useState<SelectedRegion[]>(() => {
    const savedSelected = savedState?.selectedRegions || [];
    if (savedSelected.length > 0) return savedSelected;
    const savedDetected = savedState?.detectedRegions || [];
    // 兼容旧草稿：仅有识别结果、尚未框选时，自动全部纳入编辑
    return savedDetected.length > 0 ? regionsToSelected(savedDetected) : [];
  });
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressStage, setProgressStage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const chatModels = useMemo(() => apiConfigs.filter((c) => c.type === 'Chat'), [apiConfigs]);

  const [selectedLLMModel, setSelectedLLMModel] = useState(() => {
    if (savedState?.selectedLLMModel) return savedState.selectedLLMModel;
    const models = apiConfigs.filter((c) => c.type === 'Chat');
    return models[0]?.id || '';
  });
  const [platformGroup, setPlatformGroup] = useState(
    () => savedState?.platformGroup || initialPlatformGroup || PLATFORM_GROUP_AUTO,
  );
  const [chatModelDropdownOpen, setChatModelDropdownOpen] = useState(false);
  const chatModelBtnRef = useRef<HTMLButtonElement>(null);
  /** 取消/回退时跳过一次草稿回写，避免与父组件清标记互相覆盖 */
  const skipStatePersistRef = useRef(false);

  const globalBaseUrl = apiConfigManager.getGlobalBaseUrl();
  const selectedChatConfig = useMemo(
    () => chatModels.find((c) => c.id === selectedLLMModel),
    [chatModels, selectedLLMModel],
  );
  const showTextEditPlatformGroupPicker = useShowGatewayKeyPicker(selectedChatConfig, globalBaseUrl);
  const {
    visibleModels: channelChatModels,
    selectedChannel: chatChannel,
    onSelectChannel: onSelectChatChannel,
    menuWidth: chatChannelMenuWidth,
    activeGatewayHidden: chatActiveGatewayHidden,
  } = useChatModelChannelFilter(chatModels, { channels: CHAT_MODEL_CHANNEL_TABS });
  const chatNonEmptyChannelValues = useMemo(
    () => collectNonEmptyChannelValues(chatModels, resolveChatModelChannel),
    [chatModels],
  );
  const formatTextEditChatLabel = (config?: ApiConfig) => {
    if (!config) return '';
    return stripChannelFromModelLabel(
      getModelProviderDisplayLabel(config.provider || config.modelName || config.id),
      resolveChatModelChannel(config),
    );
  };
  const chatModelDropdownMenuWidth = useMemo(
    () =>
      Math.max(
        measureDropdownMenuMinWidth(
          channelChatModels.map((m) => formatTextEditChatLabel(m) || getChatModelProviderDisplayLabel(m.provider || m.modelName || m.id, m.id)),
          { minPx: 192, padPx: 48 },
        ),
        chatChannelMenuWidth,
      ),
    [channelChatModels, chatChannelMenuWidth],
  );
  const chatModelOptionKeys = useMemo(() => channelChatModels.map((m) => m.id), [channelChatModels]);

  const hasRecognized = selectedRegions.length > 0 || detectedRegions.length > 0;

  useEffect(() => {
    if (!chatModelDropdownOpen) return;
    const onDocPointerDown = (evt: PointerEvent) => {
      const target = evt.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest('[data-gen-node-portal-dropdown]') ||
        target.closest('.node-dropdown-button') ||
        target.closest('[data-model-select-area]')
      ) {
        return;
      }
      setChatModelDropdownOpen(false);
    };
    window.addEventListener('pointerdown', onDocPointerDown, true);
    return () => window.removeEventListener('pointerdown', onDocPointerDown, true);
  }, [chatModelDropdownOpen]);

  useEffect(() => {
    if (skipStatePersistRef.current) {
      skipStatePersistRef.current = false;
      return;
    }
    if (onStateChange) {
      onStateChange({
        detectedRegions,
        selectedRegions,
        selectedLLMModel,
        platformGroup,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detectedRegions, selectedRegions, selectedLLMModel, platformGroup]);

  useEffect(() => {
    if (chatModels.length > 0 && !selectedLLMModel) {
      setSelectedLLMModel(chatModels[0].id);
    }
  }, [chatModels, selectedLLMModel]);

  const blobToDataUrl = useCallback((blob: Blob): Promise<string> => {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result;
        if (typeof result === 'string' && result.startsWith('data:')) {
          resolve(result);
        } else {
          reject(new Error('无法转换为 data URL'));
        }
      };
      reader.onerror = () => reject(new Error('读取图片数据失败'));
      reader.readAsDataURL(blob);
    });
  }, []);

  const isLoopbackHttpUrl = useCallback((url: string): boolean => {
    try {
      const host = new URL(url).hostname.toLowerCase();
      return (
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === '[::1]' ||
        host === '::1' ||
        host.endsWith('.localhost')
      );
    } catch {
      return false;
    }
  }, []);

  /** 多模态 image_url：本地回环地址先转 data URL，公网 OSS 透传 */
  const getImageInputUrl = useCallback(async (): Promise<string> => {
    const source = String(imageContent || '').trim();
    if (!source) throw new Error('图片内容为空');

    if (source.startsWith('data:')) return source;

    if (/^https?:\/\//i.test(source)) {
      if (isLoopbackHttpUrl(source)) {
        try {
          const response = await fetch(source, { cache: 'no-store' });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          if (!blob.size) throw new Error('本地图片内容为空');
          return await blobToDataUrl(blob);
        } catch (error) {
          throw new Error(`读取本地图片失败: ${error instanceof Error ? error.message : error}`);
        }
      }
      return source;
    }

    if (source.startsWith('blob:')) {
      try {
        const response = await fetch(source);
        const blob = await response.blob();
        return await blobToDataUrl(blob);
      } catch (error) {
        throw new Error(`读取 blob URL 失败: ${error instanceof Error ? error.message : error}`);
      }
    }

    return `data:${imageMimeType || 'image/png'};base64,${source}`;
  }, [imageContent, imageMimeType, blobToDataUrl, isLoopbackHttpUrl]);

  const handleAnalyze = useCallback(async () => {
    try {
      setErrorMessage('');
      const imageUrl = await getImageInputUrl();
      if (!imageUrl) {
        setErrorMessage('无法获取图片数据');
        return;
      }

      const chatConfig = apiConfigs.find((c) => c.id === selectedLLMModel);
      if (!chatConfig) {
        setErrorMessage('请先选择 Chat 模型');
        return;
      }

      const baseUrl = (chatConfig.url || 'https://ai.comfly.chat').replace(/\/+$/, '');
      const apiKey = resolveNodeApiKey(chatConfig.key, globalApiKey, undefined, {
        platformGroup,
        modelId: chatConfig.id,
        modelName: chatConfig.modelName || chatConfig.id,
        baseUrl,
        modelSavedApiKeyId: chatConfig.savedApiKeyId,
      });

      if (!apiKey) {
        setErrorMessage('请先配置 API Key');
        return;
      }

      setIsAnalyzing(true);
      setProgressStage('正在识别文字...');

      const ocrPrompt = `你是一个专业的OCR文字识别助手。请分析图片中的所有文字区域。

要求：
1. 识别图片中所有可见的文字
2. 按完整语义单元分割（标题、句子、列表项等）
3. 返回每个文字区域的边界框坐标（相对坐标0-1）

返回JSON格式：
{
  "regions": [
    {
      "text": "识别出的文字",
      "bbox": { "x": 0.1, "y": 0.1, "width": 0.3, "height": 0.08 }
    }
  ]
}

注意：
- x, y 是左上角坐标（相对于图片宽高的比例，0-1之间）
- width, height 是区域宽高（相对于图片宽高的比例）
- 只返回JSON，不要其他文字`;

      const messageContent: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
        { type: 'text', text: ocrPrompt },
        { type: 'image_url', image_url: { url: imageUrl } },
      ];

      const payload = {
        model: chatConfig.modelName,
        messages: [{ role: 'user', content: messageContent }],
        max_tokens: 16000,
        temperature: 0.3,
        response_format: { type: 'json_object' },
      };

      console.log('[TextEdit] 发送识别请求:', {
        model: chatConfig.modelName,
        baseUrl,
        imageSource: imageUrl.startsWith('http') ? 'remote-url' : 'inline-data',
        imageSize: imageUrl.length,
        mimeType: imageMimeType || 'image/png',
      });

      const response = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('[TextEdit] 识别失败:', errorText);
        throw new Error(`文字识别失败 (${response.status}): ${errorText}`);
      }

      const data = await response.json();
      const content = data.choices?.[0]?.message?.content;
      if (!content) throw new Error('LLM未返回识别结果');

      console.log('[TextEdit] 识别结果:', content);

      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error('无法解析识别结果');

      const result = JSON.parse(jsonMatch[0]);
      const regions: DetectedRegion[] = (result.regions || []).map((r: any) => ({
        text: r.text || '',
        bbox: {
          x: Number(r.bbox?.x) || 0,
          y: Number(r.bbox?.y) || 0,
          width: Number(r.bbox?.width) || 0.1,
          height: Number(r.bbox?.height) || 0.05,
          ...(typeof r.bbox?.rotation === 'number' ? { rotation: r.bbox.rotation } : {}),
        },
      }));

      if (regions.length === 0) {
        setDetectedRegions([]);
        setSelectedRegions([]);
        setErrorMessage('未识别到文字区域');
        return;
      }

      setDetectedRegions(regions);
      setSelectedRegions(regionsToSelected(regions));
      setErrorMessage('');
    } catch (error) {
      console.error('[TextEdit] 识别失败:', error);
      setErrorMessage(error instanceof Error ? error.message : '未知错误');
    } finally {
      setIsAnalyzing(false);
      setProgressStage('');
    }
  }, [getImageInputUrl, imageMimeType, selectedLLMModel, platformGroup, apiConfigs, globalApiKey]);

  const handleTextChange = useCallback((regionId: string, newText: string) => {
    setSelectedRegions((prev) =>
      prev.map((r) => {
        if (r.id !== regionId) return r;
        return { ...r, newText, isModified: newText !== r.originalText };
      }),
    );
  }, []);

  const handleGenerate = useCallback(() => {
    const modifiedRegions = selectedRegions.filter((r) => r.isModified);
    if (modifiedRegions.length === 0) {
      setErrorMessage('请先修改文字内容');
      return;
    }

    const textEditData = {
      originalImage: imageContent,
      modifications: modifiedRegions.map((r) => ({
        originalText: r.originalText,
        newText: r.newText,
        bbox: r.bbox,
      })),
    };

    onGenerated(JSON.stringify(textEditData));
    // 父组件 onGenerated 内会关侧栏；此处勿再走 onClose/onCancel，否则会清掉刚写入的 textEditData
  }, [selectedRegions, imageContent, onGenerated]);

  // 取消：识别后 → 回到模型选择层；识别前 → 退出并清标记
  const handleCancel = useCallback(() => {
    skipStatePersistRef.current = true;
    setErrorMessage('');
    if (hasRecognized) {
      setDetectedRegions([]);
      setSelectedRegions([]);
      // 清掉已保存的改字标记，但保持侧栏打开（返回上一层）
      onCancel?.({ keepOpen: true });
      return;
    }
    setDetectedRegions([]);
    setSelectedRegions([]);
    if (onCancel) onCancel();
    else onClose();
  }, [hasRecognized, onCancel, onClose]);

  const panelShellClass = `rounded-2xl border shadow-xl overflow-hidden ${
    isDark ? 'bg-[#1f1f1f] border-zinc-800 text-zinc-100' : 'bg-white border-zinc-200 text-zinc-800'
  }`;
  const headerClass = `flex items-center justify-between px-3 py-2 border-b ${
    isDark ? 'border-zinc-800 bg-[#1f1f1f]' : 'border-zinc-200 bg-zinc-50'
  }`;
  const secondaryBtnClass = `flex-1 rounded-lg py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50 ${
    isDark
      ? 'border border-white/30 bg-transparent text-zinc-200 hover:bg-white/5'
      : 'border border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50'
  }`;
  const primaryBtnClass = `flex-1 rounded-lg py-2 text-sm disabled:cursor-not-allowed disabled:opacity-50 ${
    isDark
      ? 'border border-white/30 bg-transparent text-zinc-200 hover:bg-white/5'
      : 'bg-zinc-200 text-zinc-800 hover:bg-zinc-300'
  }`;
  const analyzeBtnClass = `w-full rounded-lg py-2 text-sm font-medium flex items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-50 ${
    isDark
      ? 'border border-white/30 bg-transparent text-zinc-200 hover:bg-white/5'
      : 'bg-black text-white hover:bg-zinc-800'
  }`;

  return (
    <div
      data-text-edit-panel-root
      className="absolute top-0 left-full ml-4 z-50 w-[min(calc(100vw-2rem),22rem)]"
      style={{ pointerEvents: 'auto' }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      data-model-select-area
    >
      <div className={panelShellClass}>
        <div className={headerClass}>
          <span className="font-medium text-sm">{tUi("编辑文字")}</span>
          <button
            type="button"
            className={`p-1 rounded ${isDark ? 'hover:bg-white/10 text-zinc-300' : 'hover:bg-black/5 text-zinc-600'}`}
            onClick={() => {
              skipStatePersistRef.current = true;
              setDetectedRegions([]);
              setSelectedRegions([]);
              setErrorMessage('');
              if (onCancel) onCancel();
              else onClose();
            }}
            aria-label={tUi("关闭")}
          >
            ×
          </button>
        </div>

        {!hasRecognized ? (
          <div className="space-y-3 p-3">
            {chatModels.length === 0 ? (
              <p className={`text-xs ${isDark ? 'text-yellow-300' : 'text-yellow-700'}`}>
                {tUi("请先在「模型接口配置」中添加至少一个 Chat 模型")}</p>
            ) : (
              <div className="space-y-2" data-model-select-area>
                <label className={`block text-xs ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>
                  {tUi("Chat 模型（用于文字识别）")}</label>
                <div className="flex items-center gap-2 overflow-visible">
                  <div className="relative min-w-0 flex-1 overflow-visible" data-model-select-area>
                    <button
                      ref={chatModelBtnRef}
                      type="button"
                      title={selectedChatConfig ? formatTextEditChatLabel(selectedChatConfig) : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setChatModelDropdownOpen((v) => !v);
                      }}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      className={`node-dropdown-button w-full flex items-center justify-between gap-1 pl-1 pr-2 py-1.5 rounded text-[10px] transition-colors border ${
                        isDark
                          ? 'bg-transparent hover:bg-white/5 text-white border-white/30'
                          : 'bg-transparent hover:bg-black/5 text-gray-900 border-gray-300'
                      }`}
                    >
                      <span className="flex min-w-0 flex-1 items-center gap-1.5">
                        <ModelBrandLogo
                          modelId={selectedLLMModel}
                          kind="chat"
                          isDark={isDark}
                          config={selectedChatConfig}
                          size={13}
                          fallback={
                            <MessageSquare size={13} className="shrink-0 block" aria-hidden />
                          }
                        />
                        <span className="min-w-0 flex-1 truncate text-left font-semibold leading-none self-center">
                          {selectedChatConfig
                            ? formatTextEditChatLabel(selectedChatConfig)
                            : chatModels.length > 0
                              ? tUi("请选择模型")
                              : tUi("请添加 Chat 模型")}
                        </span>
                      </span>
                      <ChevronDown
                        size={12}
                        className={`ml-1 shrink-0 opacity-70 transition-transform ${
                          chatModelDropdownOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    <GenNodePortalDropdownMenu
                      open={chatModelDropdownOpen}
                      anchorRef={chatModelBtnRef}
                      isDark={isDark}
                      menuWidth={chatModelDropdownMenuWidth}
                      maxHeight={360}
                      placement="above"
                      scrollToSelectedKey={selectedLLMModel}
                      orderedOptionKeys={chatModelOptionKeys}
                      sidebar={isSplitChannelStyle ? (
                        <GenModelChannelRail
                          isDark={isDark}
                          selected={chatChannel}
                          onSelect={onSelectChatChannel}
                          channels={CHAT_MODEL_CHANNEL_TABS}
                          nonEmptyChannelValues={chatNonEmptyChannelValues}
                        />
                      ) : undefined}
                      header={isSplitChannelStyle ? (
                        <GenModelChannelSubBar
                          isDark={isDark}
                          selected={chatChannel}
                        />
                      ) : (
                        <GenModelChannelBar
                          isDark={isDark}
                          selected={chatChannel}
                          onSelect={onSelectChatChannel}
                          channels={CHAT_MODEL_CHANNEL_TABS}
                          nonEmptyChannelValues={chatNonEmptyChannelValues}
                        />
                      )}
                    >
                      {channelChatModels.length === 0 ? (
                        <div className={`px-2 py-3 text-center text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                          {chatActiveGatewayHidden ? tUi('当前网关已隐藏，请先切换至其他可见网关') : tUi("当前渠道下没有模型")}</div>
                      ) : channelChatModels.map((model) => (
                        <button
                          key={model.id}
                          type="button"
                          {...(model.id === selectedLLMModel
                            ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const }
                            : {})}
                          {...{ [DROPDOWN_OPTION_KEY_ATTR]: model.id }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLLMModel(model.id);
                            const mem = getModelSettings(model.id);
                            setPlatformGroup(mem?.platformGroup || PLATFORM_GROUP_AUTO);
                            setChatModelDropdownOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left transition-colors ${
                            isDark
                              ? 'hover:bg-zinc-800 text-zinc-300'
                              : 'hover:bg-zinc-100 text-zinc-700'
                          } ${
                            model.id === selectedLLMModel
                              ? isDark
                                ? 'bg-zinc-800'
                                : 'bg-zinc-100'
                              : ''
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-1.5 leading-none">
                            <ModelBrandLogo
                              modelId={model.id}
                              kind="chat"
                              isDark={isDark}
                              config={model}
                              size={13}
                              fallback={
                                <MessageSquare size={13} className="shrink-0 block" aria-hidden />
                              }
                            />
                            <span className="text-xs font-medium whitespace-nowrap leading-none self-center">
                              {formatTextEditChatLabel(model)}
                            </span>
                          </span>
                        </button>
                      ))}
                    </GenNodePortalDropdownMenu>
                  </div>
                  {showTextEditPlatformGroupPicker ? (
                    <PlatformGroupPicker
                      platformGroup={platformGroup}
                      modelName={selectedChatConfig?.modelName || selectedLLMModel}
                      modelId={selectedLLMModel}
                      modelConfigId={selectedChatConfig?.id}
                      isDark={isDark}
                      onGroupChange={setPlatformGroup}
                      compact
                      buttonVariant="square"
                      menuPlacement="above"
                      className="shrink-0"
                    />
                  ) : null}
                </div>
              </div>
            )}

            {errorMessage ? <p className="text-xs text-red-500 break-words">{errorMessage}</p> : null}

            <button
              type="button"
              onClick={() => void handleAnalyze()}
              disabled={isAnalyzing || !selectedLLMModel || chatModels.length === 0}
              className={analyzeBtnClass}
            >
              {isAnalyzing ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  {progressStage || tUi("正在识别...")}
                </>
              ) : (
                tUi("开始识别文字")
              )}
            </button>

            <div className="flex gap-2">
              <button type="button" className={secondaryBtnClass} onClick={handleCancel}>
                {tUi("取消")}</button>
            </div>
          </div>
        ) : (
          <div className="space-y-3 p-3">
            <div className="space-y-2 max-h-[min(50vh,22rem)] overflow-y-auto minimal-scrollbar rh-scroll-minimal custom-scrollbar">
              {selectedRegions.map((region) => (
                <input
                  key={region.id}
                  type="text"
                  value={region.newText}
                  onChange={(e) => handleTextChange(region.id, e.target.value)}
                  onMouseDown={(e) => e.stopPropagation()}
                  className={`w-full px-3 py-2.5 rounded-xl text-sm outline-none ${
                    isDark
                      ? 'bg-zinc-800 text-zinc-100 border border-zinc-700'
                      : 'bg-zinc-100 text-zinc-900 border border-transparent'
                  }`}
                  placeholder={tUi("输入新文字")}
                />
              ))}
            </div>

            {errorMessage ? <p className="text-xs text-red-500 break-words">{errorMessage}</p> : null}

            <button
              type="button"
              onClick={() => void handleAnalyze()}
              disabled={isAnalyzing || !selectedLLMModel}
              className={`w-full rounded-lg py-1.5 text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 ${
                isDark
                  ? 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
                  : 'text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100'
              }`}
            >
              {isAnalyzing ? (
                <>
                  <Loader2 size={12} className="animate-spin" />
                  {progressStage || tUi("正在识别...")}
                </>
              ) : (
                tUi("重新识别")
              )}
            </button>

            <div className="flex gap-2">
              <button
                type="button"
                className={secondaryBtnClass}
                disabled={isAnalyzing}
                onClick={handleCancel}
              >
                {tUi("取消")}</button>
              <button
                type="button"
                className={primaryBtnClass}
                disabled={selectedRegions.filter((r) => r.isModified).length === 0}
                onClick={handleGenerate}
              >
                {tUi("立即使用")}</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
