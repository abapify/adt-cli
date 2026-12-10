import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test, vi } from 'vitest';

vi.mock('node:https', () => ({
  request: vi.fn((_url, _options, callback) => {
    const request = new EventEmitter() as EventEmitter & {
      write: (body: string) => void;
      end: () => void;
    };
    request.write = vi.fn();
    request.end = vi.fn(() => {
      const response = new EventEmitter();
      callback(response);
      queueMicrotask(() => {
        response.emit('error', new Error('socket reset'));
      });
    });
    return request;
  }),
}));

import { postFormForJson } from '../src/http-form.js';

test('rejects when the response stream fails after headers arrive', async () => {
  await assert.rejects(
    postFormForJson(new URL('https://uaa.example.test/oauth/token'), {}, ''),
    /socket reset/u,
  );
});
