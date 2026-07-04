/**
 * Reminders (PRD §8.1) — chrome.alarms + notifications for follow-up nudges
 * and interview dates. Each application's nextActionAt becomes an alarm; firing
 * raises a notification and clears the alarm.
 */

import { applicationRepo } from '@/lib/storage/repos';
import type { ID } from '@/lib/domain/types';

export const REMINDER_ALARM_PREFIX = 'reminder:';

const alarmName = (id: ID): string => `${REMINDER_ALARM_PREFIX}${id}`;
const idFromAlarm = (name: string): ID | null => {
  const raw = name.slice(REMINDER_ALARM_PREFIX.length);
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

/** (Re)build alarms from the current set of applications with a nextActionAt. */
export async function scheduleAllReminders(): Promise<void> {
  if (!chrome.alarms) return;
  const apps = await applicationRepo.list();
  const existing = await chrome.alarms.getAll();
  for (const a of existing) if (a.name.startsWith(REMINDER_ALARM_PREFIX)) await chrome.alarms.clear(a.name);

  for (const app of apps) {
    if (app.id == null || !app.nextActionAt) continue;
    const when = Date.parse(app.nextActionAt);
    if (!Number.isFinite(when)) continue;
    // Past-due reminders fire shortly after startup so they aren't lost.
    chrome.alarms.create(alarmName(app.id), { when: Math.max(when, Date.now() + 1000) });
  }
}

export async function handleAlarm(name: string): Promise<void> {
  const id = idFromAlarm(name);
  if (id == null) return;
  const app = await applicationRepo.get(id);
  if (!app) return;
  if (chrome.notifications) {
    chrome.notifications.create(name, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icon/128.png'),
      title: app.nextActionNote || `Follow up: ${app.company}`,
      message: `${app.role || 'Application'} at ${app.company} — ${app.nextActionNote || 'time for your next action.'}`,
      priority: 2,
    });
  }
}
