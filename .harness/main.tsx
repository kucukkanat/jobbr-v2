import './shim';
import '@/ui/theme.css';
import { render } from 'preact';
import { ToastProvider } from '@/ui/components/toast';
import { ApplicationView } from '@/ui/sidepanel/views/ApplicationView';
import { applicationRepo, jdRepo, compatibilityRepo, resumeRepo, profileRepo } from '@/lib/storage/repos';
import { newApplication, nowIso, uid, emptyProfile } from '@/lib/domain/factories';
import type { AppTab } from '@/ui/sidepanel/views/ApplicationView';

const JD = `About the role

Stripe's Payments UI team builds the surfaces millions of businesses use to run their revenue. As a Staff Frontend Engineer you will own large product areas end to end, set technical direction, and mentor senior engineers.

What you'll do
- Design and ship complex, accessible UI in React and TypeScript
- Drive performance work across a large single-page application
- Partner with design to raise the craft bar across the org
- Lead architecture reviews and grow senior engineers

What we're looking for
- 8+ years building production web applications
- Deep TypeScript and modern CSS expertise
- Experience with design systems at scale
- Kubernetes and service-mesh familiarity is a plus`;

async function seed(): Promise<number> {
  const existing = await applicationRepo.list();
  const first = existing[0];
  if (first?.id != null) return first.id;

  const profile = emptyProfile();
  profile.contact = { fullName: 'Ada Krause', email: 'ada@krause.dev', phone: '+49 151 000000', location: 'Berlin', headline: 'Staff Frontend Engineer' };
  profile.summary = 'Frontend engineer with 10 years of experience building design systems and high-performance web apps.';
  profile.skills = ['TypeScript', 'React', 'CSS', 'Design systems', 'Performance', 'Accessibility'];
  profile.work = [
    {
      id: uid('w'),
      company: 'Meridian',
      title: 'Senior Frontend Engineer',
      location: 'Berlin',
      startDate: '2019-03',
      endDate: null,
      bullets: ['Led the design-system rebuild used by 40 product teams', 'Cut LCP by 45% across the checkout funnel'],
    },
  ];
  await profileRepo.save(profile);
  await resumeRepo.createMaster('Staff frontend résumé', profile);

  const appId = await applicationRepo.create(
    newApplication({
      company: 'Stripe',
      role: 'Staff Frontend Engineer',
      location: 'Berlin · Hybrid',
      salary: '€140k–€170k',
      stage: 'applied',
      sourceUrl: 'https://stripe.com/jobs/listing/staff-frontend-engineer',
      notes: 'Referred by Lena. Team owns the payments dashboard.',
      nextActionAt: new Date(Date.now() - 86_400_000).toISOString(),
      nextActionNote: 'Follow up with the recruiter',
    }),
  );
  const jdId = await jdRepo.create({
    applicationId: appId,
    company: 'Stripe',
    title: 'Staff Frontend Engineer',
    location: 'Berlin',
    text: JD,
    sourceUrl: 'https://stripe.com/jobs/listing/staff-frontend-engineer',
    capturedAt: nowIso(),
  });
  await applicationRepo.update(appId, { jdSnapshotId: jdId });
  await compatibilityRepo.upsert({
    applicationId: appId,
    overallScore: 72,
    dimensions: [
      { name: 'Skills & tools', weight: 40, score: 81, rationale: 'Strong TypeScript/design-system overlap.' },
      { name: 'Experience level', weight: 30, score: 74, rationale: 'Senior with staff-scope projects.' },
      { name: 'Domain fit', weight: 30, score: 58, rationale: 'No payments background.' },
    ],
    matchedStrengths: ['Design systems at scale', 'Performance work'],
    gaps: [{ requirement: 'Kubernetes', type: 'nice-to-have', note: 'Mentioned as a plus.' }],
    recommendations: ['Lead with the design-system rebuild story'],
    assumptions: [],
    model: 'openai/gpt-4o-mini',
    createdAt: nowIso(),
  });
  return appId;
}

const params = new URLSearchParams(location.search);
const width = Number(params.get('w')) || 400;
const tab = (params.get('tab') ?? 'overview') as AppTab;

const frame = document.getElementById('frame');
const toolbar = document.getElementById('toolbar');
if (frame) frame.style.cssText = `width:${width}px;margin:12px auto;border:1px dashed var(--border-strong);min-height:90vh;`;
if (toolbar) {
  toolbar.style.cssText = 'display:flex;gap:6px;justify-content:center;padding:8px;font-family:sans-serif;';
  for (const w of [320, 360, 400, 480, 600]) {
    const a = document.createElement('a');
    a.href = `?w=${w}&tab=${tab}`;
    a.textContent = `${w}px`;
    a.style.cssText = `color:${w === width ? '#fff' : '#888'};font-size:12px;`;
    toolbar.appendChild(a);
  }
  for (const t of ['overview', 'fit', 'resume', 'cover', 'brief', 'mock']) {
    const a = document.createElement('a');
    a.href = `?w=${width}&tab=${t}`;
    a.textContent = t;
    a.style.cssText = `color:${t === tab ? '#a78bfa' : '#888'};font-size:12px;margin-left:${t === 'overview' ? '24px' : '0'};`;
    toolbar.appendChild(a);
  }
}

void seed().then((appId) => {
  const root = document.getElementById('root');
  if (!root) return;
  render(
    <ToastProvider>
      <ApplicationView appId={appId} initialTab={tab} onBack={() => undefined} onNavigateResumes={() => undefined} />
    </ToastProvider>,
    root,
  );
});
