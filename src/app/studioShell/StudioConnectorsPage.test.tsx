import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { StudioConnectorsPage } from './StudioConnectorsPage';

it('renders grouped connectors, filter controls, usage guide, and live status metadata', () => {
    const html = renderToStaticMarkup(createElement(StudioConnectorsPage));
    expect(html).toContain('连接器');
    expect(html).toContain('平面与动效');
    expect(html).toContain('3D 与游戏引擎');
    expect(html).toContain('Photoshop');
    expect(html).toContain('Illustrator');
    expect(html).toContain('After Effects');
    expect(html).toContain('Blender');
    expect(html).toContain('Maya');
    expect(html).toContain('Unreal Engine');
    expect(html).toContain('Unity');
    expect(html).toContain('免插件');
    expect(html).toContain('需桥接插件');
    expect(html).toContain('工程桥接');
    expect(html).toContain('@Photoshop');
    expect(html).toContain('@Illustrator');
    expect(html).toContain('选择并连接');
    expect(html).toContain('用 @ 直接唤起');
    expect(html).toContain('执行并预览检查');
});
