import { useId, useState } from 'react';
import { NodeParamDropdown, type NodeDropdownActive, type NodeParamOption } from './NodeParamDropdown';
import { tUi } from '../../i18n/uiLanguage';
import { useModelChannelStyle } from '../../utils/modelChannelStyle';
import './modelMenuSwitcher.css';

/** 渠道与服务商共用紧凑入口，选项仍走原有筛选状态。 */
export function ModelMenuSwitcher({ label, value, options, onSelect, isDark, menuZIndex, unmatchedLabel, disabled, brandLogoKind, trackAnchorAnimation = false, menuClassName = '', menuLayout }: {
    label: string;
    value: string;
    options: NodeParamOption[];
    onSelect: (value: string) => void;
    isDark: boolean;
    menuZIndex?: number;
    unmatchedLabel?: string;
    disabled?: boolean;
    brandLogoKind?: 'image' | 'video' | 'chat' | 'music';
    /** 画布工具条会跟着平移，菜单需要逐帧跟上锚点。 */
    trackAnchorAnimation?: boolean;
    menuClassName?: string;
    menuLayout?: 'list' | 'bubbles';
}) {
    const scopeId = useId();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const channelStyle = useModelChannelStyle();
    const resolvedLayout = menuLayout ?? (channelStyle === 'bubbles' ? 'bubbles' : 'list');
    const popoverClass = resolvedLayout === 'bubbles'
        ? `model-source-popover model-source-bubbles${menuClassName ? ` ${menuClassName}` : ''}`
        : `model-source-popover${menuClassName ? ` ${menuClassName}` : ''}`;
    return <div className="model-menu-switcher">
        <span className="model-menu-switcher-label">{tUi(label)}</span>
        <NodeParamDropdown scopeId={scopeId} dropdownType="model-source" ariaLabel={label}
            value={value} unmatchedLabel={unmatchedLabel} options={options} translateLabels={false} onSelect={onSelect} isDark={isDark}
            activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown}
            menuPlacement="auto" menuAlign="end" minMenuWidth={resolvedLayout === 'bubbles' ? 220 : 180} maxMenuHeight={280}
            menuZIndex={menuZIndex} trackAnchorAnimation={trackAnchorAnimation} buttonVariant="bare"
            menuLayout={resolvedLayout} disabled={disabled} brandLogoKind={brandLogoKind}
            className="model-menu-switcher-control" buttonClassName="model-menu-switcher-trigger"
            menuClassName={popoverClass} />
    </div>;
}
