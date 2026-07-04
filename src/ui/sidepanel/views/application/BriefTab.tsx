import { useEffect, useState } from 'preact/hooks';
import { Button, EmptyState, Badge, Callout, Skeleton } from '@/ui/components/primitives';
import { useToast } from '@/ui/components/toast';
import { IconWand, IconChat } from '@/ui/components/Icon';
import { callWorker } from '@/lib/messaging/client';
import { estimateCost, formatCost } from '@/lib/ai/cost';
import { modelForTask } from '@/lib/ai/service';
import { configStore } from '@/lib/storage/store';
import { briefRepo } from '@/lib/storage/repos';
import { nowIso } from '@/lib/domain/factories';
import type { AppData } from './useAppData';
import type { BriefQuestion, InterviewBrief } from '@/lib/domain/types';

export function BriefTab({ data }: { data: AppData }) {
  const toast = useToast();
  const { app, jd, resume } = data;
  const [brief, setBrief] = useState<InterviewBrief | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<number | null>(null);

  useEffect(() => {
    if (app?.id != null) void briefRepo.forApplication(app.id).then((b) => setBrief(b ?? null));
  }, [app?.id]);

  // Pre-action cost hint (same pattern as ResumeTab), gated on the user's preference.
  useEffect(() => {
    if (!jd?.text) return;
    void Promise.all([configStore.getProvider(), configStore.getUi()]).then(([provider, ui]) => {
      if (!ui.costWarnings) return;
      setEstimate(estimateCost(modelForTask(provider, 'interviewBrief'), jd.text + JSON.stringify(resume), 1200));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jd?.text]);

  if (!jd?.text) {
    return (
      <EmptyState icon={<IconChat size={30} />} title="No job description yet" hint="Add the JD to generate a tailored interview brief." />
    );
  }

  const generate = async () => {
    if (app?.id == null) return;
    setBusy(true);
    setError(null);
    try {
      const res = await callWorker({
        type: 'generateBrief',
        scope: {
          company: app.company,
          role: app.role,
          jobDescription: jd.text,
          profile: resume,
        },
      });
      const next: InterviewBrief = {
        applicationId: app.id,
        questions: res.questions,
        talkingPoints: res.talkingPoints,
        questionsToAsk: res.questionsToAsk,
        gaps: res.gaps,
        createdAt: nowIso(),
      };
      const id = await briefRepo.create(next);
      setBrief({ ...next, id });
      toast.success('Brief ready.');
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Brief failed';
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="application-brief-tab">
      <div class="spread" style={{ marginBottom: 16 }} data-testid="application-brief-actions">
        <div class="row" style={{ gap: 10 }}>
          <Button variant="primary" loading={busy} onClick={generate} data-testid="application-brief-generate">
            <IconWand size={15} /> {brief ? 'Regenerate brief' : 'Generate brief'}
          </Button>
          {estimate != null && (
            <span class="hint" data-testid="application-brief-estimate">
              ~{formatCost(estimate)}
            </span>
          )}
        </div>
      </div>

      {error && !busy && (
        <div style={{ marginBottom: 16 }}>
          <Callout
            tone="danger"
            title="Brief generation failed"
            action={
              <Button size="sm" onClick={generate} data-testid="application-brief-retry">
                Retry
              </Button>
            }
          >
            <span data-testid="application-brief-error">{error}</span>
          </Callout>
        </div>
      )}

      {busy && !brief && (
        // Content-shaped placeholder: one question-card block plus a few list lines.
        <div data-testid="application-brief-skeleton">
          <Skeleton lines={4} block />
        </div>
      )}

      {!brief && !busy && !error && (
        <EmptyState
          icon={<IconChat size={30} />}
          title="No brief yet"
          hint="Generate a tailored question set, talking points, and an honest gap list."
        />
      )}

      {brief && (
        <div class="col" style={{ gap: 22 }} data-testid="application-brief-content">
          <QuestionGroup questions={brief.questions} />
          <ListBlock title="Your talking points" items={brief.talkingPoints} tone="info" />
          <ListBlock title="Sharp questions to ask them" items={brief.questionsToAsk} tone="accent" />
          <GapBlock gaps={brief.gaps} />
        </div>
      )}
    </div>
  );
}

// Category → semantic tone keeps the groups scannable without bespoke colors.
const CATEGORY_TONES: Record<BriefQuestion['category'], 'accent' | 'info' | 'warning'> = {
  behavioral: 'accent',
  role: 'info',
  technical: 'warning',
};

function QuestionGroup({ questions }: { questions: BriefQuestion[] }) {
  const cats: Array<BriefQuestion['category']> = ['behavioral', 'role', 'technical'];
  if (!questions.length) return null;
  return (
    <div data-testid="application-brief-questions">
      <h4 style={{ marginBottom: 12 }} data-testid="application-brief-questions-title">
        Likely questions
      </h4>
      <div class="col" style={{ gap: 16 }} data-testid="application-brief-question-groups">
        {cats.map((cat) => {
          const list = questions.filter((q) => q.category === cat);
          if (!list.length) return null;
          return (
            <div key={cat} data-testid={`application-brief-question-group-${cat}`}>
              <div class="row" style={{ gap: 8, marginBottom: 8 }} data-testid={`application-brief-question-group-${cat}-header`}>
                <Badge tone={CATEGORY_TONES[cat]} data-testid={`application-brief-question-group-${cat}-badge`}>
                  {cat}
                </Badge>
              </div>
              <div class="col" style={{ gap: 8 }} data-testid={`application-brief-question-group-${cat}-items`}>
                {list.map((q, i) => (
                  <div key={i} class="card" data-testid={`application-brief-question-${cat}-${i}`}>
                    <div data-testid={`application-brief-question-${cat}-${i}-header`}>
                      <strong style={{ fontSize: 'var(--fs-sm)' }} data-testid={`application-brief-question-${cat}-${i}-text`}>
                        {q.question}
                      </strong>
                    </div>
                    {q.talkingPoints.length > 0 && (
                      <ul
                        style={{ margin: '8px 0 0', paddingLeft: 18 }}
                        data-testid={`application-brief-question-${cat}-${i}-talking-points`}
                      >
                        {q.talkingPoints.map((t, j) => (
                          <li
                            key={j}
                            class="muted"
                            style={{ fontSize: 'var(--fs-sm)' }}
                            data-testid={`application-brief-question-${cat}-${i}-talking-point-${j}`}
                          >
                            {t}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ListBlock({ title, items, tone }: { title: string; items: string[]; tone: 'info' | 'accent' }) {
  if (!items.length) return null;
  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return (
    <div data-testid={`application-brief-list-${id}`}>
      <h4 style={{ marginBottom: 10 }} data-testid={`application-brief-list-${id}-title`}>
        {title}
      </h4>
      <div class="col" style={{ gap: 6 }} data-testid={`application-brief-list-${id}-items`}>
        {items.map((it, i) => (
          <div
            key={i}
            class="card row"
            style={{ gap: 10, alignItems: 'flex-start', padding: 12 }}
            data-testid={`application-brief-list-${id}-item-${i}`}
          >
            <span class="badge-dot" style={{ color: `var(--${tone})`, marginTop: 7 }} />
            <span style={{ fontSize: 'var(--fs-sm)' }} data-testid={`application-brief-list-${id}-item-${i}-text`}>
              {it}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function GapBlock({ gaps }: { gaps: string[] }) {
  if (!gaps.length) return null;
  return (
    <div data-testid="application-brief-gaps">
      <h4 style={{ marginBottom: 10 }} data-testid="application-brief-gaps-title">
        Gaps to prepare for
      </h4>
      <div class="col" style={{ gap: 6 }} data-testid="application-brief-gap-list">
        {gaps.map((g, i) => (
          <div
            key={i}
            class="card"
            style={{ borderLeft: '3px solid var(--warning)', fontSize: 'var(--fs-sm)' }}
            data-testid={`application-brief-gap-${i}`}
          >
            {g}
          </div>
        ))}
      </div>
    </div>
  );
}
