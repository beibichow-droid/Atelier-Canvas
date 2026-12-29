import { useMemo, useCallback, useRef, useEffect } from 'react';
import type { GenImageVideoNodeInlineProps } from './types/genImageVideoNodeTypes';
import type { NodeDropdownActive } from '../../UI/NodeParamDropdown';
import { useGenModelChannelFilter, useRestoreModelChannelOnOpen } from './useGenModelChannelFilter';
import { resolveGenModelChannel } from '../../../utils/genModelChannel';

type Options = Pick<GenImageVideoNodeInlineProps, 'node' | 'apiConfigs' | 'apiStatus' | 'globalApiKey'> & {
    currentModel: string;
    activeDropdown: NodeDropdownActive;
    setActiveDropdown: (value: NodeDropdownActive) => void;
};
/** 模型目录、状态与菜单交互；不持有生成任务或节点写入能力。 */
export function useGenModelMenu({ node, apiConfigs, apiStatus, globalApiKey, currentModel, activeDropdown, setActiveDropdown }: Options) {
    const modelType = node.type === "gen-image" ? "Image" : "Video";
    const allModels = useMemo(
      () => apiConfigs.filter((m) => m.type === modelType),
      [apiConfigs, modelType],
    );
    const {
      visibleModels,
      selectedChannel,
      onSelectChannel,
      menuWidth: channelMenuWidth,
      activeGatewayHidden,
    } = useGenModelChannelFilter(allModels);
    const availableModels = visibleModels;
    const modelDropdownOptionKeys = useMemo(
      () => availableModels.map((m) => m.id),
      [availableModels],
    );
    const modelDropdownMenuWidth = channelMenuWidth;
    // Nano Banana HD 变体复用 Nano Banana 的展示配置
    const currentModelConfig = apiConfigs.find(
      (m) =>
        m.id === currentModel ||
        (currentModel === "nano-banana-hd" && m.id === "nano-banana"),
    );

    const isModelOptionSelected = useCallback(
      (modelId: string) =>
        currentModel === modelId ||
        (currentModel === "nano-banana-hd" && modelId === "nano-banana"),
      [currentModel],
    );
    const isModelDropdownOpen =
      activeDropdown?.nodeId === node.id && activeDropdown?.type === "model";
    useRestoreModelChannelOnOpen(isModelDropdownOpen, currentModelConfig, onSelectChannel, resolveGenModelChannel);
    const modelDropdownButtonRef = useRef<HTMLButtonElement>(null);
    const durationDropdownButtonRef = useRef<HTMLButtonElement>(null);
    const ratioDropdownButtonRef = useRef<HTMLButtonElement>(null);

    /** 底栏下拉：点菜单内保持；点当前下拉触发钮交给 onClick 切换；点其它控件先关当前下拉 */
    useEffect(() => {
      if (!activeDropdown || activeDropdown?.nodeId !== node.id) return;

      const isCurrentDropdownTrigger = (target: HTMLElement): boolean => {
        const openType = activeDropdown?.type;
        if (!openType) return false;
        if (
          openType === "model" &&
          modelDropdownButtonRef.current?.contains(target)
        )
          return true;
        if (
          openType === "ratio" &&
          ratioDropdownButtonRef.current?.contains(target)
        )
          return true;
        if (
          openType === "duration" &&
          durationDropdownButtonRef.current?.contains(target)
        )
          return true;
        const triggerBtn = target.closest(".node-dropdown-button");
        if (!triggerBtn) return false;
        const dropdownType =
          triggerBtn.getAttribute("data-gen-dropdown-type") ??
          triggerBtn
            .closest("[data-gen-dropdown-type]")
            ?.getAttribute("data-gen-dropdown-type");
        return dropdownType === openType;
      };

      const onDocPointerDown = (evt: PointerEvent) => {
        const target = evt.target as HTMLElement | null;
        if (!target) return;
        if (
          target.closest("[data-gen-node-portal-dropdown], .node-dropdown-menu")
        )
          return;
        if (isCurrentDropdownTrigger(target)) return;
        setActiveDropdown(null);
      };
      window.addEventListener("pointerdown", onDocPointerDown, true);
      return () =>
        window.removeEventListener("pointerdown", onDocPointerDown, true);
    }, [activeDropdown, node.id, setActiveDropdown]);

    // 获取模型状态颜色（与API管理联动）
    const getModelStatusColor = (modelId: string) => {
      // 优先使用API测试状态
      const status = apiStatus[modelId];
      if (status === "success") return "bg-green-500";
      if (status === "error") return "bg-red-500";

      // 检查是否有有效的API Key（模型自身key或全局key）
      const config = apiConfigs.find((m) => m.id === modelId);
      if (!config) return "bg-zinc-500";
      if (config.key || globalApiKey) return "bg-green-500";
      return "bg-red-500";
    };

    return { allModels, availableModels, modelDropdownOptionKeys, modelDropdownMenuWidth, currentModelConfig, isModelOptionSelected, isModelDropdownOpen, modelDropdownButtonRef, durationDropdownButtonRef, ratioDropdownButtonRef, getModelStatusColor, selectedChannel, onSelectChannel, activeGatewayHidden };
}
