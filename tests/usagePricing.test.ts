import { afterEach, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  PriceSettingsCard,
  type PriceSettingsCardProps,
} from '@/components/usage/PriceSettingsCard';
import { useUsageData, type UseUsageDataReturn } from '@/components/usage/hooks/useUsageData';
import { usageApi } from '@/services/api/usage';
import { useUsageStatsStore } from '@/stores/useUsageStatsStore';
import i18n from '@/i18n';
import { resolvePriceForContext } from '@/utils/usage';

const original = {
  getPricing: usageApi.getPricing,
  getSummary: usageApi.getSummary,
  updatePricing: usageApi.updatePricing,
  setModelContextTiers: usageApi.setModelContextTiers,
};

afterEach(() => {
  Object.assign(usageApi, original);
  useUsageStatsStore.getState().clearUsageStats();
});

const props: PriceSettingsCardProps = {
  modelNames: ['model-a', 'model-b'],
  modelPrices: {
    'model-a': { input: 1, output: 2, cacheCreate: 0, cacheRead: 0, contextTiersEnabled: true },
    'model-b': { input: 1, output: 2, cacheCreate: 0, cacheRead: 0, contextTiersEnabled: false },
  },
  tierMultipliers: [],
  ready: true,
  saving: false,
  onPricingChange: async () => {},
  onModelContextTiersChange: async () => {},
};

describe('usage pricing controls', () => {
  test('the same request uses base or tier prices independently for each model', () => {
    const rate = {
      input: 1,
      output: 2,
      cacheCreate: 0,
      cacheRead: 0,
      contextTiers: [{ threshold: 100, input: 10, output: 20, cacheCreate: 0, cacheRead: 0 }],
    };
    expect(resolvePriceForContext({ ...rate, contextTiersEnabled: false }, 1000).input).toBe(1);
    expect(resolvePriceForContext({ ...rate, contextTiersEnabled: true }, 1000).input).toBe(10);
  });
  test('every visible write control is disabled before pricing loads', () => {
    const markup = renderToStaticMarkup(
      createElement(PriceSettingsCard, { ...props, ready: false })
    );
    const controls = markup.match(/<(?:button|input)\b[^>]*>/g) ?? [];
    expect(controls.length).toBeGreaterThan(0);
    expect(controls.every((tag) => /\bdisabled(?:="")?/.test(tag))).toBe(true);
    expect(markup).toContain(i18n.t('usage_stats.pricing_not_loaded'));
  });

  test('legacy plugins show an upgrade message without a misleading unchecked switch', () => {
    const markup = renderToStaticMarkup(
      createElement(PriceSettingsCard, {
        ...props,
        modelPrices: {
          'model-a': { input: 1, output: 2, cacheCreate: 0, cacheRead: 0 },
        },
      })
    );
    expect(markup).not.toContain('type="checkbox"');
    expect(markup).toContain(i18n.t('usage_stats.context_tiers_unsupported'));
    expect(markup).not.toContain(i18n.t('usage_stats.context_tiers_hint'));
  });

  test('each model renders its own independently confirmed switch', () => {
    const markup = renderToStaticMarkup(createElement(PriceSettingsCard, props));
    const checkboxes = markup.match(/<input\b[^>]*type="checkbox"[^>]*>/g) ?? [];
    expect(checkboxes).toHaveLength(2);
    expect(checkboxes[0]).toContain('model-a');
    expect(checkboxes[0]).toContain('checked');
    expect(checkboxes[1]).toContain('model-b');
    expect(checkboxes[1]).not.toContain('checked');
    expect(checkboxes.every((checkbox) => !checkbox.includes('disabled'))).toBe(true);
  });

  test('the hook refuses both write operations before loading and after a failed initial read', async () => {
    let snapshot: UseUsageDataReturn | undefined;
    function Probe() {
      snapshot = useUsageData({ includePricing: true, timeRange: 'all' });
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    let writes = 0;
    usageApi.updatePricing = async () => {
      writes++;
      throw new Error('write must not run');
    };
    usageApi.setModelContextTiers = async () => {
      writes++;
      throw new Error('write must not run');
    };
    usageApi.getSummary = async () => ({ total_requests: 0, apis: {} });
    usageApi.getPricing = async () => {
      throw new Error('fixture read failure');
    };

    expect(snapshot!.pricingReady).toBe(false);
    expect(snapshot!.modelPrices).toEqual({});
    await expect(snapshot!.updatePricing({}, [])).rejects.toThrow(
      i18n.t('usage_stats.pricing_not_loaded')
    );
    await expect(snapshot!.loadUsage()).rejects.toThrow('fixture read failure');
    await expect(snapshot!.updateModelContextTiers('model-a', true)).rejects.toThrow(
      i18n.t('usage_stats.pricing_not_loaded')
    );
    expect(writes).toBe(0);
  });
});
