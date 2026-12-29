import { ChevronDown, Quote, X } from 'lucide-react';
import type { StudioHomeLocalSkillQuote } from './studioHomeLocalSkillMessages';
import { StudioGenerationMedia } from './StudioGenerationMedia';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


export function StudioMessageQuote({ quote, onClear }: { quote: StudioHomeLocalSkillQuote; onClear?: () => void }) {
    useUiLanguage();
    return <div className="studio-message-quote">
        <details>
            <summary>
                <Quote size={14} aria-hidden />
                <strong>{tUi("引用")}</strong>
                <span className="studio-message-quote-snippet">{quote.snippet || tUi("生成的图片")}</span>
                {!!quote.files?.length && <span className="studio-message-quote-media">
                    {quote.files.slice(0, 2).map((file, index) => <span className="studio-message-quote-thumb" key={index}>
                        <StudioGenerationMedia entry={{ id: file._assetId || `${quote.messageId}:${index}`, createdAt: 0, mediaType: 'image', content: file.url || '',
                            originalUrl: file.url || '', thumbnailUrl: file.preview || '', assetId: file._assetId, ossRemoteUrl: file._ossRemoteUrl, generatedImages: [] }} />
                    </span>)}
                    <span>{tUi("{0} 张图片", quote.files.length)}</span>
                </span>}
                <ChevronDown size={12} className="studio-message-quote-chevron" aria-hidden />
            </summary>
            <div className="studio-message-quote-content">{quote.fullContent}</div>
        </details>
        {onClear && <button type="button" aria-label={tUi("取消引用")} title={tUi("取消引用")} onClick={onClear}><X size={14} /></button>}
    </div>;
}
