import { useState } from 'react';
import { Check, Image, Video } from 'lucide-react';
import { GeminiWebModelList } from '../../components/UI/GeminiWebModelList';
import { FLOW_WEB_MODELS } from '../../config/flowWebModels';
import { tUi } from '../../i18n/uiLanguage';

export function StudioHomeWebModels({ channel, search, isDark, chatId, imageId, videoId, usePrefs, onSelect }: {
    channel: 'flow-web' | 'gemini-web';
    search: string;
    isDark: boolean;
    chatId: string;
    imageId?: string;
    videoId?: string;
    usePrefs: boolean;
    onSelect: (id: string) => void;
}) {
    const [kind, setKind] = useState<'chat' | 'image' | 'video'>('chat');
    const mediaHint = usePrefs ? '设置生成模型，保留当前对话模型' : '选择模型后将提示词带到生成页';
    if (channel === 'gemini-web') return <>
        <div className="flex gap-1 p-1">
            {(['chat', 'image', 'video'] as const).map(key => (
                <button key={key} type="button" aria-pressed={kind === key} onClick={() => setKind(key)}
                    className={`flex-1 rounded-md py-1 text-xs ${kind === key ? isDark ? 'bg-white/10' : 'bg-black/10' : 'opacity-65'}`}>
                    {tUi(key === 'chat' ? '对话' : key === 'image' ? '图片' : '视频')}
                </button>
            ))}
        </div>
        <div className="px-2 pt-1 text-[11px] opacity-65">{tUi(kind === 'chat' ? '网页对话，不调用本地工具' : mediaHint)}</div>
        <GeminiWebModelList image={kind === 'image'} video={kind === 'video'} isDark={isDark} search={search}
            value={(kind === 'chat' ? chatId : kind === 'image' ? imageId : videoId) || ''} onSelect={onSelect} />
    </>;

    const query = search.trim().toLowerCase();
    const models = FLOW_WEB_MODELS.filter(model => `Flow ${model.provider} ${model.id}`.toLowerCase().includes(query));
    return <>
        <div className="px-2 py-1.5 text-[11px] opacity-65">{tUi(models.length ? mediaHint : '没有匹配的模型')}</div>
        {models.map(model => {
            const image = model.type === 'Image';
            const Icon = image ? Image : Video;
            const selected = model.id === (image ? imageId : videoId);
            return <button key={model.id} type="button" aria-pressed={selected} onClick={() => onSelect(model.id)}
                className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-xs ${isDark ? 'hover:bg-white/5' : 'hover:bg-black/5'}`}>
                <Icon size={14} /><span className="flex-1">{model.provider}</span>
                <span className="text-[11px] opacity-60">{tUi(image ? '图片' : '视频')}</span>
                {selected && <Check size={13} />}
            </button>;
        })}
    </>;
}
