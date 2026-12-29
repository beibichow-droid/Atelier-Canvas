import { useState } from 'react';
import { ArrowUpRight, AudioLines, Image, MessageSquare, Video } from 'lucide-react';
import { openProviderWebsite } from './openProviderWebsite';
import { PromotionTypewriter } from './PromotionTypewriter';
import { PromotionSurface } from './PromotionMotion';
import soonStudioLogo from './logos/soonstudio.png';
import './soonStudioPromotion.css';

const SOON_STUDIO_URL = 'https://soonstudio.ai/';
const SOON_STUDIO_PHRASES = [
    { lang: 'zh-CN', lines: ['为下一次创作，', '找到对的模型。'] },
    { lang: 'en', lines: ['Your next creation,', 'the right model.'] },
    { lang: 'ko', lines: ['다음 창작을 위한', '알맞은 모델.'] },
    { lang: 'ja', lines: ['次の創作に、', '最適なモデルを。'] },
] as const;

export function SoonStudioPromotion() {
    const [error, setError] = useState('');
    return <PromotionSurface className="api-soon" label="SoonStudio 多模态 API 平台推广">
        <header className="api-soon-brand">
            <img className="api-soon-logo" src={soonStudioLogo} alt="SoonStudio" />
            <div><strong>Soon<span>Studio</span></strong><p>超速空间站 · 多模态 API 平台</p></div>
            <span className="api-soon-ad-label">推广</span>
        </header>
        <div className="api-soon-intro">
            <div>
                <h3><PromotionTypewriter phrases={SOON_STUDIO_PHRASES} /></h3>
                <p className="api-soon-description">把多模态模型能力，接入同一条创作流程。</p>
            </div>
            <div className="api-soon-capabilities">
                <p>模型能力</p>
                <div className="api-soon-modalities" aria-label="四类模型能力">
                    <span><MessageSquare size={17} /><span className="api-promo-ambient-copy">文本</span></span>
                    <span><Image size={17} /><span className="api-promo-ambient-copy">图像</span></span>
                    <span><Video size={17} /><span className="api-promo-ambient-copy">视频</span></span>
                    <span><AudioLines size={17} /><span className="api-promo-ambient-copy">音频</span></span>
                </div>
            </div>
        </div>
        <ol className="api-soon-workflow" aria-label="从模型探索到应用接入">
            <li><span>01</span><strong>发现模型</strong><p>按能力浏览目录，找到适合的模型</p></li>
            <li><span>02</span><strong>在线试跑</strong><p>在 Playground 体验，再接入工作流</p></li>
            <li><span>03</span><strong>连接创作</strong><p>通过 API 与画布，将想法付诸实践</p></li>
        </ol>
        <footer className="api-soon-footer">
            <p>从一个想法，<br /><strong>到一套工作流。</strong></p>
            <a href={SOON_STUDIO_URL} target="_blank" rel="noopener noreferrer" onClick={(event) => {
                event.preventDefault(); setError('');
                void openProviderWebsite(SOON_STUDIO_URL).catch(() => setError('无法打开官网，请稍后重试。'));
            }}>探索 SoonStudio<ArrowUpRight size={17} /></a>
        </footer>
        {error && <p className="api-soon-error" role="alert">{error}</p>}
    </PromotionSurface>;
}
