import { describe, expect, it } from 'vitest';
import type { ThreadRequest } from '@/api';
import { threadFixture } from '@/test-utils/handlers';
import { requestContinuity, shortThreadId, threadLink, threadRestarts, threadSourceName } from './threads';

function withSession(session: ThreadRequest['session']): ThreadRequest {
  return { ...threadFixture.requests[0]!, session };
}

describe('threads', () => {
  it('names the client that named the conversation', () => {
    expect(threadSourceName('amp')).toBe('Amp');
    expect(threadSourceName('claude-code')).toBe('Claude Code');
    expect(threadSourceName('zed')).toBe('zed');
  });

  it('shortens an id for a table', () => {
    expect(shortThreadId('T-01a22ffc-571c-7628-8229-fd8109e1a25f')).toBe('T-01a22ffc-571c…');
    expect(shortThreadId('8f4c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b')).toBe('8f4c2a7e-1b3…');
    expect(shortThreadId('s-1')).toBe('s-1');
  });

  it('links an Amp thread to its page, and nothing else', () => {
    expect(threadLink({ source: 'amp', threadId: 'T-1' })).toBe('https://ampcode.com/threads/T-1');
    expect(threadLink({ source: 'claude-code', threadId: 's-1' })).toBeUndefined();
  });

  it('counts restarts after the first request', () => {
    expect(threadRestarts({ newSessions: 0 })).toBe(0);
    expect(threadRestarts({ newSessions: 1 })).toBe(0);
    expect(threadRestarts({ newSessions: 4 })).toBe(3);
  });

  it('says how a request went on, and marks a restart', () => {
    expect(requestContinuity(withSession({ id: 's', found: 'new', appended: 0 }), true)).toEqual({
      label: 'started',
      restart: false,
    });
    expect(requestContinuity(withSession({ id: 's', found: 'new', appended: 0 }), false)).toEqual({
      label: 'started over',
      restart: true,
    });
    expect(requestContinuity(withSession({ id: 's', found: 'history', appended: 2 }), false).label).toBe('+2 messages');
    expect(requestContinuity(withSession({ id: 's', found: 'history', appended: 1 }), false).label).toBe('+1 message');
    expect(requestContinuity(withSession({ id: 's', found: 'client-key', appended: 0 }), false).label).toBe('by key');
    expect(requestContinuity(withSession({ id: 's', found: 'brand-new', appended: 0 }), false).label).toBe('brand-new');
  });
});
