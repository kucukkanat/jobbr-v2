/**
 * Autofill engine — orchestrates the pipeline (PRD §8.2):
 *   scan → heuristic map → resolve values from profile → (AI fallback for the
 *   ambiguous remainder) → fill. The human always reviews and submits.
 *
 * The engine is DOM-aware but provider-agnostic: the AI fallback is injected as
 * a callback so it can be unit-tested without a worker/network.
 */

import { scanForm, applyFills, type FillableElement } from './dom';
import { mapForm, stripSkeleton, type FieldDescriptor } from './heuristics';
import { resolveField, ALL_FIELD_KEYS, type AutofillSource, type FieldKey } from './fields';

export interface AutofillReport {
  filled: number;
  total: number;
  heuristicCount: number;
  aiCount: number;
  detail: Array<{ key: FieldKey; source: 'heuristic' | 'ai'; value: string }>;
}

/** Signature for the AI fallback: stripped skeleton → ref→fieldKey map. */
export type AiMapper = (skeleton: ReturnType<typeof stripSkeleton>, vocabulary: FieldKey[]) => Promise<Record<string, string>>;

export interface AutofillOptions {
  root?: ParentNode;
  /** If omitted, no AI fallback runs (heuristics only). */
  aiMapper?: AiMapper;
}

export async function runAutofill(source: AutofillSource, opts: AutofillOptions = {}): Promise<AutofillReport> {
  const root = opts.root ?? document;
  const { descriptors, elements } = scanForm(root);
  const { mapped, ambiguous } = mapForm(descriptors);

  const refToKey = new Map<string, { key: FieldKey; source: 'heuristic' | 'ai' }>();
  for (const m of mapped) refToKey.set(m.ref, { key: m.key, source: 'heuristic' });

  let aiCount = 0;
  if (opts.aiMapper && ambiguous.length > 0) {
    const aiMap = await safeAiMap(opts.aiMapper, ambiguous);
    const usedKeys = new Set(mapped.map((m) => m.key));
    for (const [ref, rawKey] of Object.entries(aiMap)) {
      const key = rawKey as FieldKey;
      if (!ALL_FIELD_KEYS.includes(key)) continue; // closed vocabulary guard
      if (usedKeys.has(key)) continue; // don't duplicate a heuristic fill
      if (refToKey.has(ref)) continue;
      usedKeys.add(key);
      refToKey.set(ref, { key, source: 'ai' });
      aiCount++;
    }
  }

  const values: Record<string, string> = {};
  const detail: AutofillReport['detail'] = [];
  for (const [ref, { key, source: matchSource }] of refToKey) {
    const value = resolveField(source, key);
    if (!value) continue; // nothing to fill for this key
    values[ref] = value;
    detail.push({ key, source: matchSource, value });
  }

  const { filled, total } = applyFills(elements as Map<string, FillableElement>, values);
  return { filled, total, heuristicCount: mapped.length, aiCount, detail };
}

async function safeAiMap(mapper: AiMapper, ambiguous: FieldDescriptor[]): Promise<Record<string, string>> {
  try {
    return await mapper(stripSkeleton(ambiguous), ALL_FIELD_KEYS);
  } catch {
    // AI fallback is best-effort; never block the heuristic fills on its failure.
    // This includes the worker's "No API key configured" rejection — key-less
    // autofill (popup/pill) relies on degrading to heuristics-only here.
    return {};
  }
}

/** Cheap availability check for the passive badge: are there fillable fields? */
export function detectFillable(root: ParentNode = document): number {
  return scanForm(root).descriptors.length;
}
