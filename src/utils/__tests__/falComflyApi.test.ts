import { describe, expect, it } from 'vitest';
import { parseFalErrorMessage, pickFalAudioDuration, pickFalAudioText, pickFalAudioUrl } from '../falComflyApi';

describe('parseFalErrorMessage', () => {
    it('reads detail from the result payload instead of the generic status text', () => {
        expect(
            parseFalErrorMessage({
                status: 'FAILURE',
                error: 'Fal 任务失败',
                request_id: '01a09ffe-34ae-7bf2-86ef-7bd2eb4e2360',
                detail: 'image_url must be a public URL',
            }),
        ).toBe('image_url must be a public URL');
    });

    it('reads error.message and logs when status has no fail_reason', () => {
        expect(
            parseFalErrorMessage({
                status: 'FAILURE',
                error: { message: 'User is locked. Reason: Exhausted balance' },
            }),
        ).toBe('User is locked. Reason: Exhausted balance');
        expect(
            parseFalErrorMessage({
                status: 'FAILURE',
                logs: [{ message: 'RuntimeError: model timed out' }],
            }),
        ).toBe('RuntimeError: model timed out');
    });

    it('falls back to request id when Comfly only returns FAILURE', () => {
        expect(
            parseFalErrorMessage({
                status: 'FAILURE',
                error: 'Fal 任务失败',
                request_id: '01a09ffe-34ae-7bf2-86ef-7bd2eb4e2360',
            }),
        ).toBe('Fal 任务失败（01a09ffe-34ae-7bf2-86ef-7bd2eb4e2360）');
    });

    it('prefers logs over Comfly-wrapped Unexpected status code: 422', () => {
        expect(
            parseFalErrorMessage({
                status: 'FAILURE',
                error: 'Unexpected status code: 422',
                logs: [{ message: 'Failed to download image from URL' }],
            }),
        ).toBe('Failed to download image from URL');
        expect(
            parseFalErrorMessage({
                status: 'FAILURE',
                error: 'Unexpected status code: 422',
                request_id: '01a0a009-5d81-7e93-b71d-564628a63b47',
            }),
        ).toBe('Fal 任务失败（01a0a009-5d81-7e93-b71d-564628a63b47）');
    });

    it('does not stringify nested 422 objects as [object Object]', () => {
        expect(
            parseFalErrorMessage({
                status: 'FAILURE',
                error: { type: 'invalid_request', body: { detail: 'image_url is required' } },
            }),
        ).toBe('image_url is required');
        expect(
            parseFalErrorMessage({
                status: 'FAILURE',
                detail: [
                    {
                        loc: ['body', 'image_url'],
                        msg: 'Input should be a valid string',
                        type: 'string_type',
                    },
                ],
            }),
        ).toBe('image_url: Input should be a valid string');
    });
});

describe('pickFalAudioUrl', () => {
    it('reads audio.url / nested output / audio_url', () => {
        expect(pickFalAudioUrl({ audio: { url: 'https://cdn.invalid/a.wav' }, duration: 7.4 })).toBe(
            'https://cdn.invalid/a.wav',
        );
        expect(pickFalAudioUrl({ output: { audio: { url: 'https://cdn.invalid/b.wav' } } })).toBe(
            'https://cdn.invalid/b.wav',
        );
        expect(pickFalAudioUrl({ audio_url: 'https://cdn.invalid/c.wav' })).toBe('https://cdn.invalid/c.wav');
        expect(pickFalAudioText({ text: 'hello' })).toBe('hello');
        expect(pickFalAudioDuration({ duration: 7.4 })).toBe(7.4);
    });
});
