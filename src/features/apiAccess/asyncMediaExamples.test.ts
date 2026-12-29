import { expect, it } from 'vitest';
import type { ApiConfig } from '../../config/api.types';
import { createCustomMediaProtocol, customMediaPollRequest, normalizeCustomMediaResponse } from '../../config/customMediaProtocol';
import { matchAsyncMediaExamples, type AsyncMediaExamples } from './asyncMediaExamples';

const config = (): ApiConfig => ({ id: 'custom-video', isCustom: true, type: 'Video', provider: '视频', modelName: 'my-video',
    key: 'fixture', url: 'https://user.test/gateway/v1', inheritProviderConnection: true,
    customProtocol: { ...createCustomMediaProtocol(), path: '/videos/create', base64Paths: [] } });
const examples = (): AsyncMediaExamples => ({
    submitResponse: JSON.stringify({ data: { task_id: 'job-17', status_url: 'https://user.test/status/job-17' } }),
    queryRequest: `curl 'https://user.test/own/jobs/query' -H 'Authorization: Bearer fixture' --json '{"ticket":"job-17","workspace":"mine","count":1}'`,
    queryResponse: JSON.stringify({ data: { state: 'FINISHED', progress: 100, assets: [{ download_url: 'https://cdn.test/final.mp4' }],
        preview_url: 'https://cdn.test/preview.png', status_url: 'https://user.test/status/job-17' } }),
    failureResponse: JSON.stringify({ data: { state: 'REJECTED', error: { message: 'denied' } } }),
});

it('matches nested IDs, POST bodies, state values and real video fields while keeping exact user URLs', () => {
    const original = config(), snapshot = structuredClone(original);
    const next = matchAsyncMediaExamples(original, examples());
    expect(original).toEqual(snapshot);
    expect(next.url).toBe('https://user.test');
    expect(next.customProtocol?.path).toBe('/gateway/v1/videos/create');
    expect(next.inheritProviderConnection).toBe(false);
    expect(next.customProtocol?.resultPaths).toEqual(['data.assets.*.download_url']);
    expect(next.customProtocol?.errorPath).toBe('data.error.message');
    expect(next.customProtocol?.poll).toMatchObject({ path: '/own/jobs/query', method: 'POST', body: { ticket: '$taskId', workspace: 'mine', count: 1 },
        taskIdPath: 'data.task_id', statusPath: 'data.state', successValues: ['FINISHED'], failureValues: ['REJECTED'], progressPath: 'data.progress' });
    const request = customMediaPollRequest(next.customProtocol!, next.url, next.key, 'real-task');
    expect(request.url).toBe('https://user.test/own/jobs/query');
    expect(JSON.parse(request.options.body!)).toEqual({ ticket: 'real-task', workspace: 'mine', count: 1 });
    expect(request.options.headers.Authorization).toBe('Bearer fixture');
});

it('uses submit response links for status/result reads without treating those links as video files', () => {
    const samples = examples();
    samples.submitResponse = JSON.stringify({ request_id: 'sample-id', status_url: 'https://user.test/api/app/requests/sample-id/status', response_url: 'https://user.test/api/app/requests/sample-id' });
    samples.queryRequest = ''; samples.queryResponse = '{"status":"COMPLETED","response_url":"https://user.test/api/app/requests/sample-id"}';
    samples.failureResponse = ''; samples.resultResponse = '{"video":{"url":"https://cdn.test/output.mp4"}}';
    const next = matchAsyncMediaExamples(config(), samples);
    expect(next.customProtocol?.poll).toMatchObject({ path: '/api/app/requests/{id}/status', method: 'GET', taskIdPath: 'request_id', result: { path: '/api/app/requests/{id}', method: 'GET' } });
    expect(next.customProtocol?.resultPaths).toEqual(['video.url']);
    expect(customMediaPollRequest(next.customProtocol!, next.url, next.key, 'a/b?c', undefined, true).url).toBe('https://user.test/api/app/requests/a%2Fb%3Fc');
});

it('keeps numeric task IDs numeric in POST queries and leaves unrelated numbers intact', () => {
    const samples = { ...examples(), submitResponse: '{"id":0}', queryRequest: `curl 'https://user.test/lookup' --json '{"job_id":0,"count":0}'` };
    const next = matchAsyncMediaExamples(config(), samples);
    expect(next.customProtocol?.poll?.body).toEqual({ job_id: '$taskIdNumber', count: 0 });
    expect(JSON.parse(customMediaPollRequest(next.customProtocol!, next.url, next.key, '42').options.body!)).toEqual({ job_id: 42, count: 0 });
    expect(() => customMediaPollRequest(next.customProtocol!, next.url, next.key, 'not-numeric')).toThrow('不是有效数字');
});

it('supports explicit placeholders and relative query paths while preserving the configured base prefix', () => {
    const next = matchAsyncMediaExamples(config(), { ...examples(), queryRequest: '/jobs/{task_id}?detail=1' });
    expect(next.customProtocol?.poll?.path).toBe('/gateway/v1/jobs/{id}?detail=1');
    expect(customMediaPollRequest(next.customProtocol!, next.url, next.key, 'new').url).toBe('https://user.test/gateway/v1/jobs/new?detail=1');
});

it('matches video-only completion responses and resolves relative video URLs against the user site', () => {
    const next = matchAsyncMediaExamples(config(), { ...examples(), queryResponse: '{"result":{"video_url":"/files/output.mp4"}}',
        failureResponse: '{"error":{"message":"bad request"}}' });
    expect(next.customProtocol?.poll?.successOnResult).toBe(true);
    expect(normalizeCustomMediaResponse({}, next.customProtocol!, true, next.url).status).toBe('PROCESSING');
    expect(normalizeCustomMediaResponse({ result: { video_url: '/files/output.mp4' } }, next.customProtocol!, true, next.url)).toMatchObject({ status: 'SUCCESS', data: [{ url: 'https://user.test/files/output.mp4' }] });
    expect(normalizeCustomMediaResponse({ error: { message: 'failed' } }, next.customProtocol!, true).status).toBe('FAILED');
});

it('prefers the actual task state and output video over an HTTP code or echoed reference links', () => {
    const next = matchAsyncMediaExamples(config(), { ...examples(), queryResponse: JSON.stringify({ status: 200, data: {
        state: 'FINISHED', video_url: 'https://cdn.test/final.mp4', input: { image_url: 'https://cdn.test/reference.png' },
        metadata: { documentation_url: 'https://docs.test' }, preview_url: 'https://cdn.test/preview.png' } }) });
    expect(next.customProtocol?.poll?.statusPath).toBe('data.state');
    expect(next.customProtocol?.poll?.successValues).toEqual(['FINISHED']);
    expect(next.customProtocol?.resultPaths).toEqual(['data.video_url']);
});

it.each([
    [{ state: 'DONE', images: ['https://cdn.test/a.png', 'https://cdn.test/b.png'] }, ['https://cdn.test/a.png', 'https://cdn.test/b.png']],
    [{ data: { state: 'DONE', images: [{ b64_json: 'aA==' }, { b64_json: 'aQ==' }] } }, ['data:image/png;base64,aA==', 'data:image/png;base64,aQ==']],
    [{ state: 'DONE', image: 'data:image/webp;base64,aA==' }, ['data:image/webp;base64,aA==']],
    [{ done: true, candidates: [{ content: { parts: [{ text: 'completed image' }, { inlineData: { mimeType: 'image/jpeg', data: 'aA==' } }] } }] }, ['data:image/jpeg;base64,aA==']],
])('matches async image URL/array/Base64 results from the actual response: %j', (queryResponse, expected) => {
    const original: ApiConfig = { ...config(), type: 'Image', modelName: 'my-image' };
    const next = matchAsyncMediaExamples(original, { ...examples(), queryResponse: JSON.stringify(queryResponse), failureResponse: '' });
    const result = normalizeCustomMediaResponse(queryResponse, next.customProtocol!, true, next.url);
    expect(next.type).toBe('Image');
    expect(result).toEqual({ status: 'SUCCESS', data: expected.map(url => ({ url })) });
    expect(next.customProtocol?.path).toBe('/gateway/v1/videos/create');
    expect(next.customProtocol?.poll?.path).toBe('/own/jobs/query');
});

it('matches multi-image URL and Base64 fields together without selecting previews, references or video fields', () => {
    const original: ApiConfig = { ...config(), type: 'Image' };
    const queryResponse = { data: { state: 'READY', images: [{ url: '/files/a.png' }, { b64_json: 'aA==' }],
        video_url: 'https://cdn.test/unrelated.mp4', preview_url: 'https://cdn.test/preview.png', input: { image_url: 'https://cdn.test/ref.png' } } };
    const next = matchAsyncMediaExamples(original, { ...examples(), queryResponse: JSON.stringify(queryResponse) });
    expect(next.customProtocol?.resultPaths).toEqual(['data.images.*.url']);
    expect(next.customProtocol?.base64Paths).toEqual(['data.images.*.b64_json']);
    expect(normalizeCustomMediaResponse(queryResponse, next.customProtocol!, true, next.url)).toMatchObject({ status: 'SUCCESS',
        data: [{ url: 'https://user.test/files/a.png' }, { url: 'data:image/png;base64,aA==' }] });
});

it('matches a status-less Base64 image response and waits while no final image exists', () => {
    const next = matchAsyncMediaExamples({ ...config(), type: 'Image' }, { ...examples(), queryResponse: '{"result":{"base64":"aA=="}}' });
    expect(next.customProtocol?.poll?.successOnResult).toBe(true);
    expect(next.customProtocol?.resultPaths).toEqual([]);
    expect(next.customProtocol?.base64Paths).toEqual(['result.base64']);
    expect(normalizeCustomMediaResponse({ thumbnail: 'data:image/png;base64,aA==' }, next.customProtocol!, true).status).toBe('PROCESSING');
    expect(normalizeCustomMediaResponse({ result: { base64: 'aA==' } }, next.customProtocol!, true)).toMatchObject({ status: 'SUCCESS' });
});

it.each([
    { queryRequest: 'https://other.test/jobs/job-17' },
    { queryRequest: 'https://user.test/jobs/job-17?api_key=secret' },
    { queryRequest: 'https://user.test/jobs/unrelated-id' },
    { queryRequest: 'curl https://user.test/jobs/job-17 -X DELETE' },
    { queryRequest: 'curl https://user.test/jobs/job-17 -d @private.json' },
    { queryResponse: '{"state":"FINISHED","preview_url":"https://cdn.test/preview.png","status_url":"https://user.test/tasks/1"}' },
    { failureResponse: '{"data":{"state":"FINISHED"}}' },
])('rejects mismatched or incomplete async examples: %j', patch => {
    expect(() => matchAsyncMediaExamples(config(), { ...examples(), ...patch })).toThrow();
});
