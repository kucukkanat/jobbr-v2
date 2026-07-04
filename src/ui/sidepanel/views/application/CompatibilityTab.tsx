import { useEffect, useRef, useState } from 'preact/hooks';
import { Button, EmptyState, Badge, ScoreRing, Spinner, Meter } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconShield, IconCheck, IconDoc, IconWand, IconBook } from '@/ui/components/Icon';
import { useLiveQuery } from '@/ui/hooks/useLiveQuery';
import { callWorker } from '@/lib/messaging/client';
import { estimateCost, formatCost } from '@/lib/ai/cost';
import { modelForTask } from '@/lib/ai/service';
import { configStore } from '@/lib/storage/store';
import { compatibilityRepo, resumeRepo } from '@/lib/storage/repos';
import { documentIsEmpty, nowIso } from '@/lib/domain/factories';
import { scoreColor, verdict } from '@/ui/lib/score';
import type { AppData } from './useAppData';
import type { CompatibilityReport, ResumeMaster } from '@/lib/domain/types';

/** The résumé slice sent to the model — shared by the run and its cost estimate. */
function promptResume(m: ResumeMaster) {
  return { contact: m.contact, summary: m.summary, work: m.work, education: m.education, skills: m.skills };
}

export function CompatibilityTab({
  data,
  onNavigateResumes,
  onNavigateTab,
}: {
  data: AppData;
  onNavigateResumes: () => void;
  onNavigateTab: (tab: 'resume' | 'brief') => void;
}) {
  const toast = useToast();
  const { app, jd } = data;
  // Fit is scored against a selected résumé (not the profile). `undefined` while
  // the résumé list loads; an empty array means the user has no résumés yet.
  const masters = useLiveQuery(() => resumeRepo.listMasters(), [], undefined);
  const [selectedId, setSelectedId] = useState<number>(0);
  const [report, setReport] = useState<CompatibilityReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [estimate, setEstimate] = useState<number | null>(null);
  // Once the user picks a résumé, stop auto-selecting so a late-loading report
  // (or résumé-list refresh) can't override their choice.
  const userPicked = useRef(false);

  useEffect(() => {
    if (app?.id != null) void compatibilityRepo.forApplication(app.id).then((r) => setReport(r ?? null));
  }, [app?.id]);

  // Default the picker once résumés load: honour a still-valid manual pick, else
  // re-select the résumé the last report scored, else the first non-empty résumé
  // (falling back to the most recently edited). Preferring a non-empty résumé
  // avoids silently scoring a blank master to a misleading 0.
  // Order-independent w.r.t. the report load thanks to `userPicked`.
  useEffect(() => {
    if (!masters || masters.length === 0) return;
    setSelectedId((cur) => {
      if (userPicked.current && cur && masters.some((m) => m.id === cur)) return cur;
      if (report?.resumeId != null && masters.some((m) => m.id === report.resumeId)) return report.resumeId;
      return (masters.find((m) => !documentIsEmpty(m)) ?? masters[0])?.id ?? 0;
    });
  }, [masters, report?.resumeId]);

  const pickResume = (id: number) => {
    userPicked.current = true;
    setSelectedId(id);
  };

  const selected = masters?.find((m) => m.id === selectedId);
  const noResumes = masters != null && masters.length === 0;
  // A blank master (no name, roles, or skills) has nothing for the model to score;
  // scoring it returns a misleading 0. Flag it so we can warn and block the run.
  const selectedEmpty = selected != null && documentIsEmpty(selected);

  // Pre-action cost hint (same pattern as ResumeTab), gated on the user's preference.
  useEffect(() => {
    if (!jd?.text || !selected) {
      setEstimate(null);
      return;
    }
    void Promise.all([configStore.getProvider(), configStore.getUi()]).then(([provider, ui]) => {
      if (!ui.costWarnings) return;
      // ~700 output tokens ≈ a full report (dimension rationales, gaps, recommendations).
      setEstimate(estimateCost(modelForTask(provider, 'compatibility'), jd.text + JSON.stringify(promptResume(selected)), 700));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jd?.text, selectedId]);

  const run = async () => {
    if (!selected) {
      toast.info('Create a résumé first so we can score its fit.');
      onNavigateResumes();
      return;
    }
    if (documentIsEmpty(selected)) {
      toast.info('This résumé is empty — add your experience and skills first so we can score it.');
      onNavigateResumes();
      return;
    }
    if (!jd?.text) {
      toast.error('Add the job description first (Overview tab).');
      return;
    }
    if (app?.id == null) return;
    setBusy(true);
    try {
      const res = await callWorker({
        type: 'checkCompatibility',
        scope: { jobDescription: jd.text, profile: promptResume(selected) },
      });
      const cfg = await configStore.getProvider();
      const next: CompatibilityReport = {
        applicationId: app.id,
        overallScore: res.overallScore,
        dimensions: res.dimensions,
        matchedStrengths: res.matchedStrengths,
        gaps: res.gaps,
        recommendations: res.recommendations,
        assumptions: res.assumptions,
        resumeId: selected.id,
        resumeName: selected.name || 'Untitled résumé',
        model: modelForTask(cfg, 'compatibility'),
        createdAt: nowIso(),
      };
      const id = await compatibilityRepo.upsert(next);
      setReport({ ...next, id });
      toast.success('Compatibility analysed.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Analysis failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="application-compatibility-tab">
      <div class="spread wrap" style={{ marginBottom: 16, gap: 10 }} data-testid="application-compatibility-actions">
        <div class="row wrap" style={{ gap: 8 }} data-testid="application-compatibility-run-actions">
          {!noResumes && (
            <label class="row wrap" style={{ gap: 6 }} data-testid="application-compatibility-resume-picker">
              {/* Keep the label whole; let the <select> absorb any horizontal squeeze. */}
              <span
                class="row hint"
                style={{ gap: 6, flex: 'none', whiteSpace: 'nowrap' }}
                data-testid="application-compatibility-resume-picker-label"
              >
                <IconDoc size={14} class="muted" /> Score fit for
              </span>
              <select
                class="select"
                style={{ width: 'auto', flex: '1 1 auto' }}
                value={String(selectedId)}
                onChange={(e) => pickResume(Number(e.currentTarget.value) || 0)}
                data-testid="application-compatibility-resume-select"
              >
                {masters?.map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    {m.name || 'Untitled résumé'}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button
            variant="primary"
            loading={busy}
            disabled={noResumes || !selected}
            onClick={run}
            data-testid="application-compatibility-run"
          >
            <IconShield size={15} /> {report ? 'Re-check fit' : 'Check fit'}
          </Button>
          {estimate != null && (
            <span class="hint" data-testid="application-compatibility-estimate">
              ~{formatCost(estimate)}
            </span>
          )}
          {report && (
            <span class="hint" data-testid="application-compatibility-model">
              via {report.model}
            </span>
          )}
          {selectedEmpty && (
            <span class="hint row" style={{ gap: 5, color: 'var(--warning)' }} data-testid="application-compatibility-empty-selected">
              This résumé is empty — add your experience and skills to score it.
            </span>
          )}
        </div>
      </div>

      {noResumes && (
        <div
          class="card"
          style={{ marginBottom: 16, borderColor: 'var(--accent)', background: 'var(--accent-soft)' }}
          data-testid="application-compatibility-empty-resume"
        >
          <div class="row" style={{ gap: 8, marginBottom: 6 }} data-testid="application-compatibility-empty-resume-title">
            <IconDoc size={16} /> <strong>No résumés yet</strong>
          </div>
          <p
            class="muted"
            style={{ margin: '0 0 12px', fontSize: 'var(--fs-sm)' }}
            data-testid="application-compatibility-empty-resume-copy"
          >
            Fit is scored against one of your résumés. Create a résumé in the Résumés view, then pick it here to get a score.
          </p>
          <Button variant="primary" size="sm" onClick={onNavigateResumes} data-testid="application-compatibility-create-resume">
            <IconDoc size={14} /> Create a résumé
          </Button>
        </div>
      )}

      {!jd?.text && !noResumes && (
        <EmptyState icon={<IconDoc size={28} />} title="No job description yet" hint="Add the JD on the Overview tab to score your fit." />
      )}

      {busy && !report && <Spinner label="Scoring your fit across HR frameworks…" />}

      {report && (
        <div class="col" style={{ gap: 22 }} data-testid="application-compatibility-report">
          <ScoreHeader report={report} />
          <Dimensions report={report} />
          {report.matchedStrengths.length > 0 && (
            <ListBlock title="Matched strengths" items={report.matchedStrengths} tone="var(--success)" icon />
          )}
          {report.gaps.length > 0 && <Gaps gaps={report.gaps} />}
          {report.recommendations.length > 0 && <ListBlock title="Recommendations" items={report.recommendations} tone="var(--info)" />}
          <div class="row wrap" style={{ gap: 8 }} data-testid="application-compatibility-next-steps">
            <Button size="sm" onClick={() => onNavigateTab('resume')} data-testid="application-compatibility-goto-resume">
              <IconWand size={14} /> Tailor résumé for these gaps
            </Button>
            <Button size="sm" onClick={() => onNavigateTab('brief')} data-testid="application-compatibility-goto-brief">
              <IconBook size={14} /> Prep for these gaps
            </Button>
          </div>
          {report.assumptions.length > 0 && (
            <details data-testid="application-compatibility-assumptions">
              <summary class="hint" style={{ cursor: 'pointer' }} data-testid="application-compatibility-assumptions-summary">
                Assumptions the model made
              </summary>
              <ul style={{ margin: '8px 0 0', paddingLeft: 18 }} data-testid="application-compatibility-assumption-list">
                {report.assumptions.map((a, i) => (
                  <li key={i} class="hint" data-testid={`application-compatibility-assumption-${i}`}>
                    {a}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <p class="hint" data-testid="application-compatibility-disclaimer">
            Evidence-based estimate combining KSAO, person–job fit, competency assessment, and skills-taxonomy matching. A guide, not a
            guarantee.
          </p>
        </div>
      )}
    </div>
  );
}

// Mirrors scoreColor() thresholds so the legend explains the donut colour and the
// score reads as coverage of the JD's requirements, not a hiring verdict.
const SCORE_BANDS = [
  { range: '75+', name: 'strong', color: 'var(--success)' },
  { range: '50–74', name: 'partial', color: 'var(--warning)' },
  { range: '<50', name: 'stretch', color: 'var(--danger)' },
] as const;

function ScoreHeader({ report }: { report: CompatibilityReport }) {
  return (
    <div class="card col" style={{ gap: 14 }} data-testid="application-compatibility-score">
      <div class="row" style={{ gap: 20 }}>
        <ScoreRing score={report.overallScore} color={scoreColor(report.overallScore)} size={92} testId="application-compatibility-score" />
        <div data-testid="application-compatibility-score-copy">
          <div style={{ fontWeight: 700, fontSize: 'var(--fs-lg)' }} data-testid="application-compatibility-verdict">
            {verdict(report.overallScore)}
          </div>
          <p class="hint" style={{ margin: '4px 0 0', maxWidth: 360 }} data-testid="application-compatibility-score-description">
            Overall compatibility score (0–100), weighted across {report.dimensions.length} HR-fit dimensions.
          </p>
          {report.resumeName && (
            <p class="hint" style={{ margin: '4px 0 0' }} data-testid="application-compatibility-scored-resume">
              Scored against <strong>{report.resumeName}</strong>
            </p>
          )}
        </div>
      </div>
      <div class="row wrap" style={{ gap: 14 }} data-testid="application-compatibility-bands">
        {SCORE_BANDS.map((b, i) => (
          <span key={b.name} class="hint row" style={{ gap: 5 }} data-testid={`application-compatibility-band-${i}`}>
            <span class="badge-dot" style={{ color: b.color }} /> {b.range} {b.name}
          </span>
        ))}
      </div>
    </div>
  );
}

function Dimensions({ report }: { report: CompatibilityReport }) {
  return (
    <div data-testid="application-compatibility-dimensions">
      <h4 style={{ marginBottom: 12 }} data-testid="application-compatibility-dimensions-title">
        Breakdown
      </h4>
      <div class="col" style={{ gap: 12 }} data-testid="application-compatibility-dimension-list">
        {report.dimensions.map((d, i) => (
          <div key={i} data-testid={`application-compatibility-dimension-${i}`}>
            <div class="spread" style={{ marginBottom: 4 }} data-testid={`application-compatibility-dimension-${i}-header`}>
              <span style={{ fontSize: 'var(--fs-sm)', fontWeight: 550 }} data-testid={`application-compatibility-dimension-${i}-name`}>
                {d.name} <span class="hint">· {d.weight}%</span>
              </span>
              <span
                class="mono"
                style={{ fontSize: 'var(--fs-sm)', color: scoreColor(d.score) }}
                data-testid={`application-compatibility-dimension-${i}-score`}
              >
                {d.score}
              </span>
            </div>
            <Meter value={d.score} testId={`application-compatibility-dimension-${i}-meter`} />
            {d.rationale && (
              <p class="hint" style={{ margin: '6px 0 0' }} data-testid={`application-compatibility-dimension-${i}-rationale`}>
                {d.rationale}
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function ListBlock({ title, items, tone, icon }: { title: string; items: string[]; tone: string; icon?: boolean }) {
  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return (
    <div data-testid={`application-compatibility-list-${id}`}>
      <h4 style={{ marginBottom: 10 }} data-testid={`application-compatibility-list-${id}-title`}>
        {title}
      </h4>
      <div class="col" style={{ gap: 6 }} data-testid={`application-compatibility-list-${id}-items`}>
        {items.map((it, i) => (
          <div
            key={i}
            class="card row"
            style={{ gap: 10, alignItems: 'flex-start', padding: 12 }}
            data-testid={`application-compatibility-list-${id}-item-${i}`}
          >
            {icon ? (
              <IconCheck size={15} style={{ color: tone, marginTop: 2, flex: 'none' }} />
            ) : (
              <span class="badge-dot" style={{ color: tone, marginTop: 7 }} />
            )}
            <span style={{ fontSize: 'var(--fs-sm)' }} data-testid={`application-compatibility-list-${id}-item-${i}-text`}>
              {it}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Gaps({ gaps }: { gaps: CompatibilityReport['gaps'] }) {
  return (
    <div data-testid="application-compatibility-gaps">
      <h4 style={{ marginBottom: 10 }} data-testid="application-compatibility-gaps-title">
        Gaps
      </h4>
      <div class="col" style={{ gap: 6 }} data-testid="application-compatibility-gap-list">
        {gaps.map((g, i) => (
          <div
            key={i}
            class="card"
            style={{ borderLeft: `3px solid ${g.type === 'must-have' ? 'var(--danger)' : 'var(--warning)'}`, fontSize: 'var(--fs-sm)' }}
            data-testid={`application-compatibility-gap-${i}`}
          >
            <div class="spread" style={{ marginBottom: 2 }} data-testid={`application-compatibility-gap-${i}-header`}>
              <strong data-testid={`application-compatibility-gap-${i}-requirement`}>{g.requirement}</strong>
              <Badge
                tone={g.type === 'must-have' ? 'var(--danger)' : 'var(--warning)'}
                data-testid={`application-compatibility-gap-${i}-type`}
              >
                {g.type}
              </Badge>
            </div>
            {g.note && (
              <span class="muted" data-testid={`application-compatibility-gap-${i}-note`}>
                {g.note}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
