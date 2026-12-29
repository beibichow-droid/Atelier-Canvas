import { describe, expect, it } from 'vitest';
import {
  inferCharacterNameFromCanvasAction,
  isUntitledCanvasName,
} from './canvasAutoProjectName';

describe('isUntitledCanvasName', () => {
  it('recognizes empty and numbered untitled project/canvas names', () => {
    expect(isUntitledCanvasName('')).toBe(true);
    expect(isUntitledCanvasName('   ')).toBe(true);
    expect(isUntitledCanvasName(null)).toBe(true);
    expect(isUntitledCanvasName('未命名项目')).toBe(true);
    expect(isUntitledCanvasName('未命名项目 2')).toBe(true);
    expect(isUntitledCanvasName('未命名画布')).toBe(true);
    expect(isUntitledCanvasName('未命名画布 3')).toBe(true);
    expect(isUntitledCanvasName('Untitled')).toBe(true);
    expect(isUntitledCanvasName('Untitled Project 2')).toBe(true);
    expect(isUntitledCanvasName('Untitled Canvas #4')).toBe(true);
  });

  it('rejects real custom character/project names', () => {
    expect(isUntitledCanvasName('林溪')).toBe(false);
    expect(isUntitledCanvasName('沈知')).toBe(false);
    expect(isUntitledCanvasName('示例角色测试')).toBe(false);
    expect(isUntitledCanvasName('未命名项目·林溪')).toBe(false);
  });
});

describe('inferCharacterNameFromCanvasAction', () => {
  it('prefers explicit projectName / roleName / characterName / _autoProjectName', () => {
    expect(inferCharacterNameFromCanvasAction('gen_image', {
      projectName: '林溪',
      nodeName: '【沈知】正面全身',
    })).toBe('林溪');
    expect(inferCharacterNameFromCanvasAction('create_node', {
      roleName: '陆川',
    })).toBe('陆川');
    expect(inferCharacterNameFromCanvasAction('write_text', {
      characterName: '云舒',
    })).toBe('云舒');
    expect(inferCharacterNameFromCanvasAction('gen_image', {
      _autoProjectName: '顾明',
      nodeName: '正面全身',
    })).toBe('顾明');
  });

  it('extracts character names from common nodeName patterns', () => {
    expect(inferCharacterNameFromCanvasAction('write_text', { nodeName: '角色卡 · 林溪' })).toBe('林溪');
    expect(inferCharacterNameFromCanvasAction('write_text', { nodeName: '日常 Prompt · 沈知' })).toBe('沈知');
    expect(inferCharacterNameFromCanvasAction('write_text', { nodeName: '设计图提示词 · 白露 · 3:2 四视图' })).toBe('白露');
    expect(inferCharacterNameFromCanvasAction('write_text', { nodeName: '剧本 · 《风起时》（云舒）' })).toBe('云舒');
    expect(inferCharacterNameFromCanvasAction('gen_image', { nodeName: '林溪 · 3:2 四视图' })).toBe('林溪');
    expect(inferCharacterNameFromCanvasAction('gen_image', { nodeName: '【沈知】正面全身' })).toBe('沈知');
    expect(inferCharacterNameFromCanvasAction('gen_image', { nodeName: 'A1_云舒_证件照' })).toBe('云舒');
    expect(inferCharacterNameFromCanvasAction('gen_image', { nodeName: 'O1-白露-战术装' })).toBe('白露');
  });

  it('picks the majority character name across batch_actions steps', () => {
    expect(inferCharacterNameFromCanvasAction('batch_actions', {
      actions: [
        { action: 'gen_image', payload: { nodeName: 'A1_沈知_证件照' } },
        { action: 'gen_image', payload: { nodeName: '【林溪】正面全身' } },
        { action: 'gen_image', payload: { nodeName: '林溪 · 3:2 四视图' } },
        { action: 'write_text', payload: { nodeName: '角色卡 · 林溪' } },
      ],
    })).toBe('林溪');
  });

  it('falls back to explicit text headers or labels', () => {
    expect(inferCharacterNameFromCanvasAction('write_text', {
      nodeName: '节点',
      text: '# 角色卡 · 林溪\n\n基础设定...',
    })).toBe('林溪');
    expect(inferCharacterNameFromCanvasAction('gen_image', {
      prompt: '角色名：陆川，男主，185cm 宽肩挺拔...',
    })).toBe('陆川');
  });

  it('returns null for generic asset labels without a character name', () => {
    expect(inferCharacterNameFromCanvasAction('gen_image', { nodeName: '正面全身' })).toBeNull();
    expect(inferCharacterNameFromCanvasAction('gen_image', { nodeName: '场景空镜' })).toBeNull();
    expect(inferCharacterNameFromCanvasAction('gen_image', { nodeName: '3:2 四视图' })).toBeNull();
    expect(inferCharacterNameFromCanvasAction('gen_image', { nodeName: '未命名项目 · 正面全身' })).toBeNull();
  });
});
