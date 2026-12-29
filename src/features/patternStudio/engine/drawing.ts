import { arc, fmt, polygon, polyline, rad } from './math';
import type { Point } from './types';

type Gradient = { kind: 'linear' | 'radial'; from: string; to: string; angle: number; x: number; y: number; radius: number };
type Texture = { kind: 'dots' | 'hatch'; color: string; spacing: number; width: number; angle: number };
export type Paint = string | Gradient | Texture;
type Style = { fill?: Paint; stroke?: Paint; width?: number; opacity?: number; dash?: number[]; cap?: CanvasLineCap; clip?: string };
type Mark = { kind: 'path'; d: string; style: Style } | { kind: 'text'; text: string; x: number; y: number; size: number; color: string; angle: number } | { kind: 'image'; image: HTMLImageElement; x: number; y: number; width: number; height: number; angle: number };
const escapeXml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!));

/** A drawing owns one list of marks. Preview, SVG and PNG consume that same list. */
export class Drawing {
    readonly marks: Mark[] = [];
    constructor(public width: number, public height: number, public background: string | null = null) {}
    path(d: string, style: Style = {}) { if (d) this.marks.push({ kind: 'path', d, style }); }
    line(points: Point[], style: Style) { this.path(polyline(points), style); }
    circle(x: number, y: number, radius: number, style: Style) { this.path(arc(x, y, radius, 0, Math.PI * 2) + 'Z', style); }
    rect(x: number, y: number, width: number, height: number, style: Style, radius = 0) {
        const r = Math.min(Math.max(0, radius), width / 2, height / 2);
        this.path(`M${fmt(x + r)} ${fmt(y)}h${fmt(width - 2 * r)}q${fmt(r)} 0 ${fmt(r)} ${fmt(r)}v${fmt(height - 2 * r)}q0 ${fmt(r)} ${fmt(-r)} ${fmt(r)}h${fmt(-width + 2 * r)}q${fmt(-r)} 0 ${fmt(-r)} ${fmt(-r)}v${fmt(-height + 2 * r)}q0 ${fmt(-r)} ${fmt(r)} ${fmt(-r)}Z`, style);
    }
    dot(x: number, y: number, r: number, shape: string, style: Style) {
        if (r <= 0) return;
        if (shape === 'circle') this.circle(x, y, r, style);
        else if (shape === 'square') this.rect(x - r, y - r, r * 2, r * 2, style);
        else if (shape === 'cross') {
            this.rect(x - r, y - r / 4, r * 2, r / 2, style); this.rect(x - r / 4, y - r, r / 2, r * 2, style);
        } else this.path(polyline(polygon(x, y, r, shape === 'hexagon' ? 6 : shape === 'triangle' ? 3 : 4), true), style);
    }
    text(text: string, x: number, y: number, size: number, color: string, angle = 0) { this.marks.push({ kind: 'text', text, x, y, size, color, angle }); }
    image(image: HTMLImageElement, x: number, y: number, width: number, height: number, angle = 0) { this.marks.push({ kind: 'image', image, x, y, width, height, angle }); }
    gradient(from: string, to: string, kind: 'linear' | 'radial' = 'linear', angle = 0): Gradient { return { kind, from, to, angle, x: this.width / 2, y: this.height / 2, radius: Math.min(this.width, this.height) / 2 }; }
    texture(kind: 'dots' | 'hatch', color: string, spacing: number, width: number, angle = 0): Texture { return { kind, color, spacing, width, angle }; }
    renderTo(ctx: CanvasRenderingContext2D, options: { matrix?: number[]; scale?: number; background?: string | null } = {}) {
        ctx.save();
        const m = options.matrix || [options.scale || 1, 0, 0, options.scale || 1, 0, 0];
        ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
        ctx.beginPath(); ctx.rect(0, 0, this.width, this.height); ctx.clip();
        const background = options.background === undefined ? this.background : options.background;
        if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, this.width, this.height); }
        const paint = (p: Paint) => {
            if (typeof p === 'string') return p;
            if (p.kind === 'dots' || p.kind === 'hatch') {
                const tile = document.createElement('canvas'); tile.width = tile.height = p.spacing * 4;
                const brush = tile.getContext('2d')!; brush.scale(4, 4); brush.fillStyle = p.color;
                if (p.kind === 'dots') { brush.beginPath(); brush.arc(p.spacing / 2, p.spacing / 2, p.width, 0, Math.PI * 2); brush.fill(); }
                else brush.fillRect(0, p.spacing / 2 - p.width / 2, p.spacing, p.width);
                const pattern = ctx.createPattern(tile, 'repeat')!; pattern.setTransform(new DOMMatrix().rotate(p.angle).scale(.25)); return pattern;
            }
            const gradientPaint = p as Gradient;
            const dx = Math.cos(rad(gradientPaint.angle)) * gradientPaint.radius, dy = Math.sin(rad(gradientPaint.angle)) * gradientPaint.radius;
            const gradient = gradientPaint.kind === 'radial' ? ctx.createRadialGradient(gradientPaint.x, gradientPaint.y, 0, gradientPaint.x, gradientPaint.y, gradientPaint.radius) : ctx.createLinearGradient(gradientPaint.x - dx, gradientPaint.y - dy, gradientPaint.x + dx, gradientPaint.y + dy);
            gradient.addColorStop(0, gradientPaint.from); gradient.addColorStop(1, gradientPaint.to); return gradient;
        };
        for (const mark of this.marks) {
            ctx.save();
            if (mark.kind === 'path') {
                const s = mark.style, path = new Path2D(mark.d);
                if (s.clip) ctx.clip(new Path2D(s.clip), 'evenodd');
                ctx.globalAlpha = s.opacity ?? 1;
                if (s.fill) { ctx.fillStyle = paint(s.fill); ctx.fill(path, 'evenodd'); }
                if (s.stroke && (s.width ?? 1) > 0) { ctx.strokeStyle = paint(s.stroke); ctx.lineWidth = s.width ?? 1; ctx.lineCap = s.cap || 'butt'; ctx.lineJoin = 'round'; ctx.setLineDash(s.dash || []); ctx.stroke(path); }
            } else if (mark.kind === 'text') {
                ctx.translate(mark.x, mark.y); ctx.rotate(rad(mark.angle)); ctx.font = `${mark.size}px ui-monospace, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = mark.color; ctx.fillText(mark.text, 0, 0);
            } else if (mark.angle) {
                ctx.translate(mark.x + mark.width / 2, mark.y + mark.height / 2); ctx.rotate(rad(mark.angle));
                ctx.drawImage(mark.image, -mark.width / 2, -mark.height / 2, mark.width, mark.height);
            } else ctx.drawImage(mark.image, mark.x, mark.y, mark.width, mark.height);
            ctx.restore();
        }
        ctx.restore();
    }
    // PNG assets keep alpha; the preview backdrop is not part of the artwork.
    toCanvas(scale = 1, background: string | null = null) {
        const canvas = document.createElement('canvas'); canvas.width = Math.round(this.width * scale); canvas.height = Math.round(this.height * scale);
        const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('当前环境无法创建绘图画布。');
        this.renderTo(ctx, { scale, background }); return canvas;
    }
    toSvg() {
        const defs: string[] = [], paints = new Map<string, string>(), clips = new Map<string, string>(), images = new Map<string, string>();
        const paint = (p: Paint | undefined) => {
            if (!p) return 'none'; if (typeof p === 'string') return escapeXml(p);
            const key = JSON.stringify(p); if (paints.has(key)) return paints.get(key)!;
            const id = `p${paints.size}`;
            if (p.kind === 'dots' || p.kind === 'hatch') {
                const mark = p.kind === 'dots' ? `<circle cx="${p.spacing / 2}" cy="${p.spacing / 2}" r="${p.width}" fill="${escapeXml(p.color)}"/>` : `<path d="M0 ${p.spacing / 2}H${p.spacing}" stroke="${escapeXml(p.color)}" stroke-width="${p.width}"/>`;
                defs.push(`<pattern id="${id}" patternUnits="userSpaceOnUse" width="${p.spacing}" height="${p.spacing}" patternTransform="rotate(${p.angle})">${mark}</pattern>`);
            } else {
                const g = p as Gradient, dx = Math.cos(rad(g.angle)) * g.radius, dy = Math.sin(rad(g.angle)) * g.radius;
                const stops = `<stop stop-color="${escapeXml(g.from)}"/><stop offset="1" stop-color="${escapeXml(g.to)}"/>`;
                defs.push(g.kind === 'radial' ? `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${g.x}" cy="${g.y}" r="${g.radius}">${stops}</radialGradient>` : `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(g.x - dx)}" y1="${fmt(g.y - dy)}" x2="${fmt(g.x + dx)}" y2="${fmt(g.y + dy)}">${stops}</linearGradient>`);
            }
            paints.set(key, `url(#${id})`); return `url(#${id})`;
        };
        const content = this.marks.map(mark => {
            if (mark.kind === 'path') {
                const s = mark.style;
                if (s.clip && !clips.has(s.clip)) { const id = `c${clips.size}`; clips.set(s.clip, id); defs.push(`<clipPath id="${id}"><path d="${s.clip}" clip-rule="evenodd"/></clipPath>`); }
                return `<path d="${mark.d}" fill="${paint(s.fill)}" fill-rule="evenodd" stroke="${paint(s.stroke)}" stroke-width="${s.width ?? 1}" stroke-linecap="${s.cap || 'butt'}" stroke-linejoin="round" opacity="${s.opacity ?? 1}"${s.dash ? ` stroke-dasharray="${s.dash.join(' ')}"` : ''}${s.clip ? ` clip-path="url(#${clips.get(s.clip)})"` : ''}/>`;
            }
            if (mark.kind === 'text') return `<text transform="translate(${mark.x} ${mark.y}) rotate(${mark.angle})" fill="${escapeXml(mark.color)}" font-family="ui-monospace, monospace" font-size="${mark.size}" text-anchor="middle" dominant-baseline="central">${escapeXml(mark.text)}</text>`;
            if (!images.has(mark.image.src)) {
                const id = `i${images.size}`; images.set(mark.image.src, id);
                defs.push(`<image id="${id}" href="${escapeXml(mark.image.src)}" width="1" height="1" preserveAspectRatio="none"/>`);
            }
            const rotation = mark.angle ? ` rotate(${mark.angle} ${mark.width / 2} ${mark.height / 2})` : '';
            return `<use href="#${images.get(mark.image.src)}" transform="translate(${mark.x} ${mark.y})${rotation} scale(${mark.width} ${mark.height})"/>`;
        }).join('');
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}"><defs>${defs.join('')}</defs>${this.background ? `<rect width="100%" height="100%" fill="${escapeXml(this.background)}"/>` : ''}${content}</svg>`;
    }
}
export const createSurface = ({ width, height, background }: { width: number; height: number; background?: string | null }) => new Drawing(width, height, background ?? null);
