import { button, choice, color, group, input, range, seed, toggle } from './fields';
import { rad, rngFrom } from './math';
import type { PatternGenerator } from './types';

export const barcode: PatternGenerator = {
    meta: { id: 'barcode', label: '条形码', designSize: { width: 2000, height: 360 }, background: '#e9e4db' },
    groups: [
        group('内容与排版', input('text', '条码内容'), toggle('hideText', '隐藏文字'), choice('barAlign', '对齐方式', [['left', '左对齐'], ['center', '居中']]), { type: 'note', text: '生成用于视觉设计的装饰条码，不作为商品识别码。' }),
        group('条带几何', range('moduleWidth', '基本宽度', .5, 8, .5), range('margin', '左右留白', 0, 400), range('offsetY', '顶部偏移', 0, 240), range('barHeight', '条带高度', 4, 320), range('barBleed', '条带扩展', 0, 2, .1), range('cornerRadius', '圆角', 0, 10), range('skew', '倾斜角度', -30, 30)),
        group('色彩与节奏', color('barColor', '条带颜色'), color('textColor', '文字颜色'), range('fontSize', '文字大小', 4, 64), range('textOffsetY', '文字间距', 0, 60), range('heightJitter', '高度扰动', 0, 80), seed(), button('randomize', '随机节奏')),
    ],
    defaults: () => ({ text: 'ATELIER / 001', hideText: false, barAlign: 'center', moduleWidth: 6, margin: 90, offsetY: 58, barHeight: 182, barBleed: 0, cornerRadius: 0, skew: 0, barColor: '#393d42', textColor: '#595b5f', fontSize: 26, textOffsetY: 32, seed: 41, heightJitter: 24 }),
    render(d, s, e) {
        const random = rngFrom(`${s.text}:${s.seed}`), widths: number[] = [2, 1, 2, 2, 1, 1];
        for (const char of String(s.text).slice(0, 160)) { const value = char.codePointAt(0)!; for (let bit = 0; bit < 8; bit += 2) widths.push(1 + ((value >>> bit) & 3), 1 + ((value >>> (bit + 1)) & 1)); }
        widths.push(3, 1, 1, 2, 2);
        const natural = widths.reduce((a, b) => a + b, 0) * s.moduleWidth, scale = Math.min(1, (e.width - 2 * s.margin) / Math.max(1, natural));
        const width = natural * scale; let x = s.barAlign === 'center' ? (e.width - width) / 2 : s.margin;
        widths.forEach((unit, i) => {
            const w = unit * s.moduleWidth * scale;
            if (i % 2 === 0) { const h = Math.max(1, s.barHeight - random() * s.heightJitter), shift = Math.tan(rad(s.skew)) * h;
                if (s.skew) d.path(`M${x + shift} ${s.offsetY}h${w + s.barBleed}l${-shift} ${h}h${-w - s.barBleed}Z`, { fill: s.barColor });
                else d.rect(x, s.offsetY, w + s.barBleed, h, { fill: s.barColor }, s.cornerRadius);
            }
            x += w;
        });
        if (!s.hideText) d.text(String(s.text), s.barAlign === 'center' ? e.cx : s.margin + width / 2, s.offsetY + s.barHeight + s.textOffsetY + s.fontSize / 2, s.fontSize, s.textColor);
    },
    randomize(s) { s.seed = 1 + Math.floor(Math.random() * 99999); s.heightJitter = Math.floor(Math.random() * 65); },
};
