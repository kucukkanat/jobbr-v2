import { useEffect, useState } from 'preact/hooks';
import { useToast } from '@/ui/components/toast';
import { Button, Skeleton } from '@/ui/components/primitives';
import { IconBolt } from '@/ui/components/Icon';
import { configStore } from '@/lib/storage/store';
import { AI_TASKS, TASK_META } from '@/lib/ai/tasks';
import { presetFor, type ProviderConfig } from '@/lib/ai/providers';
import { priceFor, formatCost } from '@/lib/ai/cost';
import { SectionHeader } from './SectionHeader';
import { testId } from '@/ui/lib/testIds';

export function RoutingSection() {
  const toast = useToast();
  const [config, setConfig] = useState<ProviderConfig | null>(null);
  const [bulkModel, setBulkModel] = useState('');

  useEffect(() => {
    void configStore.getProvider().then(setConfig);
  }, []);

  if (!config) return <Skeleton lines={6} block />;
  const models = presetFor(config.provider)?.popularModels ?? [];

  const persist = (next: ProviderConfig, message: string) => {
    setConfig(next);
    void configStore.setProvider(next).then(() => toast.success(message));
  };

  const setOverride = (task: string, model: string) => {
    const overrides = { ...config.modelOverrides };
    if (model.trim()) overrides[task] = model.trim();
    else delete overrides[task];
    persist({ ...config, modelOverrides: overrides }, 'Routing updated.');
  };

  const applyToAll = () => {
    const model = bulkModel.trim();
    if (!model) return toast.error('Enter a model to apply to every task.');
    const overrides = Object.fromEntries(AI_TASKS.map((task) => [task, model]));
    persist({ ...config, modelOverrides: overrides }, `Every task set to ${model}.`);
  };

  const resetAll = () => {
    setBulkModel('');
    persist({ ...config, modelOverrides: {} }, 'All tasks reset to their defaults.');
  };

  return (
    <div data-testid="settings-routing-section">
      <SectionHeader
        icon={<IconBolt />}
        title="Model routing"
        subtitle="Pick a model per task. Cheap models for grunt work; stronger models for writing — your call."
      />
      <datalist id="model-suggestions" data-testid="settings-routing-model-suggestions">
        {models.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>

      <div class="card" style={{ marginBottom: 12, background: 'var(--surface-2)' }} data-testid="settings-routing-bulk-card">
        <div class="spread wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
          <div style={{ minWidth: 160, flex: '1 1 200px' }} data-testid="settings-routing-bulk-copy">
            <strong data-testid="settings-routing-bulk-title">Set all tasks at once</strong>
            <div class="hint" data-testid="settings-routing-bulk-hint">
              Apply one model to every task below, then fine-tune individual rows as needed.
            </div>
          </div>
          <div class="row" style={{ gap: 8, flex: '1 1 240px', minWidth: 200 }} data-testid="settings-routing-bulk-controls">
            <input
              class="input mono"
              list="model-suggestions"
              value={bulkModel}
              placeholder="e.g. openai/gpt-4o-mini"
              onInput={(e) => setBulkModel(e.currentTarget.value)}
              onKeyDown={(e) => e.key === 'Enter' && applyToAll()}
              data-testid="settings-routing-bulk-model"
            />
            <Button variant="primary" onClick={applyToAll} data-testid="settings-routing-apply-all">
              Apply to all
            </Button>
            <Button variant="ghost" onClick={resetAll} data-testid="settings-routing-reset-all">
              Reset
            </Button>
          </div>
        </div>
      </div>

      <div class="col" style={{ gap: 10 }} data-testid="settings-routing-task-list">
        {AI_TASKS.map((task) => {
          const meta = TASK_META[task];
          const effective = config.modelOverrides[task] ?? meta.defaultModel;
          const p = priceFor(effective);
          const id = testId('settings-routing-task', task);
          return (
            <div key={task} class="card" data-testid={id}>
              <div class="spread wrap" style={{ gap: 12, alignItems: 'flex-end' }}>
                <div style={{ minWidth: 160, flex: '1 1 200px' }} data-testid={`${id}-copy`}>
                  <strong data-testid={`${id}-title`}>{meta.label}</strong>
                  <div class="hint" data-testid={`${id}-description`}>
                    {meta.description}
                  </div>
                </div>
                <div style={{ flex: '1 1 240px', minWidth: 200 }} data-testid={`${id}-controls`}>
                  <input
                    class="input mono"
                    list="model-suggestions"
                    value={config.modelOverrides[task] ?? ''}
                    placeholder={meta.defaultModel}
                    onChange={(e) => setOverride(task, e.currentTarget.value)}
                    data-testid={`${id}-model`}
                  />
                  <div class="hint" style={{ marginTop: 4, textAlign: 'right' }} data-testid={`${id}-cost`}>
                    ~{formatCost(p.inputPerM / 1000)}/1k in · {formatCost(p.outputPerM / 1000)}/1k out
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
