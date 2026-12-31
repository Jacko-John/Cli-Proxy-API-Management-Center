import type {
  QuotaConfig,
  QuotaKeyRule,
  QuotaKeyStatus,
  QuotaLimits,
  QuotaStatusResponse,
  SafetyHistoryItem,
  SafetyKeyStatus,
} from '@/types/usageSafety';

export interface SafetySummary {
  keys: number;
  disabledKeys: number;
  activeLimits: number;
  totalTriggers: number;
  totalLimits: number;
}

export const EMPTY_QUOTA_LIMITS: QuotaLimits = {
  cost_24h: 0,
  cost_7d: 0,
  cost_30d: 0,
};

export const sortSafetyKeys = (keys: SafetyKeyStatus[]): SafetyKeyStatus[] =>
  [...keys].sort((left, right) => {
    if (left.manual_disabled !== right.manual_disabled) return left.manual_disabled ? -1 : 1;
    if (left.blocked !== right.blocked) return left.blocked ? -1 : 1;
    if (left.window_trigger_count !== right.window_trigger_count) {
      return right.window_trigger_count - left.window_trigger_count;
    }
    if (left.total_trigger_count !== right.total_trigger_count) {
      return right.total_trigger_count - left.total_trigger_count;
    }
    return left.api_key.localeCompare(right.api_key);
  });

export const summarizeSafetyKeys = (keys: SafetyKeyStatus[]): SafetySummary =>
  keys.reduce<SafetySummary>(
    (summary, key) => ({
      keys: summary.keys + 1,
      disabledKeys: summary.disabledKeys + (key.manual_disabled ? 1 : 0),
      activeLimits: summary.activeLimits + (key.blocked ? 1 : 0),
      totalTriggers: summary.totalTriggers + key.total_trigger_count,
      totalLimits: summary.totalLimits + key.total_limit_count,
    }),
    { keys: 0, disabledKeys: 0, activeLimits: 0, totalTriggers: 0, totalLimits: 0 }
  );

export const formatSafetyFailureBody = (body: unknown): string => {
  if (body === null || body === undefined || body === '') return '';
  if (typeof body === 'string') return body;
  return JSON.stringify(body, null, 2) ?? String(body);
};

export const historyCursor = (history: SafetyHistoryItem[]) => {
  const last = history[history.length - 1];
  return last ? { before_time: last.occurred_at, before_id: last.usage_record_id } : undefined;
};

export const parseQuotaAmount = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (trimmed === '') return 0;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
};

export const formatQuotaInput = (value: number): string => (value > 0 ? String(value) : '');

export const formatUsd = (value: number): string => {
  if (!Number.isFinite(value) || value <= 0) return '$0.00';
  if (value < 0.01) return `$${value.toFixed(4)}`;
  return `$${value.toFixed(2)}`;
};

const ruleForKey = (quota: QuotaConfig, key: string) =>
  Object.prototype.hasOwnProperty.call(quota.keys ?? {}, key) ? quota.keys[key] : undefined;

export const quotaEditorLimits = (quota: QuotaConfig, key: string): QuotaLimits => {
  const rule = ruleForKey(quota, key);
  return rule && !rule.exempt ? rule : quota.default;
};

export const hasQuotaRule = (quota: QuotaConfig, key: string) =>
  Boolean(ruleForKey(quota, key.trim()));

export const mergeQuotaStatuses = (
  quota: QuotaStatusResponse,
  configuredKeys: string[]
): QuotaKeyStatus[] => {
  const defaultLimits: QuotaLimits = {
    cost_24h: quota.default?.cost_24h ?? 0,
    cost_7d: quota.default?.cost_7d ?? 0,
    cost_30d: quota.default?.cost_30d ?? 0,
  };
  const byKey = new Map<string, QuotaKeyStatus>();
  for (const item of quota.statuses ?? []) {
    byKey.set(item.api_key, item);
  }
  for (const rawKey of configuredKeys) {
    const apiKey = rawKey.trim();
    if (!apiKey || byKey.has(apiKey)) continue;
    const customRule = ruleForKey(quota, apiKey);
    const exempt = Boolean(customRule?.exempt);
    const effective: QuotaLimits = customRule
      ? exempt
        ? { ...EMPTY_QUOTA_LIMITS }
        : {
            cost_24h: customRule.cost_24h ?? 0,
            cost_7d: customRule.cost_7d ?? 0,
            cost_30d: customRule.cost_30d ?? 0,
          }
      : { ...defaultLimits };
    byKey.set(apiKey, {
      api_key: apiKey,
      cost_24h: 0,
      cost_7d: 0,
      cost_30d: 0,
      exempt,
      custom: Boolean(customRule),
      effective,
      exceeded: false,
      exceeded_window: '',
    });
  }
  return [...byKey.values()].sort((left, right) => {
    if (left.exceeded !== right.exceeded) return left.exceeded ? -1 : 1;
    if (left.cost_24h !== right.cost_24h) return right.cost_24h - left.cost_24h;
    if (left.cost_7d !== right.cost_7d) return right.cost_7d - left.cost_7d;
    if (left.custom !== right.custom) return left.custom ? -1 : 1;
    return left.api_key.localeCompare(right.api_key);
  });
};

export const withQuotaKeyRule = (
  quota: QuotaStatusResponse,
  apiKey: string,
  rule: QuotaKeyRule | null
): QuotaConfig => {
  const key = apiKey.trim();
  if (key && rule) {
    const value = rule.exempt ? { ...EMPTY_QUOTA_LIMITS, exempt: true } : rule;
    return {
      enabled: quota.enabled,
      default: quota.default,
      keys: { ...quota.keys, [key]: value },
    };
  }
  const keys = { ...quota.keys };
  if (key) delete keys[key];
  return { enabled: quota.enabled, default: quota.default, keys };
};

export type QuotaEdit =
  { apiKey: string; rule: QuotaKeyRule | null } | Pick<QuotaConfig, 'enabled' | 'default'>;

const sameLimits = (a: QuotaLimits, b: QuotaLimits) =>
  a.cost_24h === b.cost_24h && a.cost_7d === b.cost_7d && a.cost_30d === b.cost_30d;

// PUT replaces all rules. Reject a stale edit only when its own target changed.
export function mergeQuotaEdit(
  base: QuotaConfig,
  latest: QuotaStatusResponse,
  edit: QuotaEdit
): QuotaConfig | null {
  if ('apiKey' in edit) {
    const previous = ruleForKey(base, edit.apiKey);
    const current = ruleForKey(latest, edit.apiKey);
    if (
      previous?.exempt !== current?.exempt ||
      (previous && current && !sameLimits(previous, current))
    ) {
      return null;
    }
    return withQuotaKeyRule(latest, edit.apiKey, edit.rule);
  }
  if (latest.enabled !== base.enabled || !sameLimits(latest.default, base.default)) {
    return null;
  }
  return { ...edit, keys: latest.keys };
}
