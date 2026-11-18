import { readerUrlFor } from './open-in-reader';

/**
 * Toolbar button: open the clicked tab's PDF in the reader, in a new tab next to it. The PDF tab
 * stays open on purpose: `activeTab` grants read access to its site only while it stays there.
 */
chrome.action.onClicked.addListener((tab) => {
  const url = readerUrlFor(tab.url, chrome.runtime.getURL('viewer.html'));
  void chrome.tabs.create({
    url,
    ...(tab.index >= 0 ? { index: tab.index + 1 } : {}),
    ...(tab.id !== undefined ? { openerTabId: tab.id } : {}),
  });
});
