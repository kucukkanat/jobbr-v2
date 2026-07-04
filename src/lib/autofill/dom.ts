/**
 * DOM glue for autofill (PRD §8.2). Scans a page's form controls into
 * descriptors, and fills them in a React-safe way via the native value setter +
 * synthetic input event.
 *
 * This module touches `document` and is exercised under happy-dom in tests.
 */

import type { FieldDescriptor } from './heuristics';

export type FillableElement = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const SKIP_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'file', 'password']);

function labelFor(el: Element): string {
  const id = el.getAttribute('id');
  if (id) {
    const lbl = el.ownerDocument.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (lbl?.textContent) return lbl.textContent.trim();
  }
  // Wrapping <label>
  const wrapping = el.closest('label');
  if (wrapping?.textContent) return wrapping.textContent.trim();
  // aria-labelledby
  const labelledby = el.getAttribute('aria-labelledby');
  if (labelledby) {
    const ref = el.ownerDocument.getElementById(labelledby);
    if (ref?.textContent) return ref.textContent.trim();
  }
  return '';
}

function describe(el: FillableElement, ref: string): FieldDescriptor {
  const tag = el.tagName.toLowerCase() as 'input' | 'textarea' | 'select';
  const type = tag === 'input' ? (el as HTMLInputElement).type || 'text' : tag;
  return {
    ref,
    tag,
    type,
    name: el.getAttribute('name') ?? '',
    id: el.getAttribute('id') ?? '',
    autocomplete: el.getAttribute('autocomplete') ?? '',
    placeholder: el.getAttribute('placeholder') ?? '',
    ariaLabel: el.getAttribute('aria-label') ?? '',
    label: labelFor(el),
    required: el.hasAttribute('required') || el.getAttribute('aria-required') === 'true',
  };
}

/** Scan a root for fillable controls, returning descriptors + a ref→element map. */
export function scanForm(root: ParentNode = document): { descriptors: FieldDescriptor[]; elements: Map<string, FillableElement> } {
  const controls = Array.from(root.querySelectorAll<FillableElement>('input, textarea, select'));
  const descriptors: FieldDescriptor[] = [];
  const elements = new Map<string, FillableElement>();
  controls.forEach((el, i) => {
    if (el.tagName === 'INPUT' && SKIP_INPUT_TYPES.has((el as HTMLInputElement).type)) return;
    if ((el as HTMLInputElement).disabled || el.getAttribute('aria-hidden') === 'true') return;
    const ref = `f${i}`;
    elements.set(ref, el);
    descriptors.push(describe(el, ref));
  });
  return { descriptors, elements };
}

/**
 * React-safe fill. Modern frameworks track input via their own value setter, so
 * `el.value = x` is silently ignored. We invoke the prototype's native setter,
 * then dispatch a bubbling input + change event so the framework registers it.
 */
export function setValueReactSafe(el: FillableElement, value: string): boolean {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  if (!setter) {
    el.value = value;
  } else {
    setter.call(el, value);
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value === value;
}

/** Fill a set of ref→value pairs. Returns how many actually took. */
export function applyFills(elements: Map<string, FillableElement>, values: Record<string, string>): { filled: number; total: number } {
  let filled = 0;
  let total = 0;
  for (const [ref, value] of Object.entries(values)) {
    if (!value) continue;
    total++;
    const el = elements.get(ref);
    if (!el) continue;
    if (setValueReactSafe(el, value)) {
      filled++;
      flash(el);
    }
  }
  return { filled, total };
}

/** A subtle highlight so the user sees what was filled (HITL transparency). */
function flash(el: FillableElement): void {
  try {
    const prev = el.style.boxShadow;
    el.style.transition = 'box-shadow 0.5s ease';
    el.style.boxShadow = '0 0 0 3px rgba(139,92,246,0.5)';
    setTimeout(() => {
      el.style.boxShadow = prev;
    }, 900);
  } catch {
    /* style may be unavailable on exotic elements */
  }
}
