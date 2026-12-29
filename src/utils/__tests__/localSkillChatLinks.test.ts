import { describe, expect, it } from 'vitest';
import {
    collectLocalSkillMentionContextPaths,
    resolveLocalSkillMentionPath,
    looksLikeLocalSkillPath,
    resolveStudioDownloadSource,
    linkifyLocalSkillMarkdownHtml,
    rewriteStudioDownloadAnchors,
    studioDownloadFileName,
    studioFileAnchorPath,
} from '../localSkillChatLinks';

describe('Local Skill chat image mentions', () => {
    const workspace = 'E:/干活';
    const specifiedDir = 'C:/Users/zxyew/Desktop/本地测试';
    const specifiedImage = `${specifiedDir}/111.jpg`;
    it('does not interpret PowerShell transcripts or script paths as directories', () => {
        const command = 'powershell.exe -ExecutionPolicy Bypass -File .\\setup_pelican_automation.ps1';
        const context = collectLocalSkillMentionContextPaths({
            content: '运行：\n```powershell\n' + command + '\n```',
            toolSteps: [{ command: `${workspace} > ${command}` }],
            agentMindTrace: [{ meta: `${workspace}/setup_pelican_automation.ps1` }],
        });
        expect(context).not.toContain(command);
        expect(looksLikeLocalSkillPath(command)).toBe(false);
        expect(resolveLocalSkillMentionPath(workspace, 'pelican_bicycle.html', [...context, `${workspace} > ${command}`])).toBe(`${workspace}/pelican_bicycle.html`);
    });
    it('prefers a real edited HTML file over directory hints and links scripts as files', () => {
        const context = collectLocalSkillMentionContextPaths({ localSkillEdits: [{ path: `${workspace}/web/index.html` }], agentMindTrace: [{ command: 'list_dir("C:/unrelated")' }] });
        expect(resolveLocalSkillMentionPath(workspace, 'index.html', context)).toBe(`${workspace}/web/index.html`);
        expect(looksLikeLocalSkillPath('setup_pelican_automation.ps1')).toBe(true);
    });

    it('maps a basename click to the view_image absolute path', () => {
        expect(resolveLocalSkillMentionPath(workspace, '111.jpg', [specifiedDir, specifiedImage])).toBe(
            specifiedImage,
        );
    });

    it('joins a basename onto the list_dir folder when the image was not viewed', () => {
        expect(resolveLocalSkillMentionPath(workspace, '111.jpg', [specifiedDir])).toBe(specifiedImage);
    });

    it('resolves image names in a reply table to the copied or moved file inside the production', () => {
        const copy = 'productions/广告/05_关键帧/1-1_举兽质疑.png';
        const moved = 'productions\\广告\\05_关键帧\\1-2_背刺炸开.png';
        const paths = collectLocalSkillMentionContextPaths({
            content: '已复制进 `05_关键帧/`：\n| `1-1_举兽质疑.png` | `1-2_背刺炸开.png` |',
            agentMindTrace: [{ command: `copy_file("角色/参考.png" → ${JSON.stringify(copy)})` }],
            toolSteps: [{ command: `move_file("outputs/参考.png" → ${JSON.stringify(moved)})` }],
        });
        expect(resolveLocalSkillMentionPath(workspace, '1-1_举兽质疑.png', paths)).toBe(copy);
        expect(resolveLocalSkillMentionPath(workspace, '1-2_背刺炸开.png', paths)).toBe(moved);
    });

    it('keeps an absolute click unchanged', () => {
        expect(resolveLocalSkillMentionPath(workspace, specifiedImage, [])).toBe(specifiedImage);
    });

    it('does not substitute a same-named image for an explicitly located image link', () => {
        expect(resolveLocalSkillMentionPath(workspace, 'scenes/111.jpg', [specifiedImage])).toBe(`${workspace}/scenes/111.jpg`);
    });

    it('does not join a basename onto SKILL.md or other files', () => {
        expect(resolveLocalSkillMentionPath(workspace, '111.jpg', ['SKILL.md', 'outputs/log.md'])).toBe(
            `${workspace}/111.jpg`,
        );
    });

    it('resolves office deliverables without mistaking the document for a folder', () => {
        const paths = collectLocalSkillMentionContextPaths({ taskResult: { artifacts: ['outputs/汇报.docx', '数据.xlsx'] } });
        expect(paths).toEqual(['outputs/汇报.docx', '数据.xlsx']);
        expect(looksLikeLocalSkillPath('汇报.docx')).toBe(true);
        expect(resolveLocalSkillMentionPath(workspace, '汇报.docx', paths)).toBe('outputs/汇报.docx');
        expect(resolveLocalSkillMentionPath(workspace, 'notes.md', paths)).toBe(`${workspace}/notes.md`);
        expect(linkifyLocalSkillMarkdownHtml('<p><a href="汇报.docx">汇报.docx</a></p>')).toContain('data-local-skill-path="汇报.docx"');
    });

    it('collects view_image / list_dir paths and ignores bare `111.jpg` in the reply', () => {
        const paths = collectLocalSkillMentionContextPaths({
            content: `在目录 \`${specifiedDir}\` 下，当前包含 1 个图片文件：\`111.jpg\`。`,
            agentMindTrace: [
                { command: `list_dir(${JSON.stringify(specifiedDir)})` },
                { command: `view_image(${JSON.stringify(specifiedImage)})`, meta: specifiedImage },
            ],
        });
        expect(paths).toContain(specifiedDir);
        expect(paths).toContain(specifiedImage);
        expect(paths).not.toContain('111.jpg');
    });
});

describe('studio download links', () => {
    it('turns a download anchor into a save button and keeps the workspace file', () => {
        const html = rewriteStudioDownloadAnchors('<p><a href="http://127.0.0.1:8765/pelican-bicycle-loop.html">下载 pelican-bicycle-loop.html</a></p>');
        expect(html).not.toContain('<a ');
        expect(html).toContain('data-studio-download="pelican-bicycle-loop.html"');
        expect(studioDownloadFileName('下载 pelican-bicycle-loop.html')).toBe('pelican-bicycle-loop.html');
        expect(resolveStudioDownloadSource('E:/我的测试', 'http://127.0.0.1:8765/pelican-bicycle-loop.html', 'pelican-bicycle-loop.html', ['E:/我的测试/pelican-bicycle-loop.html']))
            .toBe('E:/我的测试/pelican-bicycle-loop.html');
    });

    it('keeps a created file link inside the conversation instead of a navigable address', () => {
        const html = linkifyLocalSkillMarkdownHtml('<p>已创建：<a href="pelican-ride.html">pelican-ride.html</a></p>');
        expect(html).not.toContain('<a ');
        expect(html).toContain('data-local-skill-path="pelican-ride.html"');
        expect(studioFileAnchorPath('pelican-ride.html', 'pelican-ride.html')).toBe('pelican-ride.html');
    });
});
