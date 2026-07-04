import { useEffect, useState } from 'preact/hooks';
import { Button, Field, Badge, Callout, Skeleton } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconCheck, IconShield, IconEye } from '@/ui/components/Icon';
import { keyVault, maskKey } from '@/lib/storage/vault';
import { configStore } from '@/lib/storage/store';
import { callWorker } from '@/lib/messaging/client';
import { PROVIDER_PRESETS, presetFor, type ProviderConfig, type ProviderId } from '@/lib/ai/providers';
import { SIDEPANEL_ROUTE_KEY } from '@/ui/lib/tabs';
import { SectionHeader } from './SectionHeader';
import { testId } from '@/ui/lib/testIds';

export function ProviderSection() {
  const toast = useToast();
  const [config, setConfig] = useState<ProviderConfig | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [reveal, setReveal] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validated, setValidated] = useState(false);
  const [justValidated, setJustValidated] = useState(false);
  const [panelFallback, setPanelFallback] = useState(false);

  useEffect(() => {
    void configStore.getProvider().then(setConfig);
    void keyVault.get().then(setSavedKey);
    void configStore.getOnboarding().then((o) => setValidated(o.keyValidated));
  }, []);

  if (!config) return <Skeleton lines={5} block />;

  const selectProvider = (provider: ProviderId) => {
    const preset = presetFor(provider);
    const next: ProviderConfig = { ...config, provider, baseUrl: preset?.baseUrl ?? config.baseUrl };
    setConfig(next);
    void configStore.setProvider(next);
    // Proactively request host permission for known endpoints.
    if (preset) void chrome.permissions?.request?.({ origins: [preset.hostPattern] }).catch(() => {});
  };

  const setBaseUrl = (baseUrl: string) => {
    const next = { ...config, baseUrl };
    setConfig(next);
    void configStore.setProvider(next);
  };

  const saveAndValidate = async () => {
    const key = keyInput.trim() || savedKey;
    if (!key) {
      toast.error('Paste your API key first.');
      return;
    }
    setValidating(true);
    try {
      if (keyInput.trim()) await keyVault.set(keyInput.trim());
      // For custom endpoints, request the host permission so the worker can fetch.
      if (config.provider === 'custom') {
        try {
          const origin = new URL(config.baseUrl).origin + '/*';
          await chrome.permissions?.request?.({ origins: [origin] });
        } catch {
          /* ignore */
        }
      }
      await callWorker({ type: 'validateKey', key, provider: config.provider, baseUrl: config.baseUrl });
      setSavedKey(key);
      setKeyInput('');
      setValidated(true);
      const o = await configStore.getOnboarding();
      await configStore.setOnboarding({ ...o, keyValidated: true, completed: true });
      setJustValidated(true);
      toast.success('Key validated and saved securely on this machine.');
    } catch (e) {
      setValidated(false);
      toast.error(e instanceof Error ? e.message : 'Validation failed');
    } finally {
      setValidating(false);
    }
  };

  const clearKey = async () => {
    await keyVault.clear();
    setSavedKey(null);
    setValidated(false);
    setJustValidated(false);
    toast.info('Key removed from this machine.');
  };

  // Not tabs.ts openSidePanel: that helper swallows open() failures, but here we
  // must know when the options page can't open the panel so we can show fallback text.
  const openResumesPanel = async () => {
    // Queue the route first — the panel reads it on open, or via its storage listener if already open.
    await chrome.storage.local.set({ [SIDEPANEL_ROUTE_KEY]: { route: 'resumes', ts: Date.now() } });
    try {
      const win = await chrome.windows.getCurrent();
      if (win.id == null || !chrome.sidePanel?.open) throw new Error('side panel unavailable');
      await chrome.sidePanel.open({ windowId: win.id });
    } catch {
      setPanelFallback(true);
    }
  };

  const preset = presetFor(config.provider);

  return (
    <div data-testid="settings-provider-section">
      <SectionHeader
        icon={<IconShield />}
        title="Provider & key"
        subtitle="Bring your own key. It is stored locally and only sent to the provider you choose."
      />

      <Field label="Provider">
        <div class="row wrap" style={{ gap: 8 }} data-testid="settings-provider-options">
          {(['openrouter', 'deepseek', 'custom'] as ProviderId[]).map((p) => (
            <button
              key={p}
              class="btn"
              onClick={() => selectProvider(p)}
              data-testid={testId('settings-provider-option', p)}
              style={{
                borderColor: config.provider === p ? 'var(--accent)' : undefined,
                background: config.provider === p ? 'var(--accent-soft)' : undefined,
                textTransform: 'capitalize',
              }}
            >
              {p === 'custom' ? 'Custom (OpenAI-compatible)' : PROVIDER_PRESETS[p as 'openrouter' | 'deepseek'].label}
            </button>
          ))}
        </div>
      </Field>

      <Field label="Base URL" hint={preset ? `Preset for ${preset.label}.` : 'Any OpenAI-compatible /chat/completions endpoint.'}>
        <input
          class="input mono"
          value={config.baseUrl}
          onInput={(e) => setBaseUrl(e.currentTarget.value)}
          disabled={!!preset}
          data-testid="settings-provider-base-url"
        />
      </Field>

      <Field label="API key" hint={preset ? `Get one at ${preset.docsUrl}` : 'Your provider key.'}>
        {savedKey && !keyInput ? (
          <div class="row" style={{ gap: 8 }} data-testid="settings-provider-saved-key">
            <div class="input mono row" style={{ justifyContent: 'space-between' }} data-testid="settings-provider-saved-key-value">
              <span data-testid="settings-provider-saved-key-text">{reveal ? savedKey : maskKey(savedKey)}</span>
              <button
                class="btn btn-ghost btn-icon btn-sm"
                onClick={() => setReveal((r) => !r)}
                aria-label="Reveal"
                data-testid="settings-provider-saved-key-reveal"
              >
                <IconEye size={15} />
              </button>
            </div>
            <Button variant="ghost" onClick={() => setKeyInput(' ')} data-testid="settings-provider-replace-key">
              Replace
            </Button>
            <Button variant="danger" onClick={clearKey} data-testid="settings-provider-remove-key">
              Remove
            </Button>
          </div>
        ) : (
          <div class="row" style={{ gap: 8 }} data-testid="settings-provider-key-entry">
            <input
              class="input mono"
              type={reveal ? 'text' : 'password'}
              placeholder="sk-…"
              value={keyInput.trim()}
              onInput={(e) => setKeyInput(e.currentTarget.value)}
              autoComplete="off"
              data-testid="settings-provider-api-key"
            />
            <button
              class="btn btn-ghost btn-icon"
              onClick={() => setReveal((r) => !r)}
              aria-label="Reveal"
              data-testid="settings-provider-api-key-reveal"
            >
              <IconEye size={16} />
            </button>
          </div>
        )}
      </Field>

      <div class="row" style={{ gap: 10, marginTop: 8 }} data-testid="settings-provider-actions">
        <Button variant="primary" loading={validating} onClick={saveAndValidate} data-testid="settings-provider-validate">
          <IconCheck size={15} /> Validate & save
        </Button>
        {validated && (
          <Badge tone="success" data-testid="settings-provider-validated-badge">
            <IconCheck size={12} /> Validated
          </Badge>
        )}
      </div>

      {justValidated && (
        <div style={{ marginTop: 16 }} data-testid="settings-provider-next-step">
          <Callout
            tone="success"
            icon={<IconCheck size={15} />}
            title="Key validated ✓ — Next: add your résumé"
            action={
              panelFallback ? (
                <span class="hint" data-testid="settings-provider-open-resumes-fallback">
                  Couldn't open the side panel from here — open it from the toolbar and pick Résumés.
                </span>
              ) : (
                <Button variant="primary" size="sm" onClick={() => void openResumesPanel()} data-testid="settings-provider-open-resumes">
                  Add your résumé
                </Button>
              )
            }
          >
            Your résumé powers tailoring, compatibility scores, and cover letters.
          </Callout>
        </div>
      )}

      {preset?.popularModels && (
        <p class="hint" style={{ marginTop: 20 }} data-testid="settings-provider-popular-models">
          Popular models on {preset.label}: {preset.popularModels.slice(0, 4).join(', ')}…
        </p>
      )}
    </div>
  );
}
