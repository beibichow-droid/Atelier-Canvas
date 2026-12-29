import type { SettingsPanelTabHint } from '../../utils/settingsStorageModalStore';
import { tUi } from '../../i18n/uiLanguage';

export type SettingsNavId = SettingsPanelTabHint;

export const SETTINGS_NAV_ITEMS: readonly { id: SettingsNavId; label: string }[] = [
    { id: 'Privacy', label: '隐私' },
    { id: 'Canvas', label: '画布功能' },
    { id: 'ApiAccess', label: 'API 接入' },
    { id: 'Chat', label: '对话' },
    { id: 'Image', label: '绘画' },
    { id: 'Video', label: '视频' },
    { id: '3D', label: '3D' },
    { id: 'Music', label: '音乐' },
    { id: 'Speech', label: '语音' },
    { id: 'Directories', label: '存储' },
    { id: 'Network', label: '网络' },
    { id: 'Language', label: '语言' },
];

export const SETTINGS_NAV_GROUPS: readonly { id: string; label: string; ids: readonly SettingsNavId[] }[] = [
    { id: 'workspace', label: '工作区', ids: ['Privacy', 'Canvas'] },
    { id: 'models', label: '模型服务', ids: ['ApiAccess'] },
    { id: 'create', label: '创作', ids: ['Chat', 'Image', 'Video', '3D', 'Music', 'Speech'] },
    { id: 'system', label: '系统', ids: ['Directories', 'Network', 'Language'] },
];

export const SETTINGS_PAGE_TITLES: Record<SettingsNavId, string> = {
    Privacy: '隐私',
    Canvas: '画布功能',
    ApiAccess: 'API 接入',
    Chat: '对话',
    Image: '绘画',
    Video: '视频',
    '3D': '3D',
    Music: '音乐',
    Speech: '语音',
    Directories: '存储',
    Network: '网络',
    Language: '语言',
};

const SETTINGS_NAV_KEYWORDS: Record<SettingsNavId, string> = {
    Privacy: '隐私模式 截图 分享 封面 名称',
    Canvas: '画布 网格 吸附 节点 背景 工具 令牌 代理 图床 桌宠 宠物 即梦 Codex 超清 通知 任务完成 系统 Windows',
    ApiAccess: 'API 接入 服务商 模型 自定义 接口 密钥 New API Responses',
    Chat: '对话 聊天 模型 API Key 密钥',
    Image: '绘画 图片 生图 模型',
    Video: '视频 生视频 模型',
    '3D': '三维 模型 网格',
    Music: '音乐 作曲 模型',
    Speech: '语音 TTS 听写 配音',
    Directories: '目录 缓存 下载 文件夹 自动保存 项目 内存',
    Network: '网络 连接 代理 协议 兼容 HTTP/2 HTTP/1.1 HTTP/1.0 network proxy VPN',
    Language: '语言 中文 英文 日文 韩文 language English 日本語 한국어',
};

function normalizeSettingsQuery(value: string): string {
    return value.trim().toLowerCase().replace(/\s+/g, '');
}

export function filterSettingsNav(query: string): SettingsNavId[] {
    const needle = normalizeSettingsQuery(query);
    if (!needle) return SETTINGS_NAV_ITEMS.map((item) => item.id);
    return SETTINGS_NAV_ITEMS.filter((item) => {
        const haystack = normalizeSettingsQuery(`${item.label} ${tUi(item.label)} ${SETTINGS_NAV_KEYWORDS[item.id]}`);
        return haystack.includes(needle);
    }).map((item) => item.id);
}
