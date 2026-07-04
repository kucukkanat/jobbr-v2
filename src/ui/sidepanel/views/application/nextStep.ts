import type { Stage } from '@/lib/domain/types';

export interface NextStep {
  key: 'add-jd' | 'check-fit' | 'tailor' | 'set-reminder' | 'brief' | 'mock';
  label: string;
  hint: string;
  /** Short button label. */
  cta: string;
  /** Tab to open; steps without one act inside the Overview tab itself. */
  tab?: 'fit' | 'resume' | 'brief' | 'mock';
}

/**
 * The Overview's "what now?" — a deterministic ladder, first match wins.
 * Shown only while no explicit reminder is set (a reminder IS the next step).
 */
export function suggestNextStep(input: { stage: Stage; hasJd: boolean; hasReport: boolean }): NextStep | null {
  if (!input.hasJd)
    return {
      key: 'add-jd',
      label: 'Add the job description',
      hint: 'Unlocks fit scoring, tailoring, briefs, and mock interviews.',
      cta: 'Add JD',
    };
  if (!input.hasReport)
    return { key: 'check-fit', label: 'Check your fit', hint: 'Score this job against one of your résumés.', cta: 'Check fit', tab: 'fit' };
  switch (input.stage) {
    case 'saved':
      return {
        key: 'tailor',
        label: 'Tailor your résumé',
        hint: 'Adapt it to this job before you apply.',
        cta: 'Tailor résumé',
        tab: 'resume',
      };
    case 'applied':
      return { key: 'set-reminder', label: 'Set a follow-up reminder', hint: 'We’ll nudge you with a notification.', cta: 'Set reminder' };
    case 'screening':
    case 'interview':
      return {
        key: 'brief',
        label: 'Prep the interview brief',
        hint: 'Likely questions, talking points, and gaps.',
        cta: 'Open brief',
        tab: 'brief',
      };
    case 'offer':
      return {
        key: 'mock',
        label: 'Rehearse the negotiation',
        hint: 'Run a mock session before you respond.',
        cta: 'Start mock',
        tab: 'mock',
      };
    case 'closed':
      return null;
  }
}
