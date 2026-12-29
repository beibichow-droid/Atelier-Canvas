import { describe, expect, it } from 'vitest';
import {
  isPollResponseStillInFlight,
  isPollTaskFailed,
  isPollTaskPendingStatus,
  isTerminalSuccessStatus,
  parseErrorMessage,
  parseStatus,
} from '../helpers';

describe('poll completion status', () => {
  it('keeps the gateway page out of a failed image task and its history', () => {
    const data = { status: 'FAILURE', fail_reason: '<!doctype html><html><title>comfly</title>' };
    expect(parseErrorMessage({ code: 'success', data }, data.status)).toMatch(/Comfly.*网页/);
  });

  it('accepts a concrete result payload when progress is 100 but status is stale', () => {
    expect(parseStatus({
      status: 'RUNNING',
      progress: '100%',
      data: {
        status: 'RUNNING',
        data: [{ url: 'https://cdn.example.com/generated.png' }],
      },
    })).toBe('SUCCESS');
  });

  it('keeps polling at 100% while the result URL is not published', () => {
    expect(parseStatus({
      status: 'RUNNING',
      progress: 100,
      data: { status: 'RUNNING' },
    })).toBe('RUNNING');
  });

  it('does not let a result payload hide a terminal failure', () => {
    expect(parseStatus({
      status: 'FAILED',
      progress: 100,
      message: 'generation failed',
      data: { data: [{ url: 'https://cdn.example.com/partial.png' }] },
    })).toBe('FAILED');
  });

  it('does not treat Comfly query code:success + NOT_START as completed', () => {
    const pollData = {
      code: 'success',
      message: '',
      data: {
        task_id: 'aea1f3f6d85244fd890e1cc32b390d13',
        platform: 'sync-task',
        action: 'image-sync',
        status: 'NOT_START',
        fail_reason: '',
        submit_time: 1789377860,
        start_time: 0,
        finish_time: 0,
        progress: '0%',
        data: null,
        cost: 0,
        search_item: '',
      },
    };
    const status = parseStatus(pollData);
    expect(status).toBe('NOT_START');
    expect(isPollTaskFailed(pollData)).toBe(false);
    expect(isPollTaskPendingStatus(status)).toBe(true);
    expect(isTerminalSuccessStatus(status)).toBe(false);
    expect(isPollResponseStillInFlight(pollData, status)).toBe(true);
  });

  it('does not treat pending remote image extract errors as terminal failure', () => {
    const pollData = {
      success: false,
      error: '无法从远程提取图片',
      status: 'NOT_START',
      data: { status: 'NOT_START', task_id: 'pending-1' },
    };
    expect(isPollTaskFailed(pollData)).toBe(false);
    expect(parseStatus(pollData)).toBe('NOT_START');
  });

  it('still fails when remote image extract error is a terminal status', () => {
    expect(isPollTaskFailed({
      status: 'FAILED',
      fail_reason: '无法从远程提取图片',
    })).toBe(true);
  });
});
