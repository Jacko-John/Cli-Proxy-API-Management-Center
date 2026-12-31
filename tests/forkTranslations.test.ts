import { describe, expect, test } from 'bun:test';
import { createInstance } from 'i18next';
import i18n from '../src/i18n/index';
import { forkTranslations, registerForkTranslations } from '../src/i18n/forkTranslations';
import { quotaTranslations } from '../src/features/safety/quotaTranslations';
import { pricingTranslations } from '../src/i18n/pricingTranslations';
import { LANGUAGE_ORDER } from '@/utils/constants';

describe('fork translation registration', () => {
  for (const [language, translations] of Object.entries(forkTranslations)) {
    test(`preserves upstream text and adds missing nested plugin keys for ${language}`, async () => {
      const base = {
        nav: { dashboard: 'Upstream dashboard', monitoring_center: 'Upstream monitoring' },
        common: { cancel: 'Upstream cancel' },
      };
      const original = structuredClone(base);
      const instance = createInstance();
      await instance.init({
        resources: { [language]: { translation: base } },
        lng: language,
        fallbackLng: 'zh-CN',
      });

      registerForkTranslations(instance);

      expect(instance.t('nav.dashboard')).toBe('Upstream dashboard');
      expect(instance.t('common.cancel')).toBe('Upstream cancel');
      expect(instance.t('nav.monitoring_center')).toBe('Upstream monitoring');
      expect(instance.t('nav.usage_notifications')).toBe(translations.nav.usage_notifications);
      expect(instance.t('usage_notifications.title')).toBe(translations.usage_notifications.title);
      expect(base).toEqual(original);

      const registered = structuredClone(instance.getResourceBundle(language, 'translation'));
      registerForkTranslations(instance);
      expect(instance.getResourceBundle(language, 'translation')).toEqual(registered);
    });

    test(`has fork text available immediately after app initialization for ${language}`, () => {
      expect(i18n.t('nav.usage_notifications', { lng: language })).toBe(
        translations.nav.usage_notifications
      );
    });
  }

  test('preserves existing empty values and incompatible upstream resource shapes', async () => {
    const base = {
      nav: 'Upstream navigation schema',
      nav_meta: { monitoring_center: '', credential_center: null, safety_center: undefined },
      codex_quota: ['Upstream quota labels'],
      usage_stats: null,
    };
    const original = structuredClone(base);
    const instance = createInstance();
    await instance.init({ resources: { en: { translation: base } }, lng: 'en' });

    registerForkTranslations(instance);

    const registered = instance.getResourceBundle('en', 'translation');
    expect(registered.nav).toBe(base.nav);
    expect(registered.nav_meta).toEqual(base.nav_meta);
    expect(registered.codex_quota).toEqual(base.codex_quota);
    expect(registered.usage_stats).toBeNull();
    expect(registered.usage_notifications).toEqual(forkTranslations.en.usage_notifications);
    expect(base).toEqual(original);
  });

  test('keeps an additional upstream language and uses existing fallback for fork keys', async () => {
    const instance = createInstance();
    await instance.init({
      resources: {
        vi: { translation: { nav: { dashboard: 'Bảng điều khiển' } } },
      },
      lng: 'vi',
      fallbackLng: 'zh-CN',
    });

    registerForkTranslations(instance);

    expect(instance.t('nav.dashboard')).toBe('Bảng điều khiển');
    expect(instance.t('nav.usage_notifications')).toBe(
      forkTranslations['zh-CN'].nav.usage_notifications
    );
    expect(instance.getResourceBundle('vi', 'translation')).toEqual({
      nav: { dashboard: 'Bảng điều khiển', safety_center: 'Hạn mức và an toàn' },
      usage_stats: pricingTranslations.vi,
      nav_meta: { safety_center: expect.any(String) },
      safety_center: {
        ...quotaTranslations.vi,
        title: 'Hạn mức và an toàn',
        description: expect.any(String),
      },
    });
  });

  test('the sidebar and page share the limits and safety title without language fallback', () => {
    expect(i18n.t('nav.safety_center', { lng: 'zh-CN' })).toBe('限额与安全');
    for (const lng of LANGUAGE_ORDER) {
      const read = (key: string) => i18n.getResource(lng, 'translation', key);
      const title = read('safety_center.title');
      expect(title?.trim()).toBeTruthy();
      expect(read('nav.safety_center')).toBe(title);
      expect(read('nav_meta.safety_center')?.trim()).toBeTruthy();
      expect(read('safety_center.description')?.trim()).toBeTruthy();
    }
  });

  test('quota controls have translated labels and window placeholders in every language', () => {
    expect(Object.keys(quotaTranslations).sort()).toEqual([...LANGUAGE_ORDER].sort());
    for (const [lng, values] of Object.entries(quotaTranslations)) {
      const keys = Object.keys(values).filter((key) => key.startsWith('quota_'));
      expect(keys.sort()).toEqual(Object.keys(quotaTranslations.en).sort());
      for (const key of keys) {
        expect(i18n.getResource(lng, 'translation', 'safety_center.' + key)?.trim()).toBeTruthy();
      }
      expect(i18n.t('safety_center.quota_exceeded', { lng, window: '7d' })).toContain('7d');
    }
  });

  test('pricing controls have matching, nonempty messages in every registered language', () => {
    expect(Object.keys(pricingTranslations).sort()).toEqual([...LANGUAGE_ORDER].sort());
    for (const [language, translations] of Object.entries(pricingTranslations)) {
      expect(Object.keys(translations).sort()).toEqual(Object.keys(pricingTranslations.en).sort());
      for (const [key, value] of Object.entries(translations)) {
        expect(value.trim()).not.toBe('');
        expect(i18n.t(`usage_stats.${key}`, { lng: language })).toBe(value);
      }
    }
  });
});
