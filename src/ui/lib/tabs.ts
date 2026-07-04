/**
 * Popup→page helpers: locate the active tab, ensure the content script is
 * present (injecting it via activeTab for unlisted pages), and route the side
 * panel. Routing uses chrome.storage so the side panel can pick it up on open.
 */

import type { ContentRequest, ContentResponse } from '@/lib/content/protocol';
import { SIDEPANEL_ROUTE_KEY } from '@/lib/navigation/routes';

export { SIDEPANEL_ROUTE_KEY };

export async function getActiveTab(): Promise<chrome.tabs.Tab | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ?? null;
}

const CONTENT_FILE = 'content-scripts/content.js';

/** Send a message to the page's content script, injecting it first if needed. */
export async function sendToContent(tabId: number, req: ContentRequest): Promise<ContentResponse> {
  try {
    return await chrome.tabs.sendMessage(tabId, req);
  } catch {
    // No receiver — inject via activeTab (the click is the HITL gesture).
    await chrome.scripting.executeScript({ target: { tabId }, files: [CONTENT_FILE] }).catch(() => {
      throw new Error('Could not access this page. Try a job application page.');
    });
    // Small delay for listener registration, then retry once.
    await new Promise((r) => setTimeout(r, 120));
    return chrome.tabs.sendMessage(tabId, req);
  }
}

export async function openSidePanel(route: string): Promise<void> {
  await chrome.storage.local.set({ [SIDEPANEL_ROUTE_KEY]: { route, ts: Date.now() } });
  const tab = await getActiveTab();
  try {
    if (tab?.windowId != null && chrome.sidePanel?.open) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
    }
  } catch {
    /* opening may require a gesture; the panel route is still queued */
  }
}

export function canInject(tab: chrome.tabs.Tab | null): boolean {
  const url = tab?.url ?? '';
  return /^https?:\/\//.test(url);
}
