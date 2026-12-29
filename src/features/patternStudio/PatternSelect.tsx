import { useId, useRef, useState } from 'react';
import { NodeParamDropdown, type NodeDropdownActive, type NodeParamOption } from '../../components/UI/NodeParamDropdown';
import { useStudioContentTheme } from '../../app/studioShell/studioContentTheme';

/** Share the canvas model menu, including portal positioning and outside / Escape dismissal. */
export default function PatternSelect({ label, value, options, onSelect, disabled, className = '' }: {
    label: string; value: string; options: NodeParamOption[]; onSelect: (value: string) => void; disabled?: boolean; className?: string;
}) {
    const scopeId = useId();
    const { isDark } = useStudioContentTheme();
    const anchor = useRef<HTMLDivElement>(null);
    const [activeDropdown, setActiveDropdown] = useState<NodeDropdownActive>(null);
    const menuClass = `pt-menu-${scopeId.replace(/[^a-zA-Z0-9]/g, '')}`;
    return <div ref={anchor} className={`pt-select ${className}`} onKeyDownCapture={event => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || disabled) return;
        event.preventDefault(); event.stopPropagation();
        const key = event.key;
        if (!activeDropdown) setActiveDropdown({ nodeId: scopeId, type: 'pattern' });
        requestAnimationFrame(() => {
            const items = [...document.querySelectorAll<HTMLButtonElement>(`.${menuClass} button`)];
            const index = items.indexOf(document.activeElement as HTMLButtonElement);
            const next = key === 'Home' ? 0 : key === 'End' ? items.length - 1 : index < 0 ? Math.max(0, options.findIndex(option => option.value === value)) : (index + (key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
            items[next]?.focus();
        });
    }}><NodeParamDropdown scopeId={scopeId} dropdownType="pattern" ariaLabel={label} value={value} options={options}
        activeDropdown={disabled ? null : activeDropdown} setActiveDropdown={setActiveDropdown} isDark={isDark} disabled={disabled}
        menuPlacement="auto" maxMenuHeight={380} minMenuWidth={156} menuClassName={`studio-content-menu pt-select-menu ${menuClass}`}
        buttonClassName="pt-select-button" onSelect={next => { onSelect(next); anchor.current?.querySelector('button')?.focus(); }} /></div>;
}
