/**
 * Domain model — the structured spine of the product (PRD §6).
 *
 * Design notes:
 * - A résumé is the single source of truth shared by autofill, résumé render, prep.
 * - ResumeOverlay stores only the *delta* over the master — never a full copy.
 * - Everything is plain serializable data so it round-trips through IndexedDB,
 *   the encrypted export bundle, and provider prompts without surprises.
 */

export type ID = number;
export type ISODate = string; // ISO-8601 timestamp

// ---------------------------------------------------------------------------
// Résumé building blocks
// ---------------------------------------------------------------------------

export interface Contact {
  fullName: string;
  email: string;
  phone: string;
  location: string; // "Berlin, Germany"
  headline: string; // "Senior Backend Engineer"
}

export interface Link {
  label: string; // "GitHub", "Portfolio"
  url: string;
}

export interface WorkExperience {
  id: string;
  company: string;
  title: string;
  location: string;
  startDate: string; // "2021-03" — month precision is enough
  endDate: string | null; // null === present
  bullets: string[];
}

export interface Education {
  id: string;
  school: string;
  degree: string;
  field: string;
  startDate: string;
  endDate: string | null;
  notes: string;
}

/** Voluntary-disclosure answers — used to autofill EEO fields on application forms. */
export interface EeoAnswers {
  workAuthorization: string; // e.g. "Authorized to work in the US"
  requiresSponsorship: 'yes' | 'no' | '';
}

/**
 * The structured résumé core — the single shape edited by the one reusable
 * résumé editor. `ResumeMaster` and a tailored overlay both embed it, so the
 * same UI drives every résumé surface. It stays *structured* (separate
 * start/end dates, structured education) so autofill and EEO keep working;
 * `ResumeContent` below is the flattened render/export projection of it. The
 * `eeo` answers ride along with each résumé (never rendered into the document).
 */
export interface ResumeDocument {
  contact: Contact;
  links: Link[];
  summary: string;
  work: WorkExperience[];
  education: Education[];
  skills: string[];
  eeo: EeoAnswers;
}

// ---------------------------------------------------------------------------
// Story bank (STAR)
// ---------------------------------------------------------------------------

export interface Story {
  id?: ID;
  title: string;
  situation: string;
  task: string;
  action: string;
  result: string;
  tags: string[]; // indexed (multiEntry)
  linkedRoles: string[]; // free-text role names this story supports
  createdAt: ISODate;
}

// ---------------------------------------------------------------------------
// Résumé: master → overlay
// ---------------------------------------------------------------------------

/** A named, standalone résumé the user manages in the Résumés view. */
export interface ResumeMaster extends ResumeDocument {
  id?: ID;
  name: string;
  updatedAt: ISODate;
}

/** One role as it appears on the rendered résumé (already flattened from the profile). */
export interface ResumeExperience {
  id: string;
  title: string;
  company: string;
  location: string;
  dates: string; // pre-formatted "2021-03 – Present"
  bullets: string[];
}

/**
 * The flattened render/export projection of a `ResumeDocument` — the shape we
 * render to text/markdown/PDF. Produced by `deriveContent()`; never edited
 * directly (the editor always works on the structured `ResumeDocument`).
 */
export interface ResumeContent {
  name: string;
  headline: string;
  contactLine: string;
  summary: string;
  experiences: ResumeExperience[];
  education: string[];
  skills: string[];
}

export type DiffOp = 'add' | 'remove' | 'replace';
export type DiffStatus = 'proposed' | 'accepted' | 'rejected';

/** One reviewable tailoring change. Accepted diffs *are* the overlay. */
export interface ResumeDiff {
  id: string;
  op: DiffOp;
  target: 'summary' | 'bullet';
  experienceId?: string; // for bullet ops
  /** Original text (for replace/remove). */
  before?: string;
  /** Proposed text (for add/replace). */
  after?: string;
  rationale: string; // why the model proposes this — shown to the user
  status: DiffStatus;
}

export interface ResumeOverlay {
  id?: ID;
  applicationId: ID;
  /** Editable label for this application's résumé; also used as the export basename. */
  name: string;
  masterId: ID;
  diffs: ResumeDiff[]; // the accepted/rejected set
  emphasizedKeywords: string[];
  /**
   * A hand-edited snapshot of the full résumé (structured). `null` means "derive
   * from the base résumé + accepted diffs"; once set, it is the source of truth
   * for this application's résumé (manual edits win over re-derivation).
   */
  editedDocument: ResumeDocument | null;
  createdAt: ISODate;
  updatedAt: ISODate;
}

// ---------------------------------------------------------------------------
// Cover letters + voice
// ---------------------------------------------------------------------------

export interface VoiceProfile {
  id?: ID;
  name: string;
  sample: string; // a writing sample that captures the user's tone
  createdAt: ISODate;
}

export interface CoverLetter {
  id?: ID;
  applicationId: ID;
  voiceProfileId: ID | null;
  paragraphs: string[]; // per-paragraph so we can regenerate one at a time
  updatedAt: ISODate;
}

// ---------------------------------------------------------------------------
// Applications + tracking
// ---------------------------------------------------------------------------

export const STAGES = ['saved', 'applied', 'screening', 'interview', 'offer', 'closed'] as const;
export type Stage = (typeof STAGES)[number];

export interface JDSnapshot {
  id?: ID;
  applicationId: ID;
  company: string;
  title: string;
  location: string;
  text: string; // captured at apply time — immutable history
  sourceUrl: string;
  capturedAt: ISODate;
}

export interface Application {
  id?: ID;
  company: string;
  role: string;
  sourceUrl: string;
  stage: Stage;
  jdSnapshotId: ID | null;
  resumeOverlayId: ID | null;
  coverLetterId: ID | null;
  contacts: string[];
  notes: string;
  salary: string;
  location: string;
  nextActionAt: ISODate | null; // reminder time
  nextActionNote: string;
  createdAt: ISODate;
  updatedAt: ISODate;
}

// ---------------------------------------------------------------------------
// Compatibility (candidate ↔ job fit) — combined HR frameworks (PRD §8 / research)
// ---------------------------------------------------------------------------

export interface CompatibilityDimension {
  name: string;
  weight: number; // 0..100, weights sum ~100
  score: number; // 0..100
  rationale: string;
}

export interface CompatibilityGap {
  requirement: string;
  type: 'must-have' | 'nice-to-have';
  note: string;
}

export interface CompatibilityReport {
  id?: ID;
  applicationId: ID;
  overallScore: number; // 0..100, weighted
  dimensions: CompatibilityDimension[];
  matchedStrengths: string[];
  gaps: CompatibilityGap[];
  recommendations: string[];
  assumptions: string[];
  /**
   * Which résumé this report scored. Fit is computed against a selected résumé —
   * these snapshot the choice so the report stays meaningful even if the résumé
   * is later renamed or deleted. Optional for reports written before the
   * résumé-based scoring change.
   */
  resumeId?: ID;
  resumeName?: string;
  model: string; // which model produced it
  createdAt: ISODate;
}

// ---------------------------------------------------------------------------
// Interview prep
// ---------------------------------------------------------------------------

export interface BriefQuestion {
  category: 'behavioral' | 'role' | 'technical';
  question: string;
  /** Which parts of the user's experience to lean on. */
  talkingPoints: string[];
}

export interface InterviewBrief {
  id?: ID;
  applicationId: ID;
  questions: BriefQuestion[];
  talkingPoints: string[]; // experience → JD mappings
  questionsToAsk: string[];
  gaps: string[]; // honest gap list
  createdAt: ISODate;
}

export interface MockTurn {
  role: 'interviewer' | 'candidate';
  text: string;
  feedback?: AnswerFeedback; // attached to candidate turns
}

export interface AnswerFeedback {
  starAdherence: number; // 0..100
  specificity: number;
  relevance: number;
  notes: string;
}

export interface MockConfig {
  role: string;
  seniority: string;
  company: string;
  style: 'friendly' | 'neutral' | 'tough';
  focus: 'behavioral' | 'technical' | 'mixed';
}

export interface MockSession {
  id?: ID;
  applicationId: ID | null;
  config: MockConfig;
  turns: MockTurn[];
  scorecard: AnswerFeedback | null;
  createdAt: ISODate;
}

// ---------------------------------------------------------------------------
// Settings (UI prefs etc.) — provider/prompt config live in their own modules
// ---------------------------------------------------------------------------

export interface Settings {
  key: string;
  value: unknown;
}
