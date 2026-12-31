import { afterEach, describe, expect, test } from 'bun:test';
import { apiClient } from '../src/services/api/client';
import { usageSafetyApi } from '../src/services/api/usage';

const originalGet = apiClient.get;
const originalPost = apiClient.post;
const originalPut = apiClient.put;
const originalDelete = apiClient.delete;

afterEach(() => {
  apiClient.get = originalGet;
  apiClient.post = originalPost;
  apiClient.put = originalPut;
  apiClient.delete = originalDelete;
});

describe('usage safety API', () => {
  test('loads API key safety state from the plugin route', async () => {
    let request: { url: string; timeout?: number } | undefined;
    apiClient.get = (async (url: string, config) => {
      request = { url, timeout: config?.timeout };
      return { keys: [] };
    }) as typeof apiClient.get;

    await usageSafetyApi.getKeys();

    expect(request).toEqual({
      url: '/v0/management/plugins/jacko-usage-statistics/safety/keys',
      timeout: 60_000,
    });
  });

  test('keeps the full API key in the safety history POST body', async () => {
    let request: { url: string; data: unknown; timeout?: number } | undefined;
    apiClient.post = (async (url: string, data, config) => {
      request = { url, data, timeout: config?.timeout };
      return { history: [] };
    }) as typeof apiClient.post;

    const query = {
      api_key: 'client-secret',
      blocked_only: true,
      before_time: 100,
      before_id: 'record-id',
      limit: 50,
    };
    await usageSafetyApi.getHistory(query);

    expect(request).toEqual({
      url: '/v0/management/plugins/jacko-usage-statistics/safety/history',
      data: query,
      timeout: 60_000,
    });
  });

  test('sends disabled keys in the POST request body', async () => {
    let request: { url: string; data: unknown; timeout?: number } | undefined;
    apiClient.post = (async (url: string, data, config) => {
      request = { url, data, timeout: config?.timeout };
      return { disabled: ['client-secret'], already_disabled: [], missing: [] };
    }) as typeof apiClient.post;

    await usageSafetyApi.disableKeys(['client-secret']);

    expect(request).toEqual({
      url: '/v0/management/plugins/jacko-usage-statistics/safety/disabled',
      data: { api_keys: ['client-secret'] },
      timeout: 60_000,
    });
  });

  test('sends release keys in the DELETE request body', async () => {
    let request: { url: string; data: unknown; timeout?: number } | undefined;
    apiClient.delete = (async (url: string, config) => {
      request = { url, data: config?.data, timeout: config?.timeout };
      return { released: ['client-secret'], not_blocked: [] };
    }) as typeof apiClient.delete;

    await usageSafetyApi.releaseLimits(['client-secret']);

    expect(request).toEqual({
      url: '/v0/management/plugins/jacko-usage-statistics/safety/limits',
      data: { api_keys: ['client-secret'] },
      timeout: 60_000,
    });
  });

  test('sends enabled keys in the DELETE request body', async () => {
    let request: { url: string; data: unknown; timeout?: number } | undefined;
    apiClient.delete = (async (url: string, config) => {
      request = { url, data: config?.data, timeout: config?.timeout };
      return { enabled: ['client-secret'], already_enabled: [], missing: [] };
    }) as typeof apiClient.delete;

    await usageSafetyApi.enableKeys(['client-secret']);

    expect(request).toEqual({
      url: '/v0/management/plugins/jacko-usage-statistics/safety/disabled',
      data: { api_keys: ['client-secret'] },
      timeout: 60_000,
    });
  });

  test('reads and updates API key USD quota from the plugin route', async () => {
    let getReq: { url: string; timeout?: number } | undefined;
    apiClient.get = (async (url: string, config) => {
      getReq = { url, timeout: config?.timeout };
      return {
        revision: 'first',
        enabled: false,
        default: { cost_24h: 0, cost_7d: 0, cost_30d: 0 },
        keys: {},
        statuses: [],
      };
    }) as typeof apiClient.get;

    await usageSafetyApi.getQuota();
    expect(getReq).toEqual({
      url: '/v0/management/plugins/jacko-usage-statistics/usage/quota',
      timeout: 60_000,
    });

    let putReq: { url: string; data: unknown; timeout?: number } | undefined;
    apiClient.put = (async (url: string, data, config) => {
      putReq = { url, data, timeout: config?.timeout };
      return { ...(data as object), statuses: [] };
    }) as typeof apiClient.put;

    const payload = {
      enabled: true,
      default: { cost_24h: 5, cost_7d: 20, cost_30d: 0 },
      keys: { 'sk-admin': { exempt: true, cost_24h: 0, cost_7d: 0, cost_30d: 0 } },
    };
    getReq = undefined;
    await usageSafetyApi.updateQuota((current) => {
      expect(current.enabled).toBe(false);
      return payload;
    });
    expect(getReq).toEqual({
      url: '/v0/management/plugins/jacko-usage-statistics/usage/quota',
      timeout: 60_000,
    });
    expect(putReq).toEqual({
      url: '/v0/management/plugins/jacko-usage-statistics/usage/quota',
      data: { ...payload, revision: 'first' },
      timeout: 60_000,
    });
  });

  test('reapplies only the requested edit to a fresh snapshot on a write conflict', async () => {
    let reads = 0;
    const writes: unknown[] = [];
    const rule = { exempt: true, cost_24h: 0, cost_7d: 0, cost_30d: 0 };
    const limits = { cost_24h: 5, cost_7d: 0, cost_30d: 0 };
    apiClient.get = (async () => ({
      revision: String(++reads),
      enabled: false,
      default: limits,
      keys: reads === 1 ? {} : { added: rule },
      statuses: [],
    })) as typeof apiClient.get;
    apiClient.put = (async (_url, config) => {
      writes.push(config);
      if (writes.length === 1) throw { status: 409 };
      return config;
    }) as typeof apiClient.put;
    await usageSafetyApi.updateQuota(({ keys }) => ({ enabled: true, default: limits, keys }));
    expect(writes).toEqual([
      { revision: '1', enabled: true, default: limits, keys: {} },
      { revision: '2', enabled: true, default: limits, keys: { added: rule } },
    ]);
  });

  test('never sends a replacement on a conflict, failed read or connection change', async () => {
    let writes = 0;
    apiClient.put = (async () => {
      writes++;
    }) as typeof apiClient.put;
    apiClient.get = (async () => ({})) as typeof apiClient.get;
    await expect(usageSafetyApi.updateQuota(() => null)).rejects.toThrow();
    apiClient.get = async () => {
      throw new Error('unavailable');
    };
    await expect(usageSafetyApi.updateQuota(() => null)).rejects.toThrow('unavailable');

    const originalRevision = apiClient.getConnectionRevision;
    let revision = 1;
    try {
      apiClient.getConnectionRevision = () => revision;
      apiClient.get = (async () => {
        revision++;
        return {};
      }) as typeof apiClient.get;
      await expect(usageSafetyApi.updateQuota((data) => data)).rejects.toThrow(
        'connection changed'
      );
    } finally {
      apiClient.getConnectionRevision = originalRevision;
    }
    expect(writes).toBe(0);
  });
});
