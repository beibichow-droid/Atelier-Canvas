import brandLogo from '../../assets/window-icon.png';
import { creatorHeatLevel, creatorMetricValue, type CreatorMetric, type CreatorSummary } from '../../utils/creatorStats';
import { DEFAULT_CREATOR_PROFILE, type CreatorProfile } from './studioCreatorProfile';
import { getUiLocale, tUi } from '../../i18n/uiLanguage';
import { creatorTheme, creatorThemeArtwork, creatorThemeColors, type CreatorThemeId } from './studioCreatorTheme';

export const CREATOR_METRICS: Record<CreatorMetric, string> = { works: '创作', images: '图片', videos: '视频', tokens: 'Token' };
export const CREATOR_ACTIVITY_LABELS: Record<CreatorMetric, string> = { works: '创作活动', images: '图片活动', videos: '视频活动', tokens: 'Token 活动' };
export { CREATOR_COLORS } from './studioCreatorTheme';

const shareImages = new Map<string, Promise<HTMLImageElement>>();
function loadImage(src: string): Promise<HTMLImageElement> {
    const cached = shareImages.get(src);
    if (cached) { shareImages.delete(src); shareImages.set(src, cached); return cached; }
    const image = new Image(); image.src = src;
    const pending = image.decode().then(() => image).catch(error => {
        if (shareImages.get(src) === pending) shareImages.delete(src);
        throw error;
    });
    shareImages.set(src, pending);
    if (shareImages.size > 8) shareImages.delete(shareImages.keys().next().value!);
    return pending;
}
export async function renderCreatorShare(profile: CreatorProfile, summary: CreatorSummary, metric: CreatorMetric, rangeLabel: string, themeId: CreatorThemeId = 'original'): Promise<Blob> {
    const theme = creatorTheme(themeId), styled = theme.id !== 'original';
    const [logo, avatar, artwork] = await Promise.all([loadImage(brandLogo), profile.avatar ? loadImage(profile.avatar) : Promise.resolve(null), styled ? loadImage(creatorThemeArtwork(theme.id)) : Promise.resolve(null)]);
    const locale = getUiLocale();
    const number = new Intl.NumberFormat(locale);
    const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
    const count = (value: number) => value >= 10000 ? compact.format(value) : number.format(value);
    const month = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short' });
    const date = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' });
    const fontFamily = locale === 'ja-JP' ? '"Yu Gothic", Meiryo, system-ui, sans-serif' : locale === 'ko-KR' ? '"Malgun Gothic", system-ui, sans-serif' : '"Microsoft YaHei", system-ui, sans-serif';
    const headingFont = styled ? theme.font : fontFamily;
    await document.fonts.ready;
    const name = profile === DEFAULT_CREATOR_PROFILE ? tUi('创作者') : profile.name;
    const bio = profile === DEFAULT_CREATOR_PROFILE || !profile.bio ? tUi('把灵感，变成看得见的作品。') : profile.bio;
    const activity = tUi(CREATOR_ACTIVITY_LABELS[metric]);
    const canvas = document.createElement('canvas'); canvas.width = 2400; canvas.height = 1440;
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('分享图生成失败');
    ctx.scale(2, 2);
    const text = (value: string, x: number, y: number, size = 18, color = theme.muted, weight = 400) => {
        ctx.fillStyle = color; ctx.font = `${weight} ${size}px ${weight >= 600 ? headingFont : fontFamily}`; ctx.fillText(value, x, y);
    };
    const fit = (value: string, width: number, size: number) => {
        ctx.font = `600 ${size}px ${headingFont}`;
        if (ctx.measureText(value).width <= width) return value;
        const shortened = Array.from(value); while (shortened.length && ctx.measureText(shortened.join('') + '…').width > width) shortened.pop();
        return shortened.join('') + '…';
    };
    const round = (x: number, y: number, w: number, h: number, radius: number, fill: string) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); ctx.fill(); };
    ctx.fillStyle = theme.bg; ctx.fillRect(0, 0, 1200, 720);
    if (styled) {
        const square = ['manga', 'minimal', 'ink', 'ukiyoe', 'papercut-red', 'risograph', 'art-deco', 'blueprint', 'pixel-rpg', 'silkscreen-poster', 'engraving'].includes(theme.id);
        const radius = theme.radius ?? (square ? 2 : ['cyber', 'paper-lantern', 'stained-glass', 'watercolor'].includes(theme.id) ? 8 : 20);
        if (theme.id === 'manga' || theme.id === 'cartoon') round(41, 159, 1128, 449, radius, theme.id === 'manga' ? theme.text : theme.line);
        if (theme.id === 'risograph') round(37, 156, 1136, 447, radius, '#ee7972');
        if (theme.id === 'pixel-rpg' || theme.id === 'paper-lantern') round(36, 157, 1136, 447, radius, theme.id === 'pixel-rpg' ? '#101427' : '#0e242e');
        const frameInk = theme.tone === 'dark' ? theme.bg : theme.text;
        if (theme.frame === 'offset') round(38, 157, 1136, 447, radius, frameInk);
        round(32, 151, 1136, 447, radius, theme.panel);
        ctx.strokeStyle = theme.frame === 'offset' ? frameInk : theme.line; ctx.lineWidth = theme.id === 'manga' || theme.id === 'pixel-rpg' || theme.frame === 'offset' ? 3 : 1;
        ctx.beginPath(); ctx.roundRect(32, 151, 1136, 447, radius); ctx.stroke();
        if (theme.frame === 'double' || ['art-deco', 'engraving', 'papercut-red', 'pixel-rpg'].includes(theme.id)) {
            ctx.strokeStyle = theme.id === 'papercut-red' ? theme.accent : theme.line; ctx.lineWidth = 1;
            if (theme.id === 'art-deco') {
                const gold = ctx.createLinearGradient(32, 151, 1168, 598);
                gold.addColorStop(0, '#796039'); gold.addColorStop(.45, '#efd59a'); gold.addColorStop(.55, '#b99555'); gold.addColorStop(1, '#dfbd72');
                ctx.strokeStyle = gold;
            }
            ctx.strokeRect(37, 156, 1126, 437);
        }
        if (theme.frame === 'glass') {
            ctx.save(); ctx.beginPath(); ctx.roundRect(33, 152, 1134, 445, radius); ctx.clip();
            const sheen = ctx.createLinearGradient(32, 151, 1168, 598);
            sheen.addColorStop(0, '#ffffff13'); sheen.addColorStop(.45, '#ffffff00'); sheen.addColorStop(1, '#ffffff06');
            ctx.fillStyle = sheen; ctx.fillRect(32, 151, 1136, 447); ctx.restore();
        }
        if (theme.frame === 'ruled') { ctx.fillStyle = theme.text; ctx.fillRect(32, 151, 1136, 2); }
        if (theme.id === 'blueprint') {
            ctx.save(); ctx.globalAlpha = .12; ctx.strokeStyle = theme.accent; ctx.lineWidth = .5; ctx.beginPath();
            for (let x = 12; x < 1200; x += 20) { ctx.moveTo(x, 0); ctx.lineTo(x, 720); }
            for (let y = 11; y < 720; y += 20) { ctx.moveTo(0, y); ctx.lineTo(1200, y); }
            ctx.stroke(); ctx.restore();
        }
        if (theme.frame === 'paper' || ['watercolor', 'ukiyoe', 'papercut-red', 'risograph', 'engraving', 'ascii-crt'].includes(theme.id)) {
            ctx.save(); ctx.globalAlpha = theme.id === 'ascii-crt' ? .04 : .035; ctx.fillStyle = theme.text;
            for (let y = 2; y < 720; y += theme.id === 'ascii-crt' ? 4 : 7) ctx.fillRect(0, y, 1200, .5);
            ctx.restore();
        }
        if (artwork) {
            ctx.imageSmoothingEnabled = theme.id !== 'pixel-rpg';
            ctx.drawImage(artwork, 800, 0, 400, 300, 982, 30, 166, 124.5);
            ctx.imageSmoothingEnabled = true;
        }
        text(theme.edition, 52, 27, 11, theme.accent, 600);
        if (['cyber', 'music', 'risograph', 'stained-glass', 'silkscreen-poster'].includes(theme.id)) {
            ctx.fillStyle = theme.accent; ctx.fillRect(32, 151, 80, 3);
        }
        if (theme.id === 'silkscreen-poster') round(33, 489, 1134, 108, 0, theme.text);
        if (theme.id === 'ink') { round(834, 62, 28, 34, 1, '#b02e22'); text('印', 838, 86, 20, theme.bg, 600); }
    }
    const avatarRadius = theme.id === 'pixel-rpg' ? 3 : 43;
    round(52, 48, 86, 86, avatarRadius, theme.soft);
    if (avatar) { ctx.save(); ctx.beginPath(); ctx.roundRect(52, 48, 86, 86, avatarRadius); ctx.clip(); ctx.drawImage(avatar, 52, 48, 86, 86); ctx.restore(); }
    else { ctx.textAlign = 'center'; text(Array.from(name)[0] || 'A', 95, 106, 36, theme.accent, 600); ctx.textAlign = 'left'; }
    text(fit(name, styled ? 660 : 620, 30), 156, 84, 30, theme.text, 600);
    text(fit(bio.replace(/\s+/g, ' '), 660, 17), 156, 116, 17);
    ctx.textAlign = 'right';
    if (!styled) text(tUi('本地创作记录'), 1148, 83, 14, theme.muted);
    text(date.format(new Date(`${summary.today}T12:00:00`)), 1148, styled ? 27 : 110, styled ? 12 : 16);
    ctx.textAlign = 'left';
    text(tUi('我的灵感足迹'), 52, 190, 21, theme.text, 600);
    text(`${tUi(rangeLabel)} · ${activity}`, 52, 220, 16);
    ctx.textAlign = 'right'; text(tUi('{0} 天留下了灵感', number.format(summary.activeDays)), 1148, 190, 17); ctx.textAlign = 'left';
    // Same days, metric and values as the profile; only the presentation changes.
    const max = Math.max(1, ...summary.heatmap.map(day => creatorMetricValue(day, metric)));
    const colors = creatorThemeColors(theme, metric);
    summary.heatmap.forEach((day, i) => {
        if (day.date > summary.today) return;
        const value = creatorMetricValue(day, metric), level = creatorHeatLevel(value, max);
        round(52 + Math.floor(i / 7) * 20.75, 253 + i % 7 * 25, 16.75, 19, theme.id === 'cartoon' ? 7 : theme.radius === 0 || ['manga', 'cyber', 'minimal', 'ink', 'ukiyoe', 'papercut-red', 'risograph', 'art-deco', 'blueprint', 'ascii-crt', 'pixel-rpg', 'silkscreen-poster', 'engraving'].includes(theme.id) ? 1 : 4, colors[level]);
    });
    text(month.format(new Date(`${summary.heatmap[0].date}T12:00:00`)), 52, 456, 14);
    ctx.textAlign = 'right'; text(month.format(new Date(`${summary.today}T12:00:00`)), 1148, 456, 14); ctx.textAlign = 'left';
    const stats = [
        [count(summary.total.images), tUi('生成的图片')], [count(summary.total.videos), tUi('生成的视频')],
        [summary.total.reported ? count(summary.total.input + summary.total.output) : '—', tUi('已记录 Token')],
        [tUi('{0} 天', number.format(summary.current)), tUi('当前连续创作')], [tUi('{0} 天', number.format(summary.longest)), tUi('最长连续创作')],
    ];
    stats.forEach(([value, label], i) => {
        const x = 52 + i * 222;
        if (i) { ctx.fillStyle = theme.line; ctx.fillRect(x - 22, 507, 1, 69); }
        text(value, x, 538, 31, theme.id === 'silkscreen-poster' ? theme.bg : theme.text, 600); text(label, x, 574, 16, theme.id === 'silkscreen-poster' ? theme.bg : theme.muted);
    });
    ctx.fillStyle = theme.line; ctx.fillRect(52, 617, 1096, 1);
    text(tUi('每一格，都是灵感留下的回声。'), 52, 657, 17, styled ? theme.accent : '#c5a999');
    text(tUi('Token 仅含已回报用量'), 52, 684, 12, theme.muted);
    ctx.drawImage(logo, 1020, 640, 26, 26);
    text('Atelier', 1057, 661, 24, theme.text, 600);
    return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('分享图生成失败')), 'image/png'));
}
