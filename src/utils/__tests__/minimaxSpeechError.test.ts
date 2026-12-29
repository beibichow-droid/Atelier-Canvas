import { describe, expect, it } from 'vitest';
import { formatMinimaxSpeechError } from '../minimaxSpeech';

describe('formatMinimaxSpeechError', () => {
    it('turns Comfly unsupported-model replies into a readable Chinese message', () => {
        const raw =
            '无效的请求, invalid request, invalid field: json_path/input_data.model, () not in [minimax/speech-2.6-hd, minimax/speech-2.6-turbo, minimax/speech-02-hd, minimax/speech-02-turbo, minimax/speech-01-hd, minimax/speech-01-turbo]';
        const message = formatMinimaxSpeechError(new Error(raw));
        expect(message).toContain('当前网关不支持该语音模型');
        expect(message).toContain('speech-2.6-hd');
        expect(message).toContain('请改选 Speech 2.8 / 2.6 / 02 / 01 后再试');
    });
});
