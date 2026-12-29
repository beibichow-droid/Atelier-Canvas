import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { LocalModelDownloadPanel } from './LocalModelDownloadPanel';

it('shows bytes and percent only for real downloads, never leftover counts during extraction', () => {
    const progress = { phase: 'downloading', message: 'model.onnx', receivedBytes: 1048576, totalBytes: 2097152 };
    const render = (phase: string, totalBytes = progress.totalBytes) => renderToStaticMarkup(<LocalModelDownloadPanel progress={{ ...progress, phase, totalBytes }} onCancel={() => {}} />);
    expect(render('downloading')).toContain('50% ·');
    expect(render('downloading')).toContain('1.0 / 2.0');
    expect(render('downloading')).toContain('停止下载');
    expect(render('extracting')).not.toContain('value="50"');
    expect(render('extracting')).not.toContain('MiB');
    expect(render('downloading', 0)).not.toContain('value=');
    expect(render('downloading', 0)).toContain('已下载');
});
