import { useEffect, useState } from 'preact/hooks';
import { Button, EmptyState, Meter, Skeleton } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconBolt } from '@/ui/components/Icon';
import { configStore } from '@/lib/storage/store';
import { emptyLedger, formatCost, type SpendLedger } from '@/lib/ai/cost';
import { SectionHeader } from './SectionHeader';
import { testId } from '@/ui/lib/testIds';

export function SpendSection() {
  const toast = useToast();
  const [ledger, setLedger] = useState<SpendLedger | null>(null);

  const load = () => void configStore.getSpend().then(setLedger);
  useEffect(load, []);

  if (!ledger) return <Skeleton lines={4} block />;
  const rows = Object.entries(ledger.byModel).sort((a, b) => b[1].usd - a[1].usd);
  // Bars are relative to the most expensive model (rows are cost-sorted); guard the all-free case.
  const maxUsd = rows[0]?.[1].usd || 1;

  const reset = async () => {
    await configStore.setSpend(emptyLedger());
    load();
    toast.info('Spend counter reset.');
  };

  return (
    <div data-testid="settings-spend-section">
      <SectionHeader
        icon={<IconBolt />}
        title="Usage & spend"
        subtitle="Estimated from provider-reported token usage. Indicative, not billing."
      />

      <div class="row" style={{ gap: 16, marginBottom: 24 }} data-testid="settings-spend-stats">
        <Stat label="Total spend" value={formatCost(ledger.totalUsd)} big />
        <Stat label="Total tokens" value={ledger.totalTokens.toLocaleString()} />
        <Stat label="Models used" value={String(rows.length)} />
      </div>

      {rows.length === 0 ? (
        <EmptyState icon={<IconBolt size={28} />} title="No usage yet" hint="Run a tailoring or cover letter to see spend here." />
      ) : (
        <div class="card" style={{ padding: 0, overflow: 'hidden' }} data-testid="settings-spend-table-card">
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 'var(--fs-sm)' }} data-testid="settings-spend-table">
            <thead data-testid="settings-spend-table-head">
              <tr style={{ textAlign: 'left', color: 'var(--text-muted)' }}>
                <th style={th}>Model</th>
                <th style={th}>Calls</th>
                <th style={th}>Tokens</th>
                <th style={th}>Cost</th>
              </tr>
            </thead>
            <tbody data-testid="settings-spend-table-body">
              {rows.map(([model, s]) => (
                <tr key={model} style={{ borderTop: '1px solid var(--border)' }} data-testid={testId('settings-spend-row', model)}>
                  <td style={td}>
                    <span class="mono" data-testid={testId('settings-spend-row-model', model)}>
                      {model}
                    </span>
                  </td>
                  <td class="tabular" style={td} data-testid={testId('settings-spend-row-calls', model)}>
                    {s.calls}
                  </td>
                  <td class="tabular" style={td} data-testid={testId('settings-spend-row-tokens', model)}>
                    {s.tokens.toLocaleString()}
                  </td>
                  <td class="tabular" style={td} data-testid={testId('settings-spend-row-cost', model)}>
                    {formatCost(s.usd)}
                    <div style={{ width: 72, marginTop: 6 }}>
                      <Meter value={s.usd} max={maxUsd} testId={testId('settings-spend-row-meter', model)} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div class="row" style={{ justifyContent: 'flex-end', marginTop: 16 }} data-testid="settings-spend-actions">
        <Button variant="ghost" onClick={reset} data-testid="settings-spend-reset">
          Reset counter
        </Button>
      </div>
    </div>
  );
}

function Stat({ label, value, big }: { label: string; value: string; big?: boolean }) {
  const id = testId('settings-spend-stat', label);
  return (
    <div class="card grow" data-testid={id}>
      <div class="hint" data-testid={`${id}-label`}>
        {label}
      </div>
      <div style={{ fontSize: big ? 'var(--fs-2xl)' : 'var(--fs-xl)', fontWeight: 700, marginTop: 2 }} data-testid={`${id}-value`}>
        {value}
      </div>
    </div>
  );
}

const th = { padding: '10px 14px', fontWeight: 600, fontSize: 'var(--fs-xs)' };
const td = { padding: '10px 14px' };
