/**
 * 使用统计相关 API
 */

import { guardConfigConnection } from './configValue';
import { usagePluginClient, USAGE_PLUGIN_API_BASE } from './usagePluginClient';
import {
  computeKeyStats,
  normalizeUsageData,
  type KeyStats,
  type ModelPrice,
  type UsageDeleteResponse,
  type UsageQueryRange,
  type UsageStatsSnapshot,
  type UsageTimeRange,
} from '@/utils/usage';
import type { TierMultiplierRule } from '@/utils/tierMultiplier';
import i18n from '@/i18n';
import type {
  QuotaConfig,
  QuotaStatusResponse,
  SafetyDisableResult,
  SafetyEnableResult,
  SafetyHistoryQuery,
  SafetyHistoryResponse,
  SafetyKeysResponse,
  SafetyReleaseResult,
} from '@/types/usageSafety';

const USAGE_TIMEOUT_MS = 60 * 1000;
const PRICING_UPDATE_TIMEOUT_MS = 0;

// Jacko 用量插件端点（官方 CPA 已移除内建 usage API，改由插件提供）。
const USAGE_ENDPOINT = `${USAGE_PLUGIN_API_BASE}/usage`;
const PRICING_ENDPOINT = `${USAGE_PLUGIN_API_BASE}/pricing`;
const QUOTA_ENDPOINT = `${USAGE_ENDPOINT}/quota`;
const SAFETY_ENDPOINT = `${USAGE_PLUGIN_API_BASE}/safety`;

export interface CredentialWindowQuery {
  id: string;
  auth_index?: string;
  source?: string;
  category?: 'all' | 'claude_gpt' | 'gemini';
  start: number;
  end: number;
}

export interface CredentialWindowSummary {
  requests: number;
  success_count: number;
  failure_count: number;
  tokens: number;
  cost: number;
}

export interface CredentialWindowsResponse {
  windows: Record<string, CredentialWindowSummary>;
}

export interface UsagePricing {
  prices: Record<string, ModelPrice>;
  tier_multipliers: TierMultiplierRule[];
}

export const usageApi = {
  /**
   * 读取插件预先计算的统计快照。
   */
  getSummary: (range: UsageTimeRange) =>
    usagePluginClient.post<UsageStatsSnapshot>(
      USAGE_ENDPOINT,
      { range },
      { timeout: USAGE_TIMEOUT_MS }
    ),

  /**
   * 按需获取最新请求事件；插件端始终限制为最多 100 条。
   */
  getUsage: (params?: UsageQueryRange) =>
    usagePluginClient.get<Record<string, unknown>>(USAGE_ENDPOINT, {
      timeout: USAGE_TIMEOUT_MS,
      params: { ...params, limit: 100 },
    }),

  getCredentialWindows: (windows: CredentialWindowQuery[]) =>
    usagePluginClient.post<CredentialWindowsResponse>(
      `${USAGE_ENDPOINT}/credential-windows`,
      { windows },
      { timeout: USAGE_TIMEOUT_MS }
    ),

  getPricing: () =>
    usagePluginClient.get<UsagePricing>(PRICING_ENDPOINT, {
      timeout: USAGE_TIMEOUT_MS,
    }),

  updatePricing: ({ prices, tier_multipliers }: UsagePricing) => {
    // Ordinary price saves retain each model's latest switch on the backend.
    const priceUpdates = Object.fromEntries(
      Object.entries(prices).map(([model, value]) => {
        const price = { ...value };
        delete price.contextTiersEnabled;
        return [model, price];
      })
    );
    return usagePluginClient.put<UsagePricing>(
      PRICING_ENDPOINT,
      { prices: priceUpdates, tier_multipliers },
      { timeout: PRICING_UPDATE_TIMEOUT_MS }
    );
  },

  async setModelContextTiers(model: string, enabled: boolean): Promise<UsagePricing> {
    const updated = await usagePluginClient.patch<UsagePricing>(
      PRICING_ENDPOINT,
      { model, context_tiers_enabled: enabled },
      { timeout: PRICING_UPDATE_TIMEOUT_MS }
    );
    if (updated.prices[model]?.contextTiersEnabled !== enabled) {
      throw new Error(i18n.t('usage_stats.context_tiers_save_unconfirmed'));
    }
    return updated;
  },

  /**
   * 删除指定 usage 记录
   */
  deleteUsage: (ids: string[]) =>
    usagePluginClient.delete<UsageDeleteResponse>(USAGE_ENDPOINT, {
      timeout: USAGE_TIMEOUT_MS,
      data: { ids },
    }),

  /**
   * 计算密钥成功/失败统计，必要时会先获取 usage 数据
   */
  async getKeyStats(usageData?: unknown): Promise<KeyStats> {
    let payload = usageData;
    if (!payload) {
      payload = await usageApi.getSummary('all');
    }
    return computeKeyStats(normalizeUsageData(payload));
  },
};

export const usageSafetyApi = {
  getKeys: () =>
    usagePluginClient.get<SafetyKeysResponse>(`${SAFETY_ENDPOINT}/keys`, {
      timeout: USAGE_TIMEOUT_MS,
    }),

  getHistory: (query: SafetyHistoryQuery) =>
    usagePluginClient.post<SafetyHistoryResponse>(`${SAFETY_ENDPOINT}/history`, query, {
      timeout: USAGE_TIMEOUT_MS,
    }),

  releaseLimits: (apiKeys: string[]) =>
    usagePluginClient.delete<SafetyReleaseResult>(`${SAFETY_ENDPOINT}/limits`, {
      timeout: USAGE_TIMEOUT_MS,
      data: { api_keys: apiKeys },
    }),

  disableKeys: (apiKeys: string[]) =>
    usagePluginClient.post<SafetyDisableResult>(
      `${SAFETY_ENDPOINT}/disabled`,
      { api_keys: apiKeys },
      { timeout: USAGE_TIMEOUT_MS }
    ),

  enableKeys: (apiKeys: string[]) =>
    usagePluginClient.delete<SafetyEnableResult>(`${SAFETY_ENDPOINT}/disabled`, {
      timeout: USAGE_TIMEOUT_MS,
      data: { api_keys: apiKeys },
    }),

  getQuota: () =>
    usagePluginClient.get<QuotaStatusResponse>(QUOTA_ENDPOINT, {
      timeout: USAGE_TIMEOUT_MS,
    }),

  async updateQuota(
    edit: (latest: QuotaStatusResponse) => QuotaConfig | null
  ): Promise<QuotaStatusResponse> {
    const assertConnection = guardConfigConnection();
    // A concurrent write invalidates the revision. Reapply once to the latest
    // configuration only if the edited rule itself has not changed.
    for (let attempt = 0; attempt < 2; attempt++) {
      const latest = await usageSafetyApi.getQuota();
      assertConnection();
      const config = edit(latest);
      if (!config || !latest.revision) break;
      try {
        return await usagePluginClient.put<QuotaStatusResponse>(
          QUOTA_ENDPOINT,
          { ...config, revision: latest.revision },
          { timeout: USAGE_TIMEOUT_MS }
        );
      } catch (error) {
        if ((error as { status?: number })?.status !== 409) throw error;
        assertConnection();
      }
    }
    throw new Error(i18n.t('safety_center.quota_conflict'));
  },
};
