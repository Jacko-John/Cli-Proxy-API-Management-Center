import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { Modal } from '@/components/ui/Modal';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import i18n from '@/i18n';
import { apiKeysApi } from '@/services/api/apiKeys';
import { apiClient } from '@/services/api/client';
import { usageSafetyApi } from '@/services/api';
import { useNotificationStore } from '@/stores';
import type { QuotaConfig, QuotaKeyStatus, QuotaStatusResponse } from '@/types/usageSafety';
import { getErrorMessage } from '@/utils/helpers';
import {
  EMPTY_QUOTA_LIMITS,
  formatQuotaInput,
  formatUsd,
  mergeQuotaStatuses,
  parseQuotaAmount,
  hasQuotaRule,
  mergeQuotaEdit,
  quotaEditorLimits,
  type QuotaEdit,
} from './logic';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './Table';
import styles from './SafetyCenterPage.module.scss';

interface QuotaPanelProps {
  connected: boolean;
  refreshToken: number;
}

interface QuotaEditorDraft {
  apiKey: string;
  isNew: boolean;
  hasCustomRule: boolean;
  exempt: boolean;
  cost24h: string;
  cost7d: string;
  cost30d: string;
}

const EMPTY_QUOTA_RESPONSE: QuotaStatusResponse = {
  revision: '',
  enabled: false,
  default: { ...EMPTY_QUOTA_LIMITS },
  keys: {},
  statuses: [],
};

const isNotFoundError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { status?: number }).status === 404;

export function QuotaPanel({ connected, refreshToken }: QuotaPanelProps) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const keySuggestionsId = useId();
  const editorFormId = useId();

  const [quota, setQuota] = useState<QuotaStatusResponse>(EMPTY_QUOTA_RESPONSE);
  const [configuredKeys, setConfiguredKeys] = useState<string[] | null>([]);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [unsupported, setUnsupported] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [savingAction, setSavingAction] = useState('');

  const [enabledDraft, setEnabledDraft] = useState(false);
  const [default24h, setDefault24h] = useState('');
  const [default7d, setDefault7d] = useState('');
  const [default30d, setDefault30d] = useState('');
  const [defaultError, setDefaultError] = useState('');

  const [editorOpen, setEditorOpen] = useState(false);
  const [editor, setEditor] = useState<QuotaEditorDraft | null>(null);
  const [editorError, setEditorError] = useState('');
  const loadGenerationRef = useRef(0);
  const savingRef = useRef(false);
  const defaultBase = useRef<QuotaConfig>(EMPTY_QUOTA_RESPONSE);

  const busy = Boolean(savingAction);

  const syncDefaultDraft = useCallback((data: QuotaStatusResponse) => {
    defaultBase.current = data;
    setEnabledDraft(Boolean(data.enabled));
    setDefault24h(formatQuotaInput(data.default?.cost_24h ?? 0));
    setDefault7d(formatQuotaInput(data.default?.cost_7d ?? 0));
    setDefault30d(formatQuotaInput(data.default?.cost_30d ?? 0));
    setDefaultError('');
  }, []);

  const loadQuota = useCallback(async () => {
    // A header refresh must not invalidate a pending save or replace its result.
    if (connected && savingRef.current) return;
    const generation = ++loadGenerationRef.current;
    const connectionRevision = apiClient.getConnectionRevision();
    if (!connected) {
      setQuota(EMPTY_QUOTA_RESPONSE);
      setConfiguredKeys([]);
      syncDefaultDraft(EMPTY_QUOTA_RESPONSE);
      setLoaded(false);
      setEditorOpen(false);
      setEditor(null);
      setEditorError('');
      savingRef.current = false;
      setSavingAction('');
      setUnsupported(false);
      setLoadError('');
      setLoading(false);
      return;
    }

    setEditorOpen(false);
    setLoading(true);
    setLoadError('');
    setUnsupported(false);
    try {
      const [quotaResponse, availableKeys] = await Promise.all([
        usageSafetyApi.getQuota(),
        apiKeysApi.list().catch(() => null),
      ]);
      if (
        generation !== loadGenerationRef.current ||
        connectionRevision !== apiClient.getConnectionRevision()
      ) {
        return;
      }
      setQuota(quotaResponse);
      setConfiguredKeys(availableKeys);
      syncDefaultDraft(quotaResponse);
      setLoaded(true);
    } catch (error: unknown) {
      if (
        generation !== loadGenerationRef.current ||
        connectionRevision !== apiClient.getConnectionRevision()
      ) {
        return;
      }
      setLoaded(false);
      setEditorOpen(false);
      if (isNotFoundError(error)) {
        setUnsupported(true);
      } else {
        setLoadError(getErrorMessage(error, i18n.t('safety_center.quota_load_failed')));
      }
    } finally {
      if (
        generation === loadGenerationRef.current &&
        connectionRevision === apiClient.getConnectionRevision()
      ) {
        setLoading(false);
      }
    }
  }, [connected, syncDefaultDraft]);

  useEffect(() => {
    void loadQuota();
  }, [loadQuota, refreshToken]);

  const rows = useMemo(
    () => mergeQuotaStatuses(quota, configuredKeys ?? []),
    [configuredKeys, quota]
  );

  const defaultsDirty =
    enabledDraft !== Boolean(quota.enabled) ||
    default24h.trim() !== formatQuotaInput(quota.default?.cost_24h ?? 0) ||
    default7d.trim() !== formatQuotaInput(quota.default?.cost_7d ?? 0) ||
    default30d.trim() !== formatQuotaInput(quota.default?.cost_30d ?? 0);

  const canMutate = connected && loaded && !loading && !unsupported && !loadError;

  const persistQuota = async (action: string, edit: QuotaEdit): Promise<boolean> => {
    if (!canMutate || savingRef.current) return false;
    const revision = apiClient.getConnectionRevision();
    const isCurrent = () => revision === apiClient.getConnectionRevision();
    const isDefaultEdit = !('apiKey' in edit);
    const base = isDefaultEdit ? defaultBase.current : quota;
    savingRef.current = true;
    setSavingAction(action);
    try {
      const updated = await usageSafetyApi.updateQuota((latest) =>
        mergeQuotaEdit(base, latest, edit)
      );
      if (!isCurrent()) return false;
      setQuota(updated);
      if (isDefaultEdit || !defaultsDirty) syncDefaultDraft(updated);
      showNotification(t('safety_center.quota_save_success'), 'success');
      return true;
    } catch (error: unknown) {
      if (!isCurrent()) return false;
      const fallback = t('safety_center.quota_save_failed');
      const message = getErrorMessage(error, fallback);
      if (editorOpen) setEditorError(message);
      showNotification(`${fallback}: ${message}`, 'error');
      return false;
    } finally {
      if (isCurrent()) {
        savingRef.current = false;
        setSavingAction('');
      }
    }
  };

  const handleSaveDefaults = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canMutate || busy) return;
    const cost24h = parseQuotaAmount(default24h);
    const cost7d = parseQuotaAmount(default7d);
    const cost30d = parseQuotaAmount(default30d);
    if (cost24h === null || cost7d === null || cost30d === null) {
      setDefaultError(t('safety_center.quota_invalid_amount'));
      return;
    }
    setDefaultError('');
    await persistQuota('defaults', {
      enabled: enabledDraft,
      default: { cost_24h: cost24h, cost_7d: cost7d, cost_30d: cost30d },
    });
  };

  const openEditor = (row?: QuotaKeyStatus) => {
    if (!canMutate || busy) return;
    const apiKey = row?.api_key ?? '';
    const limits = quotaEditorLimits(quota, apiKey);
    setEditorError('');
    setEditor({
      apiKey,
      isNew: !row,
      hasCustomRule: Boolean(row?.custom),
      exempt: Boolean(row?.exempt),
      cost24h: formatQuotaInput(limits.cost_24h),
      cost7d: formatQuotaInput(limits.cost_7d),
      cost30d: formatQuotaInput(limits.cost_30d),
    });
    setEditorOpen(true);
  };

  const handleSaveKeyRule = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!editor || !editorOpen || !canMutate || busy) return;
    const apiKey = editor.apiKey.trim();
    if (!apiKey) {
      setEditorError(t('safety_center.quota_key_required'));
      return;
    }
    if (editor.isNew && hasQuotaRule(quota, apiKey)) {
      setEditorError(t('safety_center.quota_duplicate'));
      return;
    }
    let cost24h = 0;
    let cost7d = 0;
    let cost30d = 0;
    if (!editor.exempt) {
      const parsed24h = parseQuotaAmount(editor.cost24h);
      const parsed7d = parseQuotaAmount(editor.cost7d);
      const parsed30d = parseQuotaAmount(editor.cost30d);
      if (parsed24h === null || parsed7d === null || parsed30d === null) {
        setEditorError(t('safety_center.quota_invalid_amount'));
        return;
      }
      cost24h = parsed24h;
      cost7d = parsed7d;
      cost30d = parsed30d;
    }
    setEditorError('');
    const rule = {
      exempt: editor.exempt,
      cost_24h: cost24h,
      cost_7d: cost7d,
      cost_30d: cost30d,
    };
    if (await persistQuota('editor', { apiKey, rule })) {
      setEditorOpen(false);
    }
  };

  const handleResetKeyRule = async (apiKey: string, actionKey: string) => {
    if (!canMutate || busy) return;
    if (await persistQuota(actionKey, { apiKey, rule: null })) {
      if (editor?.apiKey === apiKey) {
        setEditorOpen(false);
      }
    }
  };

  const renderWindowCell = (spent: number, limit: number, exempt: boolean) => {
    const overLimit = quota.enabled && !exempt && limit > 0 && spent >= limit;
    return (
      <span className={overLimit ? styles.quotaExceededValue : styles.quotaCellValue}>
        {formatUsd(spent)} /{' '}
        {exempt || limit <= 0 ? t('safety_center.quota_unlimited') : formatUsd(limit)}
      </span>
    );
  };

  return (
    <section className={styles.panel}>
      <div className={styles.panelHeader}>
        <div>
          <h2>{t('safety_center.quota_title')}</h2>
          <p>{t('safety_center.quota_description')}</p>
        </div>
        {canMutate ? (
          <div className={styles.filterButtons}>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openEditor()}
              disabled={loading || busy}
            >
              {t('safety_center.quota_add_key')}
            </Button>
          </div>
        ) : null}
      </div>

      {!connected ? (
        <div className={styles.quotaUnsupported}>{t('safety_center.connection_required')}</div>
      ) : unsupported ? (
        <div className={styles.quotaUnsupported}>{t('safety_center.quota_unsupported')}</div>
      ) : loadError ? (
        <div className={styles.errorBox}>{loadError}</div>
      ) : loading ? (
        <div className={styles.loadingState}>
          <LoadingSpinner size={24} />
          <span>{t('common.loading')}</span>
        </div>
      ) : (
        <>
          {configuredKeys === null && (
            <div className={styles.quotaUnsupported} role="status">
              {t('safety_center.quota_keys_unavailable')}
            </div>
          )}
          <form className={styles.quotaDefaultsBar} onSubmit={handleSaveDefaults}>
            <div className={styles.quotaDefaultsToggle}>
              <ToggleSwitch
                checked={enabledDraft}
                onChange={setEnabledDraft}
                label={t('safety_center.quota_enabled')}
                disabled={busy}
              />
            </div>
            <div className={styles.quotaDefaultsInputs}>
              <Input
                label={t('safety_center.quota_limit_24h')}
                type="number"
                min="0"
                step="any"
                placeholder={t('safety_center.quota_unlimited_placeholder')}
                value={default24h}
                onChange={(event) => setDefault24h(event.target.value)}
                disabled={busy}
              />
              <Input
                label={t('safety_center.quota_limit_7d')}
                type="number"
                min="0"
                step="any"
                placeholder={t('safety_center.quota_unlimited_placeholder')}
                value={default7d}
                onChange={(event) => setDefault7d(event.target.value)}
                disabled={busy}
              />
              <Input
                label={t('safety_center.quota_limit_30d')}
                type="number"
                min="0"
                step="any"
                placeholder={t('safety_center.quota_unlimited_placeholder')}
                value={default30d}
                onChange={(event) => setDefault30d(event.target.value)}
                disabled={busy}
              />
            </div>
            <div className={styles.quotaDefaultsActions}>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={savingAction === 'defaults'}
                disabled={!defaultsDirty || busy}
              >
                {t('safety_center.quota_save_defaults')}
              </Button>
            </div>
          </form>

          {defaultError ? <div className={styles.errorBox}>{defaultError}</div> : null}

          {rows.length === 0 ? (
            <EmptyState
              title={t('safety_center.quota_empty_title')}
              description={t('safety_center.quota_empty_desc')}
            />
          ) : (
            <Table className={styles.quotaTable}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('safety_center.api_key')}</TableHead>
                  <TableHead alignRight>{t('safety_center.quota_col_24h')}</TableHead>
                  <TableHead alignRight>{t('safety_center.quota_col_7d')}</TableHead>
                  <TableHead alignRight>{t('safety_center.quota_col_30d')}</TableHead>
                  <TableHead>{t('safety_center.quota_rule')}</TableHead>
                  <TableHead alignRight>{t('safety_center.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.api_key}>
                    <TableCell>
                      <code className={styles.quotaKeyCode} title={row.api_key}>
                        {row.api_key}
                      </code>
                    </TableCell>
                    <TableCell alignRight>
                      {renderWindowCell(row.cost_24h, row.effective?.cost_24h ?? 0, row.exempt)}
                    </TableCell>
                    <TableCell alignRight>
                      {renderWindowCell(row.cost_7d, row.effective?.cost_7d ?? 0, row.exempt)}
                    </TableCell>
                    <TableCell alignRight>
                      {renderWindowCell(row.cost_30d, row.effective?.cost_30d ?? 0, row.exempt)}
                    </TableCell>
                    <TableCell>
                      <span
                        className={`${styles.historyStatus} ${
                          row.exceeded
                            ? styles.statusDanger
                            : row.exempt
                              ? styles.statusMuted
                              : row.custom
                                ? styles.statusSuccess
                                : styles.statusNeutral
                        }`}
                      >
                        {row.exceeded
                          ? t('safety_center.quota_exceeded', {
                              window: row.exceeded_window || '24h',
                            })
                          : row.exempt
                            ? t('safety_center.quota_exempt')
                            : row.custom
                              ? t('safety_center.quota_custom')
                              : t('safety_center.quota_default')}
                      </span>
                    </TableCell>
                    <TableCell alignRight>
                      <div className={styles.actionButtons}>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openEditor(row)}
                          disabled={busy}
                        >
                          {t('safety_center.quota_edit')}
                        </Button>
                        {row.custom ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              void handleResetKeyRule(row.api_key, `reset:${row.api_key}`)
                            }
                            loading={savingAction === `reset:${row.api_key}`}
                            disabled={busy}
                          >
                            {t('safety_center.quota_reset_default')}
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </>
      )}

      <Modal
        open={editorOpen}
        onClose={() => {
          if (!busy) setEditorOpen(false);
        }}
        closeDisabled={busy}
        title={
          editor?.isNew
            ? t('safety_center.quota_add_key_title')
            : t('safety_center.quota_edit_key_title')
        }
        footer={
          <div className={styles.actionButtons}>
            {editor && !editor.isNew && editor.hasCustomRule ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleResetKeyRule(editor.apiKey, 'editor-reset')}
                loading={savingAction === 'editor-reset'}
                disabled={busy}
              >
                {t('safety_center.quota_reset_default')}
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setEditorOpen(false)}
              disabled={busy}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              form={editorFormId}
              variant="primary"
              size="sm"
              loading={savingAction === 'editor'}
              disabled={busy}
            >
              {t('common.save')}
            </Button>
          </div>
        }
      >
        {editor ? (
          <form id={editorFormId} className={styles.quotaModalForm} onSubmit={handleSaveKeyRule}>
            {editor.isNew ? (
              <>
                <Input
                  label={t('safety_center.api_key')}
                  list={keySuggestionsId}
                  placeholder={t('safety_center.quota_key_placeholder')}
                  value={editor.apiKey}
                  onChange={(event) => {
                    setEditorError('');
                    setEditor({ ...editor, apiKey: event.target.value });
                  }}
                  disabled={busy}
                />
                <datalist id={keySuggestionsId}>
                  {configuredKeys
                    ?.filter((key) => !hasQuotaRule(quota, key))
                    .map((key) => (
                      <option key={key} value={key} />
                    ))}
                </datalist>
              </>
            ) : (
              <div className={styles.quotaModalKey}>
                <span>{t('safety_center.api_key')}</span>
                <code title={editor.apiKey}>{editor.apiKey}</code>
              </div>
            )}

            <ToggleSwitch
              checked={editor.exempt}
              onChange={(value) =>
                setEditor((current) => (current ? { ...current, exempt: value } : current))
              }
              label={t('safety_center.quota_exempt_toggle')}
              disabled={busy}
            />

            {!editor.exempt ? (
              <div className={styles.quotaModalLimits}>
                <Input
                  label={t('safety_center.quota_limit_24h')}
                  type="number"
                  min="0"
                  step="any"
                  placeholder={t('safety_center.quota_unlimited_placeholder')}
                  value={editor.cost24h}
                  onChange={(event) =>
                    setEditor((current) =>
                      current ? { ...current, cost24h: event.target.value } : current
                    )
                  }
                  disabled={busy}
                />
                <Input
                  label={t('safety_center.quota_limit_7d')}
                  type="number"
                  min="0"
                  step="any"
                  placeholder={t('safety_center.quota_unlimited_placeholder')}
                  value={editor.cost7d}
                  onChange={(event) =>
                    setEditor((current) =>
                      current ? { ...current, cost7d: event.target.value } : current
                    )
                  }
                  disabled={busy}
                />
                <Input
                  label={t('safety_center.quota_limit_30d')}
                  type="number"
                  min="0"
                  step="any"
                  placeholder={t('safety_center.quota_unlimited_placeholder')}
                  value={editor.cost30d}
                  onChange={(event) =>
                    setEditor((current) =>
                      current ? { ...current, cost30d: event.target.value } : current
                    )
                  }
                  disabled={busy}
                />
              </div>
            ) : null}

            {editorError ? <div className={styles.errorBox}>{editorError}</div> : null}
          </form>
        ) : null}
      </Modal>
    </section>
  );
}
