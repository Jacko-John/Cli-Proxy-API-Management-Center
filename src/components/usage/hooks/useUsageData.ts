import { useCallback, useEffect, useRef, useState } from 'react';
import { usageApi, type UsagePricing } from '@/services/api/usage';
import { apiClient } from '@/services/api/client';
import i18n from '@/i18n';
import { USAGE_STATS_STALE_TIME_MS, useUsageStatsStore } from '@/stores/useUsageStatsStore';
import type { TierMultiplierRule } from '@/utils/tierMultiplier';
import type { ModelPrice, UsageTimeRange } from '@/utils/usage';

export interface UsagePayload {
  total_requests?: number;
  success_count?: number;
  failure_count?: number;
  total_tokens?: number;
  total_cost?: number;
  apis?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface UseUsageDataOptions {
  timeRange?: UsageTimeRange;
  includePricing?: boolean;
}

export interface UseUsageDataReturn {
  usage: UsagePayload | null;
  loading: boolean;
  error: string;
  lastRefreshedAt: Date | null;
  modelPrices: Record<string, ModelPrice>;
  tierMultipliers: TierMultiplierRule[];
  pricingReady: boolean;
  pricingSaving: boolean;
  updatePricing: (
    prices: Record<string, ModelPrice>,
    tierMultipliers: TierMultiplierRule[]
  ) => Promise<void>;
  updateModelContextTiers: (model: string, enabled: boolean) => Promise<void>;
  loadUsage: () => Promise<void>;
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : typeof error === 'string' ? error : 'Unknown error';

export function useUsageData(options: UseUsageDataOptions = {}): UseUsageDataReturn {
  const { timeRange, includePricing = false } = options;
  const usageSnapshot = useUsageStatsStore((state) => state.usage);
  const loading = useUsageStatsStore((state) => state.loading);
  const storeError = useUsageStatsStore((state) => state.error);
  const lastRefreshedAtTs = useUsageStatsStore((state) => state.lastRefreshedAt);
  const loadUsageStats = useUsageStatsStore((state) => state.loadUsageStats);
  const [pricing, setPricing] = useState<UsagePricing | null>(null);
  const [pricingSaving, setPricingSaving] = useState(false);
  const [pricingError, setPricingError] = useState('');
  const pricingLoadSequence = useRef(0);
  const pricingWritePending = useRef(false);

  const loadPricing = useCallback(async () => {
    if (pricingWritePending.current) return;
    const sequence = ++pricingLoadSequence.current;
    const revision = apiClient.getConnectionRevision();
    const isCurrent = () =>
      sequence === pricingLoadSequence.current && revision === apiClient.getConnectionRevision();
    try {
      const updated = await usageApi.getPricing();
      if (!isCurrent()) return;
      setPricing(updated);
      setPricingError('');
    } catch (error) {
      if (!isCurrent()) return;
      setPricingError(errorMessage(error));
      throw error;
    }
  }, []);

  const loadUsage = useCallback(async () => {
    await Promise.all([
      loadUsageStats({
        force: true,
        staleTimeMs: USAGE_STATS_STALE_TIME_MS,
        timeRange,
      }),
      ...(includePricing ? [loadPricing()] : []),
    ]);
  }, [includePricing, loadPricing, loadUsageStats, timeRange]);

  useEffect(() => {
    if (includePricing) {
      void loadPricing().catch(() => {});
    }
  }, [includePricing, loadPricing]);

  useEffect(() => {
    void loadUsageStats({
      staleTimeMs: USAGE_STATS_STALE_TIME_MS,
      timeRange,
    }).catch(() => {});
  }, [loadUsageStats, timeRange]);

  const savePricing = useCallback(
    async (write: () => Promise<UsagePricing>) => {
      if (!pricing) {
        const error = new Error(i18n.t('usage_stats.pricing_not_loaded'));
        setPricingError(error.message);
        throw error;
      }
      if (pricingWritePending.current) return;
      pricingWritePending.current = true;
      pricingLoadSequence.current += 1;
      const revision = apiClient.getConnectionRevision();
      setPricingSaving(true);
      setPricingError('');
      try {
        const updated = await write();
        if (revision !== apiClient.getConnectionRevision()) return;
        setPricing(updated);
        await loadUsageStats({ force: true, timeRange });
      } catch (error) {
        if (revision !== apiClient.getConnectionRevision()) return;
        setPricingError(errorMessage(error));
        throw error;
      } finally {
        pricingWritePending.current = false;
        setPricingSaving(false);
      }
    },
    [loadUsageStats, pricing, timeRange]
  );

  const updatePricing = useCallback(
    (prices: Record<string, ModelPrice>, tierMultipliers: TierMultiplierRule[]) =>
      savePricing(() => usageApi.updatePricing({ prices, tier_multipliers: tierMultipliers })),
    [savePricing]
  );

  const updateModelContextTiers = useCallback(
    (model: string, enabled: boolean) =>
      savePricing(() => {
        if (typeof pricing?.prices[model]?.contextTiersEnabled !== 'boolean') {
          throw new Error(i18n.t('usage_stats.context_tiers_unsupported'));
        }
        return usageApi.setModelContextTiers(model, enabled);
      }),
    [pricing, savePricing]
  );

  return {
    usage: usageSnapshot as UsagePayload | null,
    loading,
    error: pricingError || storeError || '',
    lastRefreshedAt: lastRefreshedAtTs ? new Date(lastRefreshedAtTs) : null,
    modelPrices: pricing?.prices ?? {},
    tierMultipliers: pricing?.tier_multipliers ?? [],
    pricingReady: pricing !== null,
    pricingSaving,
    updatePricing,
    updateModelContextTiers,
    loadUsage,
  };
}
