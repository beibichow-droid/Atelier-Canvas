import { useState, type MouseEvent } from 'react';
import { ArrowUpRight, Cpu, Gift } from 'lucide-react';
import { openProviderWebsite } from './openProviderWebsite';
import { PromotionTypewriter } from './PromotionTypewriter';
import { PromotionNumber, PromotionSurface } from './PromotionMotion';
import metasoLogo from './logos/metaso.jpg';

const METASO_URL = 'https://metaso.cn/minimax-h3/?s=Madax';
const METASO_PHRASES = [
    { lang: 'zh-CN', lines: ['视频生成1分钱一秒'] },
    { lang: 'en', lines: ['Video generation from ¥0.01/sec'] },
    { lang: 'ko', lines: ['초당 0.01위안부터 시작하는 영상 생성'] },
    { lang: 'ja', lines: ['1秒0.01元からの動画生成'] },
] as const;

export function MetasoPromotion() {
    const [error, setError] = useState('');
    const openRegistration = (event: MouseEvent<HTMLAnchorElement>) => {
        event.preventDefault();
        setError('');
        void openProviderWebsite(METASO_URL).catch(() => setError('无法打开官网，请稍后重试。'));
    };

    return <PromotionSurface className="api-metaso" label="秘塔科技 MiniMax H3 推广">
        <header className="api-metaso-brand">
            <img className="api-metaso-logo" src={metasoLogo} alt="秘塔 META SOTA" />
            <strong>视频生成 API｜秘塔科技</strong>
            <span className="api-metaso-ad-label">推广</span>
        </header>
        <div className="api-metaso-intro">
            <div>
                <p className="api-metaso-eyebrow"><PromotionTypewriter phrases={METASO_PHRASES} /></p>
                <h3>MiniMax <span>H3</span></h3>
                <p className="api-metaso-description">我们准备了 8000 张 GPU 支撑服务。</p>
            </div>
            <div className="api-metaso-duration" aria-label="支持直出 30 秒视频">
                <span>支持直出</span><p><strong><PromotionNumber value="30" /></strong><span>秒视频</span></p>
            </div>
        </div>
        <div className="api-metaso-prices" aria-label="视频生成价格">
            <div><span className="api-metaso-resolution">768P <span>低至</span></span><p><strong><PromotionNumber value="0.01" /></strong><span>元 / 秒</span></p></div>
            <div><span className="api-metaso-resolution">1080P <span>低至</span></span><p><strong><PromotionNumber value="0.016" /></strong><span>元 / 秒</span></p></div>
        </div>
        <div className="api-metaso-features">
            <div><Cpu size={18} /><strong>API 兼容 OpenAI 协议、ComfyUI</strong><span>比本地部署还便宜。</span></div>
            <div><Gift size={18} /><strong>HappyWan</strong><span>限时折扣：<b>5.8折！</b></span></div>
        </div>
        <div className="api-metaso-bottom">
            <p className="api-metaso-registration">通过<a href={METASO_URL} target="_blank" rel="noopener noreferrer" onClick={openRegistration}>专属链接注册</a>，即可享受赠送额度及专属优惠。</p>
            <footer className="api-metaso-footer">
                <a href={METASO_URL} target="_blank" rel="noopener noreferrer" onClick={openRegistration}>专属注册 · 领额度<ArrowUpRight size={18} /></a>
            </footer>
        </div>
        <p className="api-metaso-fineprint">实际计费与活动规则以秘塔官网为准。</p>
        {error && <p className="api-access-error" role="alert">{error}</p>}
    </PromotionSurface>;
}
