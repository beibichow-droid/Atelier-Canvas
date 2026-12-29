import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { ChatModelConfig } from './ChatModelDropdown';
import { ModelBrandLogo } from './ModelBrandLogo';
import { DROPDOWN_OPTION_SELECTED_ATTR } from '../../utils/dropdownScrollToSelected';

export function OpenRouterModelFamilyRow({ label, models, value, isDark, isHarness, onSelect, formatLabel }: {
    label: string;
    models: ChatModelConfig[];
    value: string;
    isDark: boolean;
    isHarness: boolean;
    onSelect: (id: string) => void;
    formatLabel: (model: ChatModelConfig) => string;
}) {
    const [expanded, setExpanded] = useState(false);
    const panelId = useId();
    const panelRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const panel = panelRef.current;
        const scroller = panel?.closest<HTMLElement>('[data-dropdown-list-scroll], .node-dropdown-menu');
        if (!expanded || !panel || !scroller) return;
        const overflow = panel.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 4;
        if (overflow > 0) scroller.scrollBy({ top: overflow, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }, [expanded]);
    const selected = models.find(model => model.id === value);
    const current = selected || models[0];
    const variantLabel = (model: ChatModelConfig) => {
        const text = formatLabel(model);
        const variant = text.startsWith(label) ? text.slice(label.length).replace(/^[- ·]+/, '').trim() : text;
        return variant || '标准';
    };
    return <div data-openrouter-family={label} className={`openrouter-model-family${isDark ? ' is-dark' : ''}`}>
        <div className={`openrouter-model-family-header${selected ? ' is-selected' : ''}`}>
            <button type="button" aria-label={formatLabel(current)} aria-pressed={!!selected}
                {...(selected ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}
                title={current.modelName} className={`openrouter-model-family-select${isHarness ? ' harness-picker-option' : ''}`}
                onClick={event => { event.stopPropagation(); onSelect(current.id); }}>
                <ModelBrandLogo modelId={current.id} kind="chat" isDark={isDark} config={current} size={13} />
                <span>{label}</span>
                {isHarness && selected && <Check size={14} />}
            </button>
            <button type="button" className="openrouter-model-family-toggle" aria-label={`切换 ${label} 变体`}
                aria-expanded={expanded} aria-controls={panelId} title={formatLabel(current)}
                onClick={event => { event.stopPropagation(); setExpanded(open => !open); }}>
                <span>{variantLabel(current)}</span><ChevronDown size={11} className={expanded ? 'rotate-180' : ''} />
            </button>
        </div>
        {expanded && <div ref={panelRef} id={panelId} className="openrouter-model-family-variants" role="group" aria-label={`${label} 变体`}>
            {models.map(model => <button key={model.id} type="button" aria-label={formatLabel(model)} aria-pressed={value === model.id}
                title={model.modelName} onClick={event => { event.stopPropagation(); onSelect(model.id); }}>
                <ModelBrandLogo modelId={model.id} kind="chat" isDark={isDark} config={model} size={11} />
                {variantLabel(model)}</button>)}
        </div>}
    </div>;
}
