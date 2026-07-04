import { useEffect, useState } from 'preact/hooks';
import { Button, Badge, Skeleton } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconWand, IconRefresh } from '@/ui/components/Icon';
import { configStore } from '@/lib/storage/store';
import { AI_TASKS, TASK_META, type AiTask } from '@/lib/ai/tasks';
import { defaultTemplate, templateVars, type PromptTemplate } from '@/lib/ai/prompts';
import { SectionHeader } from './SectionHeader';
import { testId } from '@/ui/lib/testIds';

export function PromptsSection() {
  const toast = useToast();
  const [templates, setTemplates] = useState<Record<AiTask, PromptTemplate> | null>(null);
  const [active, setActive] = useState<AiTask>('resumeTailoring');

  useEffect(() => {
    void configStore.getTemplates().then(setTemplates);
  }, []);

  if (!templates) return <Skeleton lines={6} block />;
  const tpl = templates[active];

  const update = (instructionBody: string) => {
    const def = defaultTemplate(active);
    const next = { ...tpl, instructionBody, isModified: instructionBody.trim() !== def.instructionBody.trim() };
    const all = { ...templates, [active]: next };
    setTemplates(all);
    void configStore.setTemplates(all);
  };

  const reset = () => {
    const def = defaultTemplate(active);
    const all = { ...templates, [active]: { ...def } };
    setTemplates(all);
    void configStore.setTemplates(all).then(() => toast.success('Reset to default.'));
  };

  return (
    <div data-testid="settings-prompts-section">
      <SectionHeader
        icon={<IconWand />}
        title="Prompt templates"
        subtitle="Edit the instruction body to steer tone, emphasis, and style. The output contract is system-owned so structured tasks never break."
      />

      <div class="row wrap" style={{ gap: 6, marginBottom: 20 }} data-testid="settings-prompts-task-list">
        {AI_TASKS.map((t) => (
          <button
            key={t}
            class="btn btn-sm"
            onClick={() => setActive(t)}
            data-testid={testId('settings-prompts-task', t)}
            style={{ borderColor: active === t ? 'var(--accent)' : undefined, background: active === t ? 'var(--accent-soft)' : undefined }}
          >
            {TASK_META[t].label}
            {templates[t].isModified && (
              <span class="badge-dot" style={{ color: 'var(--accent)' }} data-testid={testId('settings-prompts-task-modified', t)} />
            )}
          </button>
        ))}
      </div>

      <div class="spread" style={{ marginBottom: 8 }} data-testid="settings-prompts-editor-header">
        <span class="label" data-testid="settings-prompts-editor-label">
          Your instructions (editable)
        </span>
        <div class="row" style={{ gap: 8 }} data-testid="settings-prompts-editor-actions">
          {tpl.isModified && (
            <Badge tone="accent" data-testid="settings-prompts-modified-badge">
              modified
            </Badge>
          )}
          <Button size="sm" variant="ghost" onClick={reset} data-testid="settings-prompts-reset">
            <IconRefresh size={14} /> Reset to default
          </Button>
        </div>
      </div>
      <textarea
        class="textarea"
        style={{ minHeight: 160 }}
        value={tpl.instructionBody}
        onInput={(e) => update(e.currentTarget.value)}
        data-testid="settings-prompts-instructions"
      />

      <div style={{ marginTop: 8 }} class="hint" data-testid="settings-prompts-variables">
        Variables available:{' '}
        {templateVars(tpl.userTemplate)
          .map((v) => `{{${v}}}`)
          .join(', ') || '—'}
      </div>

      <div style={{ marginTop: 24 }} data-testid="settings-prompts-system-scaffold">
        <span class="label" data-testid="settings-prompts-system-scaffold-label">
          System scaffold (read-only — defines the output contract)
        </span>
        <pre
          class="card"
          style={{
            whiteSpace: 'pre-wrap',
            fontSize: 'var(--fs-xs)',
            color: 'var(--text-muted)',
            marginTop: 8,
            maxHeight: 200,
            overflow: 'auto',
          }}
          data-testid="settings-prompts-system-scaffold-content"
        >
          {tpl.systemScaffold}
        </pre>
      </div>
    </div>
  );
}
