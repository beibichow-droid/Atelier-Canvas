import { useEffect, useState } from 'react';
import { Check, LockKeyhole } from 'lucide-react';
import { GEMINI_WEB_IMAGE_MODELS, GEMINI_WEB_VIDEO_MODELS, GEMINI_WEB_MODELS, type GeminiWebMode } from '../../config/geminiWebModels';
import { readGeminiWebModels } from '../../app/workspaceBrowser/geminiWebChat';
import { tUi } from '../../i18n/uiLanguage';

export function GeminiWebModelList({ value, isDark, onSelect, image, video, search = '' }: {
    value: string; image?: boolean; video?: boolean; search?: string; isDark: boolean; onSelect: (id: string) => void;
}) {
    const [access, setAccess] = useState<Partial<Record<GeminiWebMode, boolean>>>();
    const [error, setError] = useState('');
    const [refresh, setRefresh] = useState(0);
    useEffect(() => {
        const controller = new AbortController();
        setAccess(undefined);
        setError('');
        readGeminiWebModels(controller.signal).then(models => {
            if (!controller.signal.aborted) setAccess(models);
        }).catch(reason => {
            if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
        });
        return () => controller.abort();
    }, [refresh]);
    const models = (video ? GEMINI_WEB_VIDEO_MODELS : image ? GEMINI_WEB_IMAGE_MODELS : GEMINI_WEB_MODELS)
        .filter(model => `${model.provider} ${model.id}`.toLowerCase().includes(search.trim().toLowerCase()));
    return <div className={isDark ? 'text-zinc-200' : 'text-zinc-800'}>
        <div className="flex items-center justify-between gap-2 px-2 py-2 text-[11px]">
            <span role="status">{tUi(error || (access ? 'Gemini 网页账号' : '正在读取网页模型…'))}</span>
            {(access || error) && <button type="button" className="shrink-0 underline opacity-70"
                onClick={() => setRefresh(n => n + 1)}>{tUi('刷新')}</button>}
        </div>
        {!models.length && <div className="px-2 py-2 text-xs opacity-60">{tUi('没有匹配的模型')}</div>}
        {models.map(model => {
            const available = access?.[model.modelName as GeminiWebMode];
            return <button key={model.id} type="button" disabled={!available} aria-pressed={value === model.id}
                title={available === false ? tUi('当前账号未解锁') : access && !available ? tUi('网页未提供此模型') : undefined}
                className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs disabled:opacity-45 ${isDark ? 'enabled:hover:bg-zinc-800' : 'enabled:hover:bg-zinc-100'}`}
                onClick={() => onSelect(model.id)}>
                <span>{tUi(model.provider)}</span>
                {access && !available ? <LockKeyhole size={12} /> : model.id === value && <Check size={13} />}
            </button>;
        })}
    </div>;
}
