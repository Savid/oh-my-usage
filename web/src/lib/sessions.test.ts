import { describe, expect, it } from 'vitest';
import type { SessionRequest } from '@/api';
import { sessionFixture } from '@/test-utils/handlers';
import {
  anthropicInputCostShares,
  cacheHitRate,
  contextTokens,
  isCacheMiss,
  requestContinuity,
  shortSessionId,
  sessionLink,
  sessionRoutable,
  sessionSourceName,
} from './sessions';

function withState(state: SessionRequest['state'], restart = false): SessionRequest {
  return { ...sessionFixture.requests[0]!, state, restart };
}

describe('sessions', () => {
  it('names the client that named the conversation', () => {
    expect(sessionSourceName('amp')).toBe('Amp');
    expect(sessionSourceName('claude-code')).toBe('Claude Code');
    expect(sessionSourceName('codex')).toBe('Codex');
    expect(sessionSourceName('zed')).toBe('zed');
  });

  it('shortens an id for a table', () => {
    expect(shortSessionId('T-01a22ffc-571c-7628-8229-fd8109e1a25f')).toBe('T-01a22ffc-571c…');
    expect(shortSessionId('8f4c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b')).toBe('8f4c2a7e-1b3…');
    expect(shortSessionId('s-1')).toBe('s-1');
  });

  it('routes every id but one with a slash, or a step up the path', () => {
    expect(sessionRoutable('T-1')).toBe(true);
    expect(sessionRoutable('a+b@c')).toBe(true);
    expect(sessionRoutable('...')).toBe(true);
    expect(sessionRoutable('a/b')).toBe(false);
    expect(sessionRoutable('.')).toBe(false);
    expect(sessionRoutable('..')).toBe(false);
  });

  it('links an Amp thread to its page, and nothing else', () => {
    expect(sessionLink({ source: 'amp', sessionId: 'T-1' })).toBe('https://ampcode.com/threads/T-1');
    expect(sessionLink({ source: 'amp', sessionId: '../x?y' })).toBe('https://ampcode.com/threads/..%2Fx%3Fy');
    expect(sessionLink({ source: 'claude-code', sessionId: 's-1' })).toBeUndefined();
  });

  it('says how a request went on, and marks the restarts the daemon found', () => {
    expect(requestContinuity(withState({ id: 's', found: 'new', appended: 0 }))).toEqual({
      label: 'started',
      restart: false,
    });
    expect(requestContinuity(withState({ id: 's', found: 'new', appended: 0 }, true))).toEqual({
      label: 'started over',
      restart: true,
    });
    expect(requestContinuity(withState({ id: 's', found: 'history', appended: 2 })).label).toBe('+2 messages');
    expect(requestContinuity(withState({ id: 's', found: 'history', appended: 1 })).label).toBe('+1 message');
    expect(requestContinuity(withState({ id: 's', found: 'client-key', appended: 0 })).label).toBe('by key');
    expect(requestContinuity(withState({ id: 's', found: 'brand-new', appended: 0 })).label).toBe('brand-new');
  });
});

describe('session cache figures', () => {
  const usage = { inputTokens: 100, cacheReadTokens: 8800, cacheWriteTokens: 1100 };

  it('adds up the context and the share read from the cache', () => {
    expect(contextTokens(usage)).toBe(10_000);
    expect(cacheHitRate(usage)).toBeCloseTo(0.88);
    expect(cacheHitRate({ inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBeUndefined();
  });

  it('divides input cost at Anthropic rates: a few writes cost more than many reads', () => {
    const shares = anthropicInputCostShares(usage)!;
    // 100 + 880 + 1375 units.
    expect(shares.cacheWrite).toBeCloseTo(1375 / 2355);
    expect(shares.cacheRead).toBeCloseTo(880 / 2355);
    expect(shares.input + shares.cacheRead + shares.cacheWrite).toBeCloseTo(1);
    expect(anthropicInputCostShares({ inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBeUndefined();
  });

  it('calls a restart a miss, and a large write that went on from held state', () => {
    const base = sessionFixture.requests[1]!;
    expect(isCacheMiss({ ...base, restart: true })).toBe(true);
    expect(isCacheMiss(base)).toBe(false);
    const rewrote = { ...base, usage: { ...base.usage, cacheReadTokens: 200_000, cacheWriteTokens: 120_000 } };
    expect(isCacheMiss(rewrote)).toBe(true);
    // A small write, or a model's first request, is no miss.
    expect(isCacheMiss({ ...base, usage: { ...base.usage, cacheWriteTokens: 19_000, cacheReadTokens: 0 } })).toBe(
      false
    );
    expect(
      isCacheMiss({
        ...base,
        state: { ...base.state, found: 'new' },
        usage: { ...base.usage, cacheWriteTokens: 50_000, cacheReadTokens: 0 },
      })
    ).toBe(false);
  });
});
