import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { IconGear } from '@/ui/components/Icon';
import { Skeleton } from '@/ui/components/primitives';
import { configStore, type ThemePreference, type UiSettings } from '@/lib/storage/store';
import { SectionHeader } from './SectionHeader';
import { slugId } from '@/ui/lib/testIds';

const THEME_OPTIONS: ReadonlyArray<{ id: ThemePreference; label: string }> = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
  { id: 'system', label: 'System' },
];

export function AppearanceSection() {
  const [ui, setUi] = useState<UiSettings | null>(null);

  useEffect(() => {
    void configStore.getUi().then(setUi);
  }, []);

  if (!ui) return <Skeleton lines={4} block />;
  const update = (patch: Partial<UiSettings>) => {
    const next = { ...ui, ...patch };
    setUi(next);
    void configStore.setUi(next);
  };

  return (
    <div data-testid="appearance-section">
      <SectionHeader icon={<IconGear />} title="Appearance & behaviour" />

      <Row title="Theme" subtitle="Choose your preferred look, or follow the OS setting.">
        <div class="tabs" style={{ width: 220 }} role="tablist" data-testid="appearance-theme-tablist">
          {THEME_OPTIONS.map((t) => (
            <button
              key={t.id}
              class="tab"
              aria-selected={ui.theme === t.id}
              onClick={() => update({ theme: t.id })}
              data-testid={`appearance-theme-${t.id}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </Row>

      <Row
        title="Add job — parsing"
        subtitle="Default for the “Add job” button. Fast reads the page on-device; AI cleans up the fields (costs a call). You can override per use."
      >
        <div class="tabs" style={{ width: 160 }} role="tablist" data-testid="appearance-job-parse-mode-tablist">
          <button
            class="tab"
            aria-selected={ui.jobParseMode === 'programmatic'}
            onClick={() => update({ jobParseMode: 'programmatic' })}
            data-testid="appearance-job-parse-mode-fast"
          >
            Fast
          </button>
          <button
            class="tab"
            aria-selected={ui.jobParseMode === 'ai'}
            onClick={() => update({ jobParseMode: 'ai' })}
            data-testid="appearance-job-parse-mode-ai"
          >
            AI
          </button>
        </div>
      </Row>

      <Row title="Cost warnings" subtitle="Show a cost estimate before each AI action.">
        <Toggle on={ui.costWarnings} onChange={(v) => update({ costWarnings: v })} testId="appearance-cost-warnings-toggle" />
      </Row>

      {/* No consumer reads voiceEnabled yet — keep the stored preference but be honest about it. */}
      <Row
        id="voice-mock-opt-in"
        title="Voice mock (coming soon)"
        subtitle="Reserved for Web Speech API mock interviews. Not wired up yet — this toggle has no effect today."
      >
        <Toggle on={ui.voiceEnabled} onChange={(v) => update({ voiceEnabled: v })} testId="appearance-voice-enabled-toggle" />
      </Row>
    </div>
  );
}

function Row({
  title,
  subtitle,
  children,
  id: idOverride,
}: {
  title: string;
  subtitle?: string;
  children: ComponentChildren;
  /** Pins the testid when the visible title changes (existing tests key off the old slug). */
  id?: string;
}) {
  const id = idOverride ?? slugId(title);
  return (
    <div class="spread card" style={{ marginBottom: 12 }} data-testid={`appearance-row-${id}`}>
      <div>
        <strong data-testid={`appearance-row-${id}-title`}>{title}</strong>
        {subtitle && (
          <div class="hint" style={{ maxWidth: 480 }} data-testid={`appearance-row-${id}-subtitle`}>
            {subtitle}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

function Toggle({ on, onChange, testId }: { on: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      data-testid={testId}
      style={{
        width: 44,
        height: 26,
        borderRadius: 999,
        border: '1px solid var(--border-strong)',
        background: on ? 'var(--accent)' : 'var(--surface-2)',
        position: 'relative',
        cursor: 'pointer',
        transition: 'background 160ms',
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 2,
          left: on ? 20 : 2,
          width: 20,
          height: 20,
          borderRadius: 999,
          background: 'white',
          transition: 'left 160ms',
          boxShadow: 'var(--shadow-sm)',
        }}
      />
    </button>
  );
}
