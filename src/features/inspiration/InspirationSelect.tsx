import { useState } from 'react';
import { NodeParamDropdown, type NodeDropdownActive, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';

export function InspirationSelect({ label, value, options, onSelect, align = 'start' }: { label: string; value: string; options: NodeParamOption[]; onSelect: (value: string) => void; align?: 'start' | 'end' }) {
    const { isDark } = useStudioContentTheme();
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    return <NodeParamDropdown scopeId="inspiration" dropdownType={label} ariaLabel={label} value={value} options={options}
        isDark={isDark} activeDropdown={activeDropdown} setActiveDropdown={setActiveDropdown} onSelect={onSelect}
        translateLabels={false} menuPlacement="auto" menuAlign={align} trackAnchorAnimation={false} minMenuWidth={180} maxMenuHeight={320}
        className="inspiration-picker" menuClassName="inspiration-picker-menu studio-content-menu" />;
}
