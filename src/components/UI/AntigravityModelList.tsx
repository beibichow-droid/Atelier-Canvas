import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Check } from 'lucide-react';
import { ANTIGRAVITY_MODELS, ANTIGRAVITY_PREFIX, antigravityVariant } from '../../config/antigravityModels';
import { getAntigravityCatalog, refreshAntigravityCatalog, subscribeAntigravityCatalog } from '../../services/antigravityChat';
import { tUi } from '../../i18n/uiLanguage';
import { ModelBrandLogo } from './ModelBrandLogo';

export function useAntigravityVariants(enabled: boolean) {
    const catalog = useSyncExternalStore(subscribeAntigravityCatalog, getAntigravityCatalog, getAntigravityCatalog);
    useEffect(() => { if (enabled) void refreshAntigravityCatalog(); }, [enabled]);
    const variants = useMemo(() => (enabled ? catalog.models ?? [] : [])
        .map(slug => antigravityVariant(ANTIGRAVITY_PREFIX + slug))
        .filter(v => !!v)
        .sort((a, b) => a.rank - b.rank), [enabled, catalog.models]);
    return { ...catalog, variants };
}

export function AntigravityModelList({ models, selected, onSelect, isDark }: {
    models: readonly { id: string }[]; selected?: string; onSelect?: (id: string) => void; isDark: boolean;
}) {
    const { models: available, status, error, variants } = useAntigravityVariants(true);
    const visible = ANTIGRAVITY_MODELS.filter(model => models.some(item => item.id === model.id));
    const availableCount = ANTIGRAVITY_MODELS.filter(model => variants.some(v => v.family.id === model.id)).length;
    return <div data-antigravity-models>
        <div className="flex flex-wrap items-center justify-between gap-2 px-2 py-2 text-xs">
            <span role="status">{error || (available === null ? tUi('正在获取模型目录…') : `${tUi('Antigravity 账号')} · ${availableCount}/${ANTIGRAVITY_MODELS.length} ${tUi('可用')}`)}</span>
            <button type="button" disabled={status === 'checking'} className="sketch-button sketch-button-xs shrink-0" onClick={() => void refreshAntigravityCatalog(true)}>{tUi('检测连接')}</button>
        </div>
        {visible.map(model => {
            const choices = variants.filter(v => v.family.id === model.id);
            const current = choices.find(v => v.config.id === selected);
            const preferred = current || choices.find(v => v.config.id === model.id) || choices[0];
            const ready = !!preferred;
            const label = onSelect ? (preferred ?? antigravityVariant(model.id))?.label : preferred?.config.provider;
            const content = <><ModelBrandLogo modelId={model.id} config={model} kind="chat" isDark={isDark} size={13} />
                <span className="flex-1">{label ?? model.provider}</span>
                {ready && current && <Check size={13} />}
                {!ready && available !== null && <small>{tUi('不可用')}</small>}</>;
            const classes = 'flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs';
            return onSelect
                ? <button key={model.id} type="button" disabled={!ready} aria-pressed={!!current}
                    className={classes + ' disabled:opacity-40 enabled:hover:bg-zinc-500/15'} onClick={() => preferred && onSelect(preferred.config.id)}>{content}</button>
                : <div className={classes + (ready ? '' : ' opacity-50')} key={model.id}>{content}</div>;
        })}
        {!visible.length && <p className="p-2 text-xs">{tUi('没有匹配的模型')}</p>}
    </div>;
}
