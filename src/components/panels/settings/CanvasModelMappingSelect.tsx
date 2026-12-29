import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, SlidersHorizontal } from 'lucide-react';
import type { ApiConfig } from '../../../config/api.types';
import { getModelProviderDisplayLabel } from '../../../config/api.constants';
import { GEN_MODEL_CHANNEL_TABS, resolveGenModelChannel, stripChannelFromModelLabel, type GenModelChannelId } from '../../../utils/genModelChannel';
import { DROPDOWN_OPTION_KEY_ATTR, DROPDOWN_OPTION_SELECTED_ATTR } from '../../../utils/dropdownScrollToSelected';
import { GenNodePortalDropdownMenu } from '../../UI/GenNodePortalDropdownMenu';
import { ModelMenuSwitcher } from '../../UI/ModelMenuSwitcher';
import { ModelBrandLogo } from '../../UI/ModelBrandLogo';
import { useModalNestedMenuZIndex } from '../../UI/Modal';
import { tUi } from '../../../i18n/uiLanguage';
import { useModelChannelStyle } from '../../../utils/modelChannelStyle';
import type { CustomModelSelectState } from './CustomModelSelect';

export function CanvasModelMappingSelect({ templates, value, onSelect, dropdown }: {
    templates: ApiConfig[]; value: string; onSelect: (id: string) => void; dropdown: CustomModelSelectState;
}) {
    const scope = useId();
    const anchor = useRef<HTMLButtonElement>(null);
    const owner = useRef<HTMLDivElement>(null);
    const { isDark, activeDropdown, setActiveDropdown } = dropdown;
    const open = activeDropdown?.nodeId === scope && activeDropdown.type === 'mapping-model';
    const zIndex = useModalNestedMenuZIndex();
    const selected = templates.find(model => model.id === value);
    const [requestedChannel, setChannel] = useState<GenModelChannelId>(() => resolveGenModelChannel(selected));
    const channels = GEN_MODEL_CHANNEL_TABS.filter(channel => templates.some(model => resolveGenModelChannel(model) === channel.id));
    const channel = channels.some(item => item.id === requestedChannel) ? requestedChannel : channels[0]?.id;
    const models = templates.filter(model => resolveGenModelChannel(model) === channel);
    const choose = (id: string) => { onSelect(id); setActiveDropdown(null); anchor.current?.focus({ preventScroll: true }); };

    useEffect(() => {
        if (!open) return;
        const outside = (event: MouseEvent) => {
            const target = event.target;
            if (!(target instanceof Element) || owner.current?.contains(target) || target.closest(`[data-mapping-menu="${scope}"]`) || target.closest('.settings-mapping-channel-menu')) return;
            setActiveDropdown(null);
        };
        document.addEventListener('mousedown', outside, true);
        return () => document.removeEventListener('mousedown', outside, true);
    }, [open, setActiveDropdown, scope]);

    const toggle = () => {
        if (!open) setChannel(resolveGenModelChannel(selected));
        setActiveDropdown(open ? null : { nodeId: scope, type: 'mapping-model' });
    };
    const isSplitChannelStyle = useModelChannelStyle() === 'split';
    return <div ref={owner} className="relative" onKeyDown={event => {
        if (event.target instanceof Element && event.target.closest('.settings-mapping-channel-menu')) return;
        if (event.key === 'Escape' && open) {
            event.preventDefault(); event.stopPropagation(); setActiveDropdown(null); anchor.current?.focus();
        } else if (!open && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
            event.preventDefault(); event.stopPropagation(); toggle();
            requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-mapping-menu="${scope}"] [data-mapping-option]`)?.focus());
        } else if (open && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault(); event.stopPropagation();
            const buttons = [...document.querySelectorAll<HTMLButtonElement>(`[data-mapping-menu="${scope}"] [data-mapping-option]`)];
            const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
                : (current + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
            buttons[index]?.focus();
        }
    }}>
        <button ref={anchor} type="button" aria-label={tUi('画布参数映射')} aria-expanded={open} aria-haspopup="true"
            onClick={toggle} className={`node-dropdown-button flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-sm ${isDark ? 'border-white/30 text-white hover:bg-white/5' : 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50'}`}>
            {selected ? <ModelBrandLogo modelId={selected.id} config={selected} kind={selected.type === 'Video' ? 'video' : 'image'} isDark={isDark} size={16} /> : <SlidersHorizontal size={16} />}
            <span className="min-w-0 flex-1 truncate text-left">{selected?.provider || tUi(value ? '当前映射不可见，请重新选择' : '通用参数（手动设置选项）')}</span>
            <ChevronDown size={14} className={`shrink-0 opacity-70 ${open ? 'rotate-180' : ''}`} />
        </button>
        <GenNodePortalDropdownMenu key={channel} open={open} anchorRef={anchor} isDark={isDark} placement="auto" maxHeight={380}
            menuWidth={460} zIndex={zIndex} className={`settings-model-select-menu${isDark ? ' is-dark' : ''}`} scrollToSelectedKey={value}
            orderedOptionKeys={models.map(model => model.id)}
            sidebar={isSplitChannelStyle && channel ? (
                <div className={`model-channel-rail${isDark ? ' is-dark' : ''}`} data-gen-model-channel-rail="true"
                    onMouseDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
                    <div className="model-channel-rail-head">{tUi('渠道')}</div>
                    <div className="model-channel-rail-list scrollbar-hide" data-scrollable="true">
                        {channels.map(item => {
                            const active = item.id === channel;
                            return (
                                <button key={item.id} type="button" aria-pressed={active} data-channel-active={active ? 'true' : undefined}
                                    onClick={e => { e.stopPropagation(); setChannel(item.id as GenModelChannelId); }}
                                    className={`model-channel-rail-item${active ? ' is-active' : ''}`}>
                                    <span className="model-channel-rail-label">{item.label}</span>
                                    {active ? <span className="model-channel-rail-dot" aria-hidden="true" /> : null}
                                </button>
                            );
                        })}
                    </div>
                </div>
            ) : undefined}
            header={<div className={isSplitChannelStyle ? 'p-1' : 'p-2'} data-mapping-menu={scope}>
                {!isSplitChannelStyle && channel && <ModelMenuSwitcher label="切换渠道" value={channel} isDark={isDark} menuZIndex={zIndex + 1}
                    menuClassName="settings-mapping-channel-menu" options={channels.map(item => ({ value: item.id, label: item.label }))}
                    onSelect={next => setChannel(next as GenModelChannelId)} />}
                <button type="button" data-mapping-option onClick={() => choose('')} className={`${!isSplitChannelStyle ? 'mt-1 ' : ''}flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-zinc-500/10`}>
                    <SlidersHorizontal size={15} /><span className="flex-1">{tUi('通用参数（手动设置选项）')}</span>{!value && <Check size={14} />}
                </button>
            </div>}>
            <div data-mapping-menu={scope}>
                {models.map(model => <button key={model.id} type="button" data-mapping-option title={model.modelName}
                    {...{ [DROPDOWN_OPTION_KEY_ATTR]: model.id, [DROPDOWN_OPTION_SELECTED_ATTR]: model.id === value ? 'true' : undefined }}
                    onClick={() => choose(model.id)} className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm ${isDark ? 'text-zinc-100 hover:bg-white/[0.06]' : 'text-zinc-800 hover:bg-black/[0.04]'} ${model.id === value ? 'bg-zinc-500/15' : ''}`}>
                    <ModelBrandLogo modelId={model.id} config={model} kind={model.type === 'Video' ? 'video' : 'image'} isDark={isDark} size={16} />
                    <span className="min-w-0 flex-1 truncate">{stripChannelFromModelLabel(getModelProviderDisplayLabel(model.provider), channel || 'platform')}</span>
                    {model.id === value && <Check size={14} className="shrink-0" />}
                </button>)}
            </div>
        </GenNodePortalDropdownMenu>
    </div>;
}
