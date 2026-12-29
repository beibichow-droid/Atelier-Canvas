import { tUi } from '../i18n/uiLanguage';

/**
 * 工具栏 hover 提示：去掉全角/半角括号内的补充说明，仅保留主标题。
 * 半角括号若仅为快捷键（如 V、B）则保留。
 */
export function toolbarTip(text: string): string {
    let s = String(text ?? '').replace(/（[^）]*）/g, '');
    s = s.replace(/\(([^)]*)\)/g, (full, inner: string) => {
        if (/[\u4e00-\u9fff]/.test(inner)) return '';
        return full;
    });
    return tUi(s.replace(/\s+/g, ' ').trim());
}

/** 只保留括号内说明，去掉主标题 */
export function toolbarTipParenOnly(text: string): string {
    const full = String(text ?? '');
    const cn = full.match(/（([^）]*)）/);
    if (cn) return tUi(cn[1].trim());
    const en = full.match(/\(([^)]*)\)/);
    if (en) return tUi(en[1].trim());
    return tUi(full.trim());
}
