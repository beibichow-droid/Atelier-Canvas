import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionHarnessPresetPopover } from '../components/panels/SessionHarnessPresetPopover';
import { ChatLocalSkillPermissionPopover } from '../components/panels/ChatLocalSkillPermissionPopover';
import { listSessionPresetChoices, saveCustomPreset } from '../utils/sessionHarness';
import { LOCAL_SKILL_PERMISSION_OPTIONS } from '../utils/localSkillPermission';
import { getMediaHostingBackupEnableLabel } from '../utils/mediaHostingBackupStorage';
import { toolbarTip } from '../utils/toolbarTip';
import { initializeUiLanguage, setUiLanguage, type UiLanguage } from './uiLanguage';

beforeEach(async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
    });
    await initializeUiLanguage();
});
afterEach(async () => { await setUiLanguage('zh-CN'); vi.unstubAllGlobals(); });

describe('dynamic interface language gaps', () => {
    it.each([
        ['en', 'Design assistant', 'Ask for approval', 'Doodle brush'],
        ['ja', 'デザインアシスタント', '承認を求める', '落書きブラシ'],
        ['ko', '디자인 도우미', '승인 요청', '낙서 브러시'],
        ['zh-CN', '设计助手', '请求批准', '涂鸦画笔'],
    ])('localizes built-in display labels in %s without changing presets or permission definitions', async (language, preset, approval, brush) => {
        saveCustomPreset({ id: 'my-preset', title: '设计助手', description: '保存', plugins: ['persona'] });
        const before = JSON.stringify({ presets: listSessionPresetChoices(), permissions: LOCAL_SKILL_PERMISSION_OPTIONS });
        await setUiLanguage(language as UiLanguage);
        const builtin = renderToStaticMarkup(<SessionHarnessPresetPopover value="design-assistant" onChange={() => {}} labelLimit={5} />);
        expect(builtin).toContain(`>${preset}</span>`);
        const custom = renderToStaticMarkup(<SessionHarnessPresetPopover value="custom:my-preset" onChange={() => {}} />);
        expect(custom).toContain('title="设计助手 · 保存"');
        const permission = renderToStaticMarkup(<ChatLocalSkillPermissionPopover value="ask" onChange={() => {}} />);
        expect(permission).toContain(`>${approval}</span>`);
        expect(toolbarTip('涂鸦画笔（在空白画布上拖拽手绘）')).toBe(brush);
        expect(JSON.stringify({ presets: listSessionPresetChoices(), permissions: LOCAL_SKILL_PERMISSION_OPTIONS })).toBe(before);
    });

    it('localizes composed cloud-backup labels without changing the selected provider', async () => {
        const key = 'atelier_media_hosting_oss';
        localStorage.setItem(key, JSON.stringify({ provider: 'qiniu' }));
        const before = localStorage.getItem(key);
        await setUiLanguage('ja');
        expect(getMediaHostingBackupEnableLabel(' Chat ')).toBe('Chat のクラウドバックアップを有効化（Qiniu Cloud）');
        expect(getMediaHostingBackupEnableLabel('')).toBe('クラウドバックアップを有効化（Qiniu Cloud）');
        expect(localStorage.getItem(key)).toBe(before);
    });
});
