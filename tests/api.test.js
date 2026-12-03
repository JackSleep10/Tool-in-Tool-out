import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  fetchFromSheet,
  setAuthSession,
  getAuthSession,
  clearAuthSession,
  touchAuthActivity,
  getSessionRemainingMs,
  SESSION_IDLE_TIMEOUT_MS,
  SESSION_MAX_DURATION_MS,
} from '../src/services/api';

describe('fetchFromSheet transport selection', () => {
  const originalWindow = globalThis.window;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    clearAuthSession();
  });

  afterEach(() => {
    clearAuthSession();
    if (originalWindow === undefined) {
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
    globalThis.fetch = originalFetch;
  });

  it('uses google.script.run.apiRequest when available and parses JSON response', async () => {
    const apiRequestMock = vi.fn();
    const runner = {
      withSuccessHandler(fn) {
        this._onSuccess = fn;
        return this;
      },
      withFailureHandler(fn) {
        this._onFailure = fn;
        return this;
      },
      apiRequest(action, payload) {
        apiRequestMock(action, payload);
        this._onSuccess(JSON.stringify({
          status: 'success',
          data: { status: 'batch_recorded', ids: ['u1'], transactions: [{ id: 'u1' }] }
        }));
      }
    };

    globalThis.window = { google: { script: { run: runner } } };
    globalThis.fetch = vi.fn();

    const res = await fetchFromSheet('BATCH_TRANSACTIONS', { transactions: [{ action: 'BORROW' }] });
    expect(apiRequestMock).toHaveBeenCalledWith('BATCH_TRANSACTIONS', { transactions: [{ action: 'BORROW' }] });
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(res.data.ids).toEqual(['u1']);
  });

  it('propagates server errors and failure handler errors from google.script.run', async () => {
    const makeRunner = (trigger) => ({
      withSuccessHandler(fn) {
        this._onSuccess = fn;
        return this;
      },
      withFailureHandler(fn) {
        this._onFailure = fn;
        return this;
      },
      apiRequest() {
        trigger(this);
      }
    });

    globalThis.window = {
      google: {
        script: {
          run: makeRunner((ctx) => ctx._onSuccess(JSON.stringify({ status: 'error', message: 'Duplicate borrow' })))
        }
      }
    };
    await expect(fetchFromSheet('BORROW', {})).rejects.toThrow('Duplicate borrow');

    globalThis.window = {
      google: {
        script: {
          run: makeRunner((ctx) => ctx._onFailure(new Error('GAS RPC failed')))
        }
      }
    };
    await expect(fetchFromSheet('BORROW', {})).rejects.toThrow('GAS RPC failed');
  });

  it('falls back to fetch POST when google.script.run is unavailable', async () => {
    delete globalThis.window;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'success', data: { tools: [] } })
    });

    const res = await fetchFromSheet('GET_ALL_DATA', {});
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const [, options] = globalThis.fetch.mock.calls[0];
    expect(options.method).toBe('POST');
    expect(JSON.parse(options.body)).toEqual({ action: 'GET_ALL_DATA' });
    expect(res.data.tools).toEqual([]);
  });

  it('attaches stored auth_token except on AUTH_LOGIN and preserves AUTH_REQUIRED error code', async () => {
    setAuthSession('tok-123', 'TL186205');
    expect(getAuthSession()).toMatchObject({ token: 'tok-123', storeId: 'TL186205' });

    delete globalThis.window;
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'success', data: {} })
    });

    await fetchFromSheet('GET_ALL_DATA', {});
    expect(JSON.parse(globalThis.fetch.mock.calls[0][1].body)).toEqual({
      action: 'GET_ALL_DATA',
      auth_token: 'tok-123'
    });

    await fetchFromSheet('AUTH_LOGIN', { store_id: 'TL186205' });
    expect(JSON.parse(globalThis.fetch.mock.calls[1][1].body)).toEqual({
      action: 'AUTH_LOGIN',
      store_id: 'TL186205'
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ status: 'error', code: 'AUTH_REQUIRED', message: 'Expired' })
    });
    await expect(fetchFromSheet('GET_ALL_DATA', {})).rejects.toMatchObject({
      message: 'Expired',
      code: 'AUTH_REQUIRED'
    });
  });

  it('expires session after 15-min idle timeout or 4-hour hard max duration', () => {
    vi.useFakeTimers();
    const t0 = new Date('2026-12-03T10:00:00Z').getTime();
    vi.setSystemTime(t0);

    const saved = setAuthSession('tok-exp', 'TL186205', new Date(t0 + SESSION_MAX_DURATION_MS).toISOString());
    expect(getSessionRemainingMs(saved, t0)).toBe(SESSION_IDLE_TIMEOUT_MS);

    // After 10 min active, touch extends idle window up to 15 min
    const t1 = t0 + 10 * 60 * 1000;
    vi.setSystemTime(t1);
    touchAuthActivity(t1);
    const activeSess = getAuthSession(t1);
    expect(activeSess).not.toBeNull();
    expect(getSessionRemainingMs(activeSess, t1)).toBe(SESSION_IDLE_TIMEOUT_MS);

    // Still active until 15 min after last touch (t1 + 15m)
    const tIdleExpired = t1 + SESSION_IDLE_TIMEOUT_MS;
    vi.setSystemTime(tIdleExpired);
    expect(getAuthSession(tIdleExpired)).toBeNull();

    // Hard 4-hour expiry applies even if activity was touched 1 minute before 4h
    vi.setSystemTime(t0);
    setAuthSession('tok-hard', 'TL248005', new Date(t0 + SESSION_MAX_DURATION_MS).toISOString());
    const tNearEnd = t0 + SESSION_MAX_DURATION_MS - 60 * 1000;
    vi.setSystemTime(tNearEnd);
    touchAuthActivity(tNearEnd);
    const nearEndSess = getAuthSession(tNearEnd);
    expect(nearEndSess).not.toBeNull();
    expect(getSessionRemainingMs(nearEndSess, tNearEnd)).toBe(60 * 1000);

    const tHardExpired = t0 + SESSION_MAX_DURATION_MS;
    vi.setSystemTime(tHardExpired);
    expect(getAuthSession(tHardExpired)).toBeNull();

    vi.useRealTimers();
  });
});
