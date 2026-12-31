import { describe, expect, test } from 'bun:test';
import type {
  QuotaStatusResponse,
  SafetyHistoryItem,
  SafetyKeyStatus,
} from '../src/types/usageSafety';
import {
  formatQuotaInput,
  formatSafetyFailureBody,
  formatUsd,
  historyCursor,
  mergeQuotaStatuses,
  mergeQuotaEdit,
  quotaEditorLimits,
  hasQuotaRule,
  parseQuotaAmount,
  sortSafetyKeys,
  summarizeSafetyKeys,
  withQuotaKeyRule,
} from '../src/features/safety/logic';

const safetyKey = (overrides: Partial<SafetyKeyStatus>): SafetyKeyStatus => ({
  api_key: 'key',
  total_trigger_count: 0,
  window_trigger_count: 0,
  total_limit_count: 0,
  manual_disabled: false,
  blocked: false,
  blocked_until: 0,
  ...overrides,
});

const historyItem = (overrides: Partial<SafetyHistoryItem>): SafetyHistoryItem => ({
  api_key: 'key',
  occurred_at: 1,
  usage_record_id: 'record',
  blocked_until: 0,
  manual_released_at: 0,
  provider: 'codex',
  model: 'gpt-5-codex',
  failure_status_code: 400,
  failure_body: null,
  status: 'not_limited',
  ...overrides,
});

describe('safety center logic', () => {
  test('sorts manually disabled keys before active limits and recent activity', () => {
    const sorted = sortSafetyKeys([
      safetyKey({ api_key: 'quiet', total_trigger_count: 10 }),
      safetyKey({ api_key: 'recent', window_trigger_count: 3 }),
      safetyKey({ api_key: 'blocked', blocked: true, window_trigger_count: 1 }),
      safetyKey({ api_key: 'disabled', manual_disabled: true }),
    ]);

    expect(sorted.map((item) => item.api_key)).toEqual(['disabled', 'blocked', 'recent', 'quiet']);
  });

  test('summarizes counters without changing key data', () => {
    const keys = [
      safetyKey({
        blocked: true,
        manual_disabled: true,
        total_trigger_count: 5,
        total_limit_count: 2,
      }),
      safetyKey({ api_key: 'second', total_trigger_count: 3, total_limit_count: 1 }),
    ];

    expect(summarizeSafetyKeys(keys)).toEqual({
      keys: 2,
      disabledKeys: 1,
      activeLimits: 1,
      totalTriggers: 8,
      totalLimits: 3,
    });
  });

  test('renders structured failure bodies as readable JSON', () => {
    expect(formatSafetyFailureBody({ error: { code: 'cyber_policy' } })).toBe(
      '{\n  "error": {\n    "code": "cyber_policy"\n  }\n}'
    );
    expect(formatSafetyFailureBody('plain text')).toBe('plain text');
    expect(formatSafetyFailureBody(null)).toBe('');
  });

  test('uses the final history row as the composite pagination cursor', () => {
    const history = [
      historyItem({ occurred_at: 20, usage_record_id: 'newer' }),
      historyItem({ occurred_at: 10, usage_record_id: 'older' }),
    ];

    expect(historyCursor(history)).toEqual({ before_time: 10, before_id: 'older' });
    expect(historyCursor([])).toBeUndefined();
  });

  test('parses and formats USD quota amounts cleanly', () => {
    expect(parseQuotaAmount('')).toBe(0);
    expect(parseQuotaAmount('  ')).toBe(0);
    expect(parseQuotaAmount('12.5')).toBe(12.5);
    expect(parseQuotaAmount('-1')).toBeNull();
    expect(parseQuotaAmount('abc')).toBeNull();
    expect(formatQuotaInput(0)).toBe('');
    expect(formatQuotaInput(5)).toBe('5');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(0.0042)).toBe('$0.0042');
    expect(formatUsd(12.345)).toBe('$12.35');
  });

  test('merges configured CPA keys with backend quota statuses and sorts exceeded first', () => {
    const response: QuotaStatusResponse = {
      revision: 'first',
      enabled: true,
      default: { cost_24h: 5, cost_7d: 20, cost_30d: 0 },
      keys: {
        'sk-admin': { exempt: true, cost_24h: 0, cost_7d: 0, cost_30d: 0 },
      },
      statuses: [
        {
          api_key: 'sk-active',
          cost_24h: 2,
          cost_7d: 10,
          cost_30d: 10,
          exempt: false,
          custom: false,
          effective: { cost_24h: 5, cost_7d: 20, cost_30d: 0 },
          exceeded: false,
        },
        {
          api_key: 'sk-over',
          cost_24h: 6,
          cost_7d: 6,
          cost_30d: 6,
          exempt: false,
          custom: false,
          effective: { cost_24h: 5, cost_7d: 20, cost_30d: 0 },
          exceeded: true,
          exceeded_window: '24h',
        },
      ],
    };

    const merged = mergeQuotaStatuses(response, ['sk-active', 'sk-unused', 'sk-admin']);
    expect(merged.map((row) => row.api_key)).toEqual([
      'sk-over',
      'sk-active',
      'sk-admin',
      'sk-unused',
    ]);
    expect(merged[2]).toMatchObject({ api_key: 'sk-admin', exempt: true, custom: true });
    expect(merged[3]).toMatchObject({
      api_key: 'sk-unused',
      cost_24h: 0,
      custom: false,
      effective: { cost_24h: 5, cost_7d: 20, cost_30d: 0 },
    });

    const added = withQuotaKeyRule(response, 'sk-unused', {
      exempt: false,
      cost_24h: 10,
      cost_7d: 30,
      cost_30d: 0,
    });
    expect(added.keys['sk-unused']).toEqual({
      exempt: false,
      cost_24h: 10,
      cost_7d: 30,
      cost_30d: 0,
    });

    const reset = withQuotaKeyRule(response, 'sk-admin', null);
    expect(reset.keys['sk-admin']).toBeUndefined();

    const partial = mergeQuotaStatuses({} as QuotaStatusResponse, ['sk-only']);
    expect(partial).toEqual([
      {
        api_key: 'sk-only',
        cost_24h: 0,
        cost_7d: 0,
        cost_30d: 0,
        exempt: false,
        custom: false,
        effective: { cost_24h: 0, cost_7d: 0, cost_30d: 0 },
        exceeded: false,
        exceeded_window: '',
      },
    ]);
  });
});

describe('quota edits', () => {
  const defaults = { cost_24h: 5, cost_7d: 20, cost_30d: 50 };
  const custom = { ...defaults, exempt: false, cost_24h: 2 };
  const exempt = { exempt: true, cost_24h: 0, cost_7d: 0, cost_30d: 0 };
  const initial: QuotaStatusResponse = {
    revision: 'first',
    enabled: true,
    default: defaults,
    keys: { A: custom, B: exempt },
    statuses: [],
  };

  test('removing an exemption starts with the defaults and existing rules cannot be added twice', () => {
    expect(quotaEditorLimits(initial, 'B')).toEqual(defaults);
    expect(quotaEditorLimits(initial, 'A').cost_24h).toBe(2);
    expect(hasQuotaRule(initial, ' A ')).toBe(true);
    expect(hasQuotaRule(initial, 'B')).toBe(true);
    expect(hasQuotaRule(initial, 'C')).toBe(false);
  });

  test('saving defaults keeps new keys and saving a key keeps newer defaults', () => {
    const latest = { ...initial, keys: { ...initial.keys, C: custom } };
    const updated = mergeQuotaEdit(initial, latest, { enabled: false, default: defaults });
    expect(updated).toEqual({ enabled: false, default: defaults, keys: latest.keys });
    const changed = { ...latest, enabled: false, default: { ...defaults, cost_7d: 99 } };
    expect(mergeQuotaEdit(initial, changed, { apiKey: 'B', rule: null })).toEqual({
      enabled: false,
      default: changed.default,
      keys: { A: custom, C: custom },
    });
    expect(changed.keys.B).toEqual(exempt);
  });

  test('rejects overwriting another edit to the same rule, including reset and creation', () => {
    const latest = { ...initial, keys: { A: exempt, C: custom }, enabled: false };
    for (const apiKey of ['A', 'B', 'C']) {
      expect(mergeQuotaEdit(initial, latest, { apiKey, rule: custom })).toBeNull();
      expect(mergeQuotaEdit(initial, latest, { apiKey, rule: null })).toBeNull();
    }
    expect(mergeQuotaEdit(initial, latest, { enabled: true, default: defaults })).toBeNull();
  });
});
