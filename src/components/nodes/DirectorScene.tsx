/**
 * 镜头工坊共用的小摄影棚：墙、地面、像素云、草丛，中间站着开屏动画那只像素小机器人。
 * 运镜卡片在上面播镜头动画；配色、风格、相机面板用 CSS 变量换色、叠加布景和镜头效果。
 * 图层结构（dmm-cam / dmm-layer.is-*）是运镜动画 CSS 的约定，改动需同步 directorToolbox.css。
 */
import React, { useId } from 'react';

export type SceneVars = Partial<Record<'wallTop' | 'wallBottom' | 'floor' | 'horizon' | 'light' | 'cloud' | 'tuft' | 'tuftDark' | 'bot' | 'shadow', string>>;
const VAR: Record<keyof SceneVars, string> = {
    wallTop: '--s-wall-top', wallBottom: '--s-wall-bottom', floor: '--s-floor', horizon: '--s-horizon', light: '--s-light',
    cloud: '--s-cloud', tuft: '--s-tuft', tuftDark: '--s-tuft-dark', bot: '--s-bot', shadow: '--s-shadow',
};

/** 以 (cx, cy) 为中心缩放 s 倍，再平移 (dx, dy)。 */
export const frame = (s: number, cx = 70, cy = 72, dx = 0, dy = 0) => `translate(${cx + dx} ${cy + dy}) scale(${s}) translate(${-cx} ${-cy})`;

const CLOUD = 'M6 0h8v2h4v2h2v4H0V4h2V2h4z';
const TUFT = 'M0 3h1v3H0zM2 0h1v6H2zM4 2h1v4H4zM6 4h1v2H6z';
/** 每层内容按周期铺满（含左右各一个周期的余量），侧面跟拍平移一个周期即可无缝循环。 */
const tile = (period: number, from: number, to: number) => Array.from({ length: Math.floor((to - from) / period) + 1 }, (_, i) => from + i * period);
const tuft = (x: number, baseY: number, s: number) => `translate(${x} ${baseY - 6 * s}) scale(${s})`;

/** 胶片颗粒：url 来自 DirectorScene 的 over 回调。 */
export const Grain = ({ url, opacity = .2 }: { url: string; opacity?: number }) =>
    <rect className="dmm-grain" width="140" height="112" filter={url} opacity={opacity} />;
/** 四角压暗。 */
export const Vignette = ({ opacity = .4 }: { opacity?: number }) =>
    <rect className="dmm-vignette" x="-12" y="-12" width="164" height="136" rx="30" opacity={opacity} />;

export interface DirectorSceneProps extends Omit<React.SVGProps<SVGSVGElement>, 'style' | 'transform'> {
    /** 静态取景（SVG transform 属性）。 */
    transform?: string;
    /** 取景的 CSS 样式，需要过渡动画时用它代替 transform。 */
    frameStyle?: React.CSSProperties;
    vars?: SceneVars;
    style?: React.CSSProperties;
    /** 墙面上的布景，跟墙一起动。 */
    back?: React.ReactNode;
    /** 画面效果层（颗粒、遮幅、时间戳等），不跟镜头动；回调参数是颗粒滤镜的 url。 */
    over?: React.ReactNode | ((grain: string) => React.ReactNode);
    clouds?: boolean;
    tufts?: boolean;
}

export function DirectorScene({ transform, frameStyle, vars, style, back, over, clouds = true, tufts = true, className, ...rest }: DirectorSceneProps) {
    const uid = useId().replace(/:/g, '');
    const cssVars = Object.fromEntries(Object.entries(vars || {}).map(([key, value]) => [VAR[key as keyof SceneVars], value]));
    return <svg aria-hidden viewBox="0 0 140 112" preserveAspectRatio="xMidYMid slice" className={`director-scene${className ? ` ${className}` : ''}`} style={{ ...cssVars, ...style } as React.CSSProperties} {...rest}>
        <defs>
            <linearGradient id={`${uid}-wall`} x1="0" y1="0" x2="0" y2="72" gradientUnits="userSpaceOnUse">
                <stop offset="0" className="dmm-wall-top" /><stop offset="1" className="dmm-wall-bottom" />
            </linearGradient>
            <filter id={`${uid}-grain`} x="0" y="0" width="100%" height="100%">
                <feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" stitchTiles="stitch" />
                <feColorMatrix type="saturate" values="0" />
            </filter>
        </defs>
        <g className="dmm-frame" transform={transform} style={frameStyle}>
            <g className="dmm-cam">
                <g className="dmm-layer is-room">
                    <rect x="-300" y="-300" width="740" height="372" fill={`url(#${uid}-wall)`} />
                    <rect className="dmm-floor" x="-300" y="72" width="740" height="400" />
                    <rect className="dmm-horizon" x="-300" y="71.6" width="740" height="0.8" />
                    <polygon className="dmm-light" points="44,-2 96,-2 88,9 52,9" />
                    {back}
                </g>
                <g className="dmm-layer is-bg" shapeRendering="crispEdges">
                    {clouds && tile(70, -70, 210).map(x => <g key={x}>
                        <path className="dmm-cloud" d={CLOUD} transform={`translate(${x + 4} 16) scale(1.3)`} />
                        <path className="dmm-cloud" d={CLOUD} transform={`translate(${x + 42} 34) scale(0.85)`} />
                    </g>)}
                </g>
                <g className="dmm-layer is-mid" shapeRendering="crispEdges">
                    {tufts && tile(28, -28, 196).map(x => <g key={x}>
                        <path className="dmm-tuft" d={TUFT} transform={tuft(x + 6, 78, 1)} />
                        <path className="dmm-tuft is-dark" d={TUFT} transform={tuft(x + 19, 75, 0.8)} />
                    </g>)}
                </g>
                <g className="dmm-layer is-subj">
                    <ellipse className="dmm-shadow" cx="70" cy="80.6" rx="11" ry="1.8" />
                    {/* 外层 g 留给 CSS 动画，缩放放在内层 transform 属性上 */}
                    <g className="dmm-bot-pose">
                        <g transform="translate(56 62) scale(2)" shapeRendering="crispEdges">
                            <rect className="director-motion-bot" x="2" y="0" width="10" height="6" />
                            <rect className="director-motion-bot" x="0" y="2" width="2" height="2" />
                            <rect className="director-motion-bot" x="12" y="2" width="2" height="2" />
                            <g className="director-motion-bot-eyes"><rect x="4" y="2" width="1" height="2" /><rect x="9" y="2" width="1" height="2" /></g>
                            <g className="director-motion-bot-legs is-a"><rect x="3" y="6" width="1" height="3" /><rect x="5" y="6" width="1" height="3" /><rect x="8" y="6" width="1" height="3" /><rect x="10" y="6" width="1" height="3" /></g>
                            <g className="director-motion-bot-legs is-b"><rect x="2" y="6" width="1" height="2" /><rect x="6" y="6" width="1" height="2" /><rect x="7" y="6" width="1" height="2" /><rect x="11" y="6" width="1" height="2" /></g>
                        </g>
                    </g>
                </g>
                <g className="dmm-layer is-fg" shapeRendering="crispEdges">
                    {tufts && tile(56, -56, 196).map(x => <g key={x}>
                        <path className="dmm-tuft" d={TUFT} transform={tuft(x + 2, 113, 2.6)} />
                        <path className="dmm-tuft is-dark" d={TUFT} transform={tuft(x + 31, 112, 1.8)} />
                    </g>)}
                </g>
            </g>
        </g>
        {typeof over === 'function' ? over(`url(#${uid}-grain)`) : over}
    </svg>;
}

const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = (channels: number[]) => '#' + channels.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a: string, b: string, t: number) => toHex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));

/** 用一套配色给摄影棚上色：最亮的做墙，中间调做地面，暗部做草丛和影子，最饱和的颜色给机器人。 */
export function paletteSceneVars(colors: string[]): SceneVars {
    const list = colors.filter(c => /^#[0-9a-f]{6}$/i.test(c)).map(hex => {
        const [r, g, b] = rgb(hex);
        return { hex, light: .2126 * r + .7152 * g + .0722 * b, sat: Math.max(r, g, b) - Math.min(r, g, b) };
    });
    if (!list.length) return {};
    const byLight = [...list].sort((a, b) => b.light - a.light);
    const at = (f: number) => byLight[Math.round(f * (byLight.length - 1))].hex;
    const used = new Set([at(0), at(.15), at(.45)]);
    const accent = [...list].filter(c => !used.has(c.hex)).sort((a, b) => b.sat - a.sat)[0]?.hex ?? at(.3);
    const [r, g, b] = rgb(at(1));
    return {
        wallTop: at(0), wallBottom: at(.15), light: mix(at(0), '#ffffff', .5), cloud: mix(at(0), '#ffffff', .6),
        floor: at(.45), horizon: at(.6), tuft: at(.72), tuftDark: at(.88), bot: accent, shadow: `rgba(${r}, ${g}, ${b}, .3)`,
    };
}
