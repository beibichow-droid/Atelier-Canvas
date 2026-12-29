import { useId, useState } from 'react';
import { NodeParamDropdown, type NodeDropdownActive, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { useStudioContentTheme } from './studioContentTheme';

export function StudioBotSelect({ label, value, options, onSelect, disabled, compact = false, menuAlign = 'start', className = '' }: {
    label: string; value: string; options: NodeParamOption[]; onSelect: (value: string) => void;
    disabled?: boolean; compact?: boolean; menuAlign?: 'start' | 'end'; className?: string;
}) {
    const scopeId = useId(), { isDark } = useStudioContentTheme();
    const [menu, setMenu] = useState<NodeDropdownActive>(null);
    return <NodeParamDropdown scopeId={scopeId} dropdownType="bot-select" value={value} options={options}
        unmatchedLabel="请选择" translateLabels={false} isDark={isDark} activeDropdown={menu} setActiveDropdown={setMenu}
        onSelect={onSelect} disabled={disabled || !options.length} ariaLabel={label} trackAnchorAnimation={false}
        menuPlacement={compact ? 'above' : 'auto'} menuAlign={menuAlign} minMenuWidth={168} maxMenuHeight={280}
        className={`studio-bot-select${compact ? ' is-compact' : ''} ${className}`} buttonVariant="bare"
        menuClassName="studio-content-menu studio-bot-select-menu" />;
}
