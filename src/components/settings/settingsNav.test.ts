import { expect, it, vi } from 'vitest';
import { SETTINGS_NAV_GROUPS, SETTINGS_NAV_ITEMS, SETTINGS_PAGE_TITLES, filterSettingsNav } from './settingsNav';
import { DEFAULT_API_CONFIGS } from '../../config/api.constants';
import {
    HUNYUAN_3D_PRO_FAL_MODEL_ID,
    HUNYUAN_3D_RAPID_FAL_MODEL_ID,
    HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
} from '../../utils/hunyuan3dFal';
import { TRIPO_H3_FAL_MODEL_ID } from '../../utils/tripo3dFal';
const { setStudioView } = vi.hoisted(() => ({ setStudioView: vi.fn() }));
vi.mock('../../app/studioShell/studioShellStore', () => ({ setStudioView }));
import {
    closeSettingsPanel,
    consumeSettingsTabHint,
    getSettingsOpen,
    isSettingsPanelTabHint,
    openStorageManagePanel,
} from '../../utils/settingsStorageModalStore';

it('includes canvas and model settings without the duplicate storage page', () => {
    expect(SETTINGS_NAV_ITEMS.map((item) => item.id)).toEqual([
        'Privacy',
        'Canvas',
        'ApiAccess',
        'Chat',
        'Image',
        'Video',
        '3D',
        'Music',
        'Speech',
        'Directories',
        'Network',
        'Language',
    ]);
    expect(SETTINGS_NAV_ITEMS.map((item) => item.label)).toEqual([
        '隐私',
        '画布功能',
        'API 接入',
        '对话',
        '绘画',
        '视频',
        '3D',
        '音乐',
        '语音',
        '存储',
        '网络',
        '语言',
    ]);
    for (const item of SETTINGS_NAV_ITEMS) {
        expect(isSettingsPanelTabHint(item.id)).toBe(true);
        expect(SETTINGS_PAGE_TITLES[item.id]).toBe(item.label);
    }
    expect(isSettingsPanelTabHint('通用')).toBe(false);
    expect(isSettingsPanelTabHint('账号管理')).toBe(false);
    expect(isSettingsPanelTabHint('Storage')).toBe(false);
    expect(filterSettingsNav('HTTP/1.0')).toEqual(['Network']);
    expect(filterSettingsNav('缓存')).toEqual(['Directories']);
});

it('groups settings without changing the original order', () => {
    expect(SETTINGS_NAV_GROUPS.flatMap((group) => group.ids)).toEqual(SETTINGS_NAV_ITEMS.map((item) => item.id));
});

it('filters settings navigation by label and keywords', () => {
    expect(filterSettingsNav('  ')).toEqual(SETTINGS_NAV_ITEMS.map((item) => item.id));
    expect(filterSettingsNav('截图')).toEqual(['Privacy']);
    expect(filterSettingsNav('封面')).toEqual(['Privacy']);
    expect(filterSettingsNav('主题')).toEqual([]);
    expect(filterSettingsNav('宠物')).toEqual(['Canvas']);
    expect(filterSettingsNav('不存在的设置项')).toEqual([]);
});

it('lists Hunyuan Fal models on the 3D settings tab only', () => {
    const threeDIds = DEFAULT_API_CONFIGS.filter((item) => item.type === '3D').map((item) => item.id);
    expect(threeDIds).toEqual([
        HUNYUAN_3D_PRO_FAL_MODEL_ID,
        HUNYUAN_3D_RAPID_FAL_MODEL_ID,
        HUNYUAN_3D_SMART_TOPOLOGY_FAL_MODEL_ID,
        TRIPO_H3_FAL_MODEL_ID,
        'abot-world-0-fal',
    ]);
    expect(DEFAULT_API_CONFIGS.some((item) => item.id === HUNYUAN_3D_PRO_FAL_MODEL_ID && item.type === 'Image')).toBe(
        false,
    );
});

it('routes the legacy storage entry to materials without opening settings', async () => {
    openStorageManagePanel();
    await vi.waitFor(() => expect(setStudioView).toHaveBeenCalledWith('materials'));
    expect(getSettingsOpen()).toBe(false);
    expect(consumeSettingsTabHint()).toBe(null);
    closeSettingsPanel();
    expect(getSettingsOpen()).toBe(false);
});
