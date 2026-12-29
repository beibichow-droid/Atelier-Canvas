import { expect, it } from 'vitest';
import { extractResultUrls, isTerminalSuccessStatus, parseStatus } from '../../hooks/useGeneration/helpers';
import { geminiOmniFlashSoonPollUrl, geminiOmniFlashSoonRequestHeaders } from '../geminiOmniFlashSoonRequest';

it('polls GET /v1/videos/{id} and waits for completed status instead of Fal /status', () => {
    expect(geminiOmniFlashSoonPollUrl('c8d5cfe962e73')).toBe(
        'https://api.soonstudio.ai/v1/videos/c8d5cfe962e73',
    );
    expect(geminiOmniFlashSoonRequestHeaders('sk-soon_fixture')).toMatchObject({
        Authorization: 'Bearer sk-soon_fixture',
        'x-studio-channel-group': 'default',
        'x-studio-request-model': 'gemini-omni-1.2-flash',
    });
    for (const status of ['queued', 'in_progress', 'processing']) {
        expect(isTerminalSuccessStatus(parseStatus({ id: 'omni-task', status, progress: 88 }))).toBe(false);
    }
    const completed = {
        id: 'omni-task',
        status: 'completed',
        progress: 100,
        url: 'https://cdn.test/done.mp4',
    };
    expect(isTerminalSuccessStatus(parseStatus(completed))).toBe(true);
    expect(extractResultUrls(completed, true, false, { quiet: true })).toEqual([completed.url]);
});
