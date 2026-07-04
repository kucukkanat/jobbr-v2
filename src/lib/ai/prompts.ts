/**
 * Prompt engine (PRD §7).
 *
 * Each template = a SYSTEM-owned output scaffold (output contract / JSON schema
 * — not editable) + a USER-editable instruction body (tone, emphasis, style).
 *
 * Templating uses a defined variable namespace: {{profile.contact.fullName}},
 * {{jobDescription}}, {{company}}, {{story.title}}, etc. Missing variables
 * render as empty strings (never the literal token) so a half-filled profile
 * still produces a usable prompt.
 */

import type { AiTask } from './tasks';

// ---------------------------------------------------------------------------
// Variable interpolation
// ---------------------------------------------------------------------------

export type VarScope = Record<string, unknown>;

/** Resolve a dotted path like "profile.contact.fullName" against a scope. */
export function resolvePath(scope: VarScope, path: string): unknown {
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object' && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, scope);
}

function stringify(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value, null, 2);
}

/** Render {{path}} tokens. Unknown/empty paths become ''. Escapes nothing. */
export function renderTemplate(template: string, scope: VarScope): string {
  return template.replace(/\{\{\s*([\w.[\]]+)\s*\}\}/g, (_, path: string) => stringify(resolvePath(scope, path)));
}

/** List the variable paths referenced by a template (for the editor UI). */
export function templateVars(template: string): string[] {
  const out = new Set<string>();
  for (const m of template.matchAll(/\{\{\s*([\w.[\]]+)\s*\}\}/g)) {
    if (m[1]) out.add(m[1]);
  }
  return [...out];
}

// ---------------------------------------------------------------------------
// Template definitions
// ---------------------------------------------------------------------------

export interface PromptTemplate {
  taskId: AiTask;
  /** Non-editable. Defines the output contract / JSON schema the app parses. */
  systemScaffold: string;
  /** Editable by the user — tone/emphasis/style. */
  instructionBody: string;
  /** The user message template (assembled from scaffold-defined variables). */
  userTemplate: string;
  isModified: boolean;
}

const RESUME_TAILORING_SCHEMA = `You MUST respond with a single JSON object and nothing else, matching:
{
  "diffs": [
    {
      "id": "string (unique, e.g. d1)",
      "op": "add" | "remove" | "replace",
      "target": "summary" | "bullet",
      "experienceId": "string (required when target=bullet; the experience id from MASTER)",
      "before": "string (the exact existing text for replace/remove; omit for add)",
      "after": "string (the proposed new text for add/replace; omit for remove)",
      "rationale": "string (one sentence: why this change strengthens the match)"
    }
  ],
  "emphasizedKeywords": ["string"]
}
Rules: Never invent experience, employers, dates, metrics, or skills the candidate does not already have. Only rephrase, reorder, or re-emphasise what is in MASTER. If you cannot improve a section honestly, omit it.`;

const BRIEF_SCHEMA = `Respond with a single JSON object and nothing else, matching:
{
  "questions": [{ "category": "behavioral"|"role"|"technical", "question": "string", "talkingPoints": ["string"] }],
  "talkingPoints": ["string (how the candidate's experience maps to the JD)"],
  "questionsToAsk": ["string (sharp questions for the candidate to ask)"],
  "gaps": ["string (honest gaps between candidate and JD, with how to address)"]
}`;

const FEEDBACK_SCHEMA = `Respond with a single JSON object and nothing else, matching:
{
  "starAdherence": 0-100,
  "specificity": 0-100,
  "relevance": 0-100,
  "notes": "string (2-3 sentences of concrete, kind, actionable feedback)"
}`;

const FIELD_MAP_SCHEMA = `Respond with a single JSON object and nothing else, matching:
{ "map": { "<field ref>": "<fieldKey>" } }
Each key is a form field's "ref" from the skeleton. Each value MUST be one of the
allowed fieldKeys provided. Only include fields you can map with high confidence;
omit the rest. Never guess EEO/demographic answers.`;

const JD_PARSE_SCHEMA = `Respond with a single JSON object and nothing else, matching:
{ "company": "string", "title": "string", "location": "string", "seniority": "string", "mustHaves": ["string"], "niceToHaves": ["string"] }`;

const PROFILE_EXTRACT_SCHEMA = `Respond with a single JSON object and nothing else, matching this profile shape:
{
  "contact": { "fullName": "", "email": "", "phone": "", "location": "", "headline": "" },
  "links": [{ "label": "", "url": "" }],
  "summary": "",
  "work": [{ "company": "", "title": "", "location": "", "startDate": "YYYY-MM", "endDate": "YYYY-MM or null", "bullets": [""] }],
  "education": [{ "school": "", "degree": "", "field": "", "startDate": "", "endDate": "", "notes": "" }],
  "skills": [""]
}
Extract only what is present in the résumé text. Use null for an ongoing role's endDate. Do not invent data.`;

// Compatibility scoring — combined HR frameworks (KSAO, P-J/P-O fit,
// competency-based assessment, O*NET/ESCO skill matching, ATS practice).
const COMPATIBILITY_SCHEMA = `Score candidate↔job compatibility with this evidence-based rubric.

RUBRIC (score each dimension 0-100, then weight; weights sum to 100):
1. Required / must-have skills coverage — weight 30 (demands–abilities fit on essential KSAOs)
2. Experience relevance & seniority alignment — weight 20
3. Preferred & transferable/adjacent skills — weight 15
4. Education, credentials & licenses — weight 10
5. Demonstrated impact & competency evidence — weight 12
6. Organization / values & work-style fit — weight 8
7. Recency & currency of key skills — weight 5

RULES:
- Map JD requirements to KSAO buckets; separate MUST-HAVE from NICE-TO-HAVE.
- Credit a skill only if evidenced in real experience; do not reward keyword stuffing.
- Give partial credit for transferable/adjacent skills (don't require exact string matches).
- A missing MUST-HAVE caps dimension 1 low and must appear in "gaps"; missing nice-to-haves only affect dimension 3.
- NEVER score on or mention protected characteristics (age, gender, race, religion, disability, etc.); do not penalize employment gaps.
- Score the evidence gap when info is missing; state assumptions; never invent strengths.
- overall_score = round(sum(dimension.score * dimension.weight) / 100).

Respond with a single JSON object and nothing else:
{
  "overall_score": 0-100,
  "dimensions": [{ "name": "string", "weight": number, "score": 0-100, "rationale": "1-2 sentences citing evidence" }],
  "matched_strengths": ["string"],
  "gaps": [{ "requirement": "string", "type": "must-have"|"nice-to-have", "note": "string" }],
  "recommendations": ["concrete actions to improve fit / what to emphasise"],
  "assumptions": ["string"]
}`;

/** The factory defaults. instructionBody is what the user may edit & reset to. */
export const DEFAULT_TEMPLATES: Record<AiTask, PromptTemplate> = {
  resumeTailoring: {
    taskId: 'resumeTailoring',
    systemScaffold: `You are an expert résumé editor and career coach. ${RESUME_TAILORING_SCHEMA}`,
    instructionBody:
      "Tailor the résumé to the job description. Prioritise relevance: surface the most aligned achievements, mirror the role's key terminology where truthful, and tighten weak bullets into result-oriented statements. Be conservative — propose only high-confidence improvements.",
    userTemplate: `JOB DESCRIPTION:\n{{jobDescription}}\n\nMASTER RÉSUMÉ (JSON):\n{{resume}}\n\nCANDIDATE PROFILE SUMMARY:\n{{profile.summary}}`,
    isModified: false,
  },
  coverLetter: {
    taskId: 'coverLetter',
    systemScaffold:
      'You are a thoughtful cover-letter writer. Write in plain prose, no markdown headings. Separate paragraphs with a blank line. Do not invent facts about the candidate or company.',
    instructionBody:
      'Write a concise, specific, and warm cover letter (3-4 short paragraphs). Open with genuine interest in this specific role and company, connect 2-3 concrete achievements to their needs, and close with a confident, forward-looking line. Avoid clichés ("I am writing to apply"), buzzwords, and flattery.',
    userTemplate: `COMPANY: {{company}}\nROLE: {{role}}\n\nJOB DESCRIPTION:\n{{jobDescription}}\n\nCANDIDATE PROFILE (JSON):\n{{profile}}\n\nVOICE SAMPLE (match this tone if present):\n{{voiceSample}}`,
    isModified: false,
  },
  interviewBrief: {
    taskId: 'interviewBrief',
    systemScaffold: `You are a sharp interview coach. ${BRIEF_SCHEMA}`,
    instructionBody:
      "Produce a focused prep brief: likely behavioural, role, and technical questions for this specific posting and seniority; concrete talking points mapping the candidate's real experience to the JD; insightful questions for the candidate to ask; and an honest gap analysis with mitigation advice.",
    userTemplate: `COMPANY: {{company}}\nROLE: {{role}}\n\nJOB DESCRIPTION:\n{{jobDescription}}\n\nCANDIDATE PROFILE (JSON):\n{{profile}}`,
    isModified: false,
  },
  mockInterview: {
    taskId: 'mockInterview',
    systemScaffold:
      'You are conducting a realistic mock interview. Ask exactly ONE question per turn, then stop and wait. Stay in character. Do not provide feedback during the interview — feedback is handled separately. Keep questions natural and follow up on weak or vague answers.',
    instructionBody:
      'Adapt difficulty and topic to the configured role, seniority, company, and focus. Start with a light opener, then progressively probe depth. Be professional and {{config.style}} in tone.',
    userTemplate: `INTERVIEW CONFIG:\nRole: {{config.role}}\nSeniority: {{config.seniority}}\nCompany: {{config.company}}\nStyle: {{config.style}}\nFocus: {{config.focus}}\n\nJOB DESCRIPTION (optional):\n{{jobDescription}}`,
    isModified: false,
  },
  mockFeedback: {
    taskId: 'mockFeedback',
    systemScaffold: `You are an interview coach scoring a single answer. ${FEEDBACK_SCHEMA}`,
    instructionBody:
      "Evaluate the candidate's answer for STAR structure, concrete specificity (numbers, scope, outcomes), and relevance to the question. Be encouraging but honest.",
    userTemplate: `QUESTION:\n{{question}}\n\nCANDIDATE ANSWER:\n{{answer}}`,
    isModified: false,
  },
  fieldMapping: {
    taskId: 'fieldMapping',
    systemScaffold: `You map web form fields to a candidate profile. ${FIELD_MAP_SCHEMA}`,
    instructionBody: 'Map only fields you can identify with high confidence from their labels, names, and placeholders.',
    userTemplate: `FORM FIELDS (stripped skeleton, JSON):\n{{formSkeleton}}\n\nALLOWED fieldKeys:\n{{vocabulary}}`,
    isModified: false,
  },
  jdParsing: {
    taskId: 'jdParsing',
    systemScaffold: `You extract structured data from job descriptions. ${JD_PARSE_SCHEMA}`,
    instructionBody: 'Extract the posting metadata accurately. Infer seniority from the language if not explicit.',
    userTemplate: `JOB DESCRIPTION:\n{{jobDescription}}`,
    isModified: false,
  },
  profileExtract: {
    taskId: 'profileExtract',
    systemScaffold: `You parse résumés into structured profile data. ${PROFILE_EXTRACT_SCHEMA}`,
    instructionBody: "Extract every role, education entry, and skill present. Preserve the candidate's wording in bullets.",
    userTemplate: `RÉSUMÉ TEXT:\n{{resumeText}}`,
    isModified: false,
  },
  compatibility: {
    taskId: 'compatibility',
    systemScaffold: `You are a fair, evidence-based hiring-fit evaluator grounded in HR/I-O psychology (KSAO, person–job & person–organization fit, competency-based assessment, O*NET/ESCO skill matching). ${COMPATIBILITY_SCHEMA}`,
    instructionBody:
      'Re-weight the rubric for the role type when signalled (junior → lean on education/trajectory; senior/leadership → lean on experience scope & impact; contract/knowledge-intensive → lean further on person–job fit), and renormalise weights to 100. Be specific and honest; cite concrete evidence from the profile.',
    userTemplate: `JOB DESCRIPTION:\n{{jobDescription}}\n\nCANDIDATE PROFILE (JSON):\n{{profile}}`,
    isModified: false,
  },
};

export function defaultTemplate(taskId: AiTask): PromptTemplate {
  return structuredClone(DEFAULT_TEMPLATES[taskId]);
}

/** Assemble the final messages from a template + variable scope. */
export function assembleMessages(template: PromptTemplate, scope: VarScope): { system: string; user: string } {
  const system = `${template.systemScaffold}\n\n${renderTemplate(template.instructionBody, scope)}`.trim();
  const user = renderTemplate(template.userTemplate, scope).trim();
  return { system, user };
}
