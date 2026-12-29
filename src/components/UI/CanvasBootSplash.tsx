import React, { useEffect, useState } from 'react';
import brandLogoOnDark from '../../assets/brand-logo.png';
import brandLogoOnLight from '../../assets/brand-logo-dark.png';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const PLAY_MS = 1400;
const FADE_MS = 360;
const BOOTING_ATTR = 'data-canvas-booting';

/** logo 那条“∩ + 圈”线条的放大版；CSS 里 offset-path 用的是同一条，改动需两边同步。 */
const TRACK_PATH =
  'M12 92 C40 30 90 30 112 72 C124 94 150 96 168 84 C190 72 198 40 176 30 '
  + 'C156 21 136 40 146 60 C154 76 180 90 200 92 C212 93 222 92 232 92';

function clearBootingAttr() {
  document.documentElement.removeAttribute(BOOTING_ATTR);
}

if (typeof document !== 'undefined') {
  clearBootingAttr();
}

/** 画布代码块加载期间占位底图开始的时刻；启动动画接手时按它续上两侧点缀的进度。 */
let backdropSince = 0;

type GlyphKind = 'plus' | 'ring' | 'spark' | 'dot' | 'pixel';
type Glyph = { kind: GlyphKind; x: number; y: number; size: number; tone?: 'warm' | 'cool' };

/** 两侧点缀，坐标为整个画布框的百分比，避开中间点阵区域。 */
const DECOR: { side: 'left' | 'right'; glyphs: Glyph[] }[] = [
  {
    side: 'left',
    glyphs: [
      { kind: 'plus', x: 16, y: 30, size: 12 },
      { kind: 'pixel', x: 9, y: 43, size: 6 },
      { kind: 'ring', x: 24, y: 45, size: 11, tone: 'cool' },
      { kind: 'spark', x: 13, y: 59, size: 14, tone: 'warm' },
      { kind: 'dot', x: 22, y: 71, size: 5 },
    ],
  },
  {
    side: 'right',
    glyphs: [
      { kind: 'dot', x: 79, y: 25, size: 5 },
      { kind: 'spark', x: 86, y: 33, size: 13, tone: 'cool' },
      { kind: 'pixel', x: 91, y: 48, size: 6 },
      { kind: 'plus', x: 77, y: 55, size: 10 },
      { kind: 'ring', x: 87, y: 66, size: 12, tone: 'warm' },
    ],
  },
];

const GlyphSvg: React.FC<{ kind: GlyphKind; size: number }> = ({ kind, size }) => (
  <svg viewBox="0 0 12 12" width={size} height={size} shapeRendering={kind === 'plus' || kind === 'pixel' ? 'crispEdges' : undefined}>
    {kind === 'plus' ? <path d="M5 1h2v4h4v2H7v4H5V7H1V5h4z" fill="currentColor" /> : null}
    {kind === 'pixel' ? <rect x="2" y="2" width="8" height="8" fill="currentColor" /> : null}
    {kind === 'ring' ? <circle cx="6" cy="6" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" /> : null}
    {kind === 'spark' ? <path d="M6 0L7.2 4.8 12 6 7.2 7.2 6 12 4.8 7.2 0 6 4.8 4.8z" fill="currentColor" /> : null}
    {kind === 'dot' ? <circle cx="6" cy="6" r="4" fill="currentColor" /> : null}
  </svg>
);

/** 点阵 + 两侧点缀。占位层和启动动画共用，offsetMs 让点缀动画接着占位层的进度播，不重来。 */
const CanvasBootBackdrop: React.FC<{ offsetMs: number; wave?: boolean }> = ({ offsetMs, wave }) => (
  <div
    className="canvas-boot-backdrop"
    aria-hidden
    style={{ '--boot-decor-offset': `${-Math.round(offsetMs)}ms` } as React.CSSProperties}
  >
    <div className="canvas-boot-dot-field">
      <div className="canvas-boot-dot-layer canvas-boot-dot-layer-base" />
      {wave ? <div className="canvas-boot-dot-layer canvas-boot-dot-layer-wave" /> : null}
    </div>
    {DECOR.map(({ side, glyphs }) => (
      <div key={side} className={`canvas-boot-decor-side is-${side}`}>
        {glyphs.map((g, i) => (
          <span
            key={i}
            className={`canvas-boot-glyph is-${g.kind}${g.tone ? ` is-${g.tone}` : ''}`}
            style={{
              left: `${g.x}%`,
              top: `${g.y}%`,
              '--d': `${i * 70 + (side === 'right' ? 35 : 0)}ms`,
              '--f': `${(i * 0.45).toFixed(2)}s`,
            } as React.CSSProperties}
          >
            <GlyphSvg kind={g.kind} size={g.size} />
          </span>
        ))}
      </div>
    ))}
  </div>
);

/** 画布代码块还在加载时的占位（StudioRoot 的 Suspense fallback），避免画布框先黑一下。 */
export const CanvasBootPlaceholder: React.FC<{ isDark: boolean }> = ({ isDark }) => {
  if (!backdropSince) backdropSince = performance.now();
  return (
    <div className={`canvas-boot-splash is-waiting${isDark ? ' is-dark' : ''}`} aria-hidden>
      <CanvasBootBackdrop offsetMs={0} />
    </div>
  );
};

/** Claude 风像素小机器人，两组腿逐帧交替跑。 */
const BootBot: React.FC = () => (
  <svg className="canvas-boot-bot-svg" viewBox="0 0 14 9" width="28" height="18" shapeRendering="crispEdges">
    <rect className="canvas-boot-bot-skin" x="2" y="0" width="10" height="6" />
    <rect className="canvas-boot-bot-skin" x="0" y="2" width="2" height="2" />
    <rect className="canvas-boot-bot-skin" x="12" y="2" width="2" height="2" />
    <g className="canvas-boot-bot-eyes">
      <rect x="4" y="2" width="1" height="2" />
      <rect x="9" y="2" width="1" height="2" />
    </g>
    <g className="canvas-boot-bot-legs canvas-boot-bot-legs-a">
      <rect x="3" y="6" width="1" height="3" />
      <rect x="5" y="6" width="1" height="3" />
      <rect x="8" y="6" width="1" height="3" />
      <rect x="10" y="6" width="1" height="3" />
    </g>
    <g className="canvas-boot-bot-legs canvas-boot-bot-legs-b">
      <rect x="2" y="6" width="1" height="2" />
      <rect x="6" y="6" width="1" height="2" />
      <rect x="7" y="6" width="1" height="2" />
      <rect x="11" y="6" width="1" height="2" />
    </g>
  </svg>
);

/**
 * 画布框内启动动画。盖住画布浮层（切换器 / 小地图 / 底部工具 / 对话），
 * 不盖 Studio 侧栏。小机器人沿 logo 线条跑一圈把线画出来 → 线条收成 logo →
 * 后空翻落在 logo 上 → 整层放大淡出进画布。只动 transform / opacity / offset，点击可跳过。
 */
export const CanvasBootSplash: React.FC<{ isDark: boolean }> = ({ isDark }) => {
    useUiLanguage();
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (gone) {
      clearBootingAttr();
      return;
    }
    document.documentElement.setAttribute(BOOTING_ATTR, '');
    const hide = window.setTimeout(() => setLeaving(true), PLAY_MS);
    return () => {
      window.clearTimeout(hide);
      clearBootingAttr();
    };
  }, [gone]);

  useEffect(() => {
    if (!leaving) return;
    // 画布浮层和淡出同时回来，盖层退完时它们已经在位，不会再闪一下
    clearBootingAttr();
    const goneTimer = window.setTimeout(() => setGone(true), FADE_MS);
    return () => window.clearTimeout(goneTimer);
  }, [leaving]);

  // 只在首次渲染取一次：占位层已经播到哪，点缀就从哪接着播
  const [decorOffset] = useState(() => (backdropSince ? performance.now() - backdropSince : 0));

  if (gone) return null;

  const title = Array.from(tUi("桥豆麻衣酱"));

  return (
    <div
      className={`canvas-boot-splash${isDark ? ' is-dark' : ''}${leaving ? ' is-leaving' : ''}`}
      role="status"
      aria-label={tUi("画布加载中")}
      onClick={() => setLeaving(true)}
    >
      <CanvasBootBackdrop offsetMs={decorOffset} wave />
      <div className="canvas-boot-splash__inner">
        <div className="canvas-boot-stage">
          <svg className="canvas-boot-track" viewBox="0 0 240 120" width="240" height="120" aria-hidden>
            <path d={TRACK_PATH} pathLength={100} />
          </svg>
          <div className="canvas-boot-logo" aria-hidden>
            <img
              src={isDark ? brandLogoOnDark : brandLogoOnLight}
              alt=""
              draggable={false}
            />
          </div>
          <div className="canvas-boot-rider" aria-hidden>
            <div className="canvas-boot-rider-hop">
              <BootBot />
            </div>
          </div>
        </div>
        <p className="canvas-boot-title">
          {title.map((char, i) => (
            <span key={i} className="canvas-boot-title-char" style={{ '--i': i } as React.CSSProperties}>
              {char}
            </span>
          ))}
        </p>
      </div>
    </div>
  );
};
