import React from 'react';
import { Image as ImageIcon } from 'lucide-react';
import type { ApiConfig } from '../../../../config/api.types';
import { ModelBrandLogo } from '../../../UI/ModelBrandLogo';
import { DROPDOWN_OPTION_KEY_ATTR, DROPDOWN_OPTION_SELECTED_ATTR } from '../../../../utils/dropdownScrollToSelected';
import { tUi, useUiLanguage } from '../../../../i18n/uiLanguage';


type Props = { configs: ApiConfig[]; selectedId: string; isDark: boolean; variant: 'edit' | 'eraser';
    label: (config: ApiConfig) => string; onSelect: (id: string) => void; emptyText?: string };
/** Menu rows only; selection commands and portal ownership stay with each toolbar. */
export function EditImageModelOptions({ configs, selectedId, isDark, variant, label, onSelect, emptyText }: Props) {
    useUiLanguage();
    if (configs.length === 0) {
        return (
            <div className={`px-2 py-3 text-center text-[11px] ${isDark ? 'text-zinc-500' : 'text-zinc-400'}`}>
                {emptyText || tUi("当前渠道下没有模型")}</div>
        );
    }
    return <>{configs.map(config => <button key={config.id} type="button"
        {...(selectedId === config.id ? { [DROPDOWN_OPTION_SELECTED_ATTR]: 'true' as const } : {})}
        {...{ [DROPDOWN_OPTION_KEY_ATTR]: config.id }}
        onClick={event => { event.stopPropagation(); onSelect(config.id); }}
        className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left ${variant === 'eraser' ? 'text-xs ' : ''}transition-colors ${
            isDark ? 'hover:bg-zinc-800 text-zinc-300' : 'hover:bg-zinc-100 text-zinc-700'
        } ${selectedId === config.id ? (isDark ? 'bg-zinc-800' : 'bg-zinc-100') : ''}`}>
        <span className="flex min-w-0 items-center gap-1.5 leading-none">
            <ModelBrandLogo modelId={config.id} kind="image" isDark={isDark} config={config} size={13}
                fallback={<ImageIcon size={13} className="shrink-0 block" aria-hidden />} />
            <span className={variant === 'edit' ? 'text-xs font-medium whitespace-nowrap leading-none self-center' : 'font-medium truncate leading-none self-center'}>{label(config)}</span>
        </span>
    </button>)}</>;
}
