import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';

import { createPageSnapshotResponse, isPageSnapshotRequest } from '../shared/messages';
import { readPageSnapshot } from '../shared/page-snapshot';
import { normalizeSettings, type ExtensionSettings } from '../shared/settings';
import { isSiteEnabled } from '../shared/site-enhancements';
import { getSettings, SETTINGS_STORAGE_KEY } from '../shared/storage';

export default defineContentScript({
  matches: ['https://code.claude.com/docs/*'],
  main(ctx) {
    let enabled = false;
    const marker = 'data-clipper-prep-claude-step';
    const observer = new MutationObserver(prepareSteps);

    function restoreLayout() {
      for (const wrapper of document.querySelectorAll(`[${marker}]`)) {
        wrapper.classList.remove('content');
        wrapper.removeAttribute(marker);
      }
    }

    function prepareSteps() {
      const titles = document.querySelectorAll(
        '.steps[role="list"] > [role="listitem"] > div:not(.content) > [data-component-part="step-title"]',
      );
      for (const title of titles) {
        const wrapper = title.parentElement;
        if (wrapper?.querySelector(':scope > [data-component-part="step-content"]')) {
          // Web Clipper reads the .content descendant when converting an ARIA list item.
          wrapper.classList.add('content');
          wrapper.setAttribute(marker, '');
        }
      }
    }

    function applySettings(settings: ExtensionSettings) {
      enabled = isSiteEnabled(settings.enabledSites, 'claudeDocs');
      if (enabled) {
        prepareSteps();
        observer.observe(document.body, { childList: true, subtree: true });
      } else {
        observer.disconnect();
        restoreLayout();
      }
    }

    let settingsChanged = false;
    const onChanged = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === 'local' && SETTINGS_STORAGE_KEY in changes) {
        settingsChanged = true;
        applySettings(normalizeSettings(changes[SETTINGS_STORAGE_KEY].newValue));
      }
    };
    browser.storage.onChanged.addListener(onChanged);
    const ready = getSettings().then(settings => {
      if (!settingsChanged && ctx.isValid) applySettings(settings);
    });
    browser.runtime.onMessage.addListener(message => {
      if (isPageSnapshotRequest(message)) {
        return ready.then(() => createPageSnapshotResponse(readPageSnapshot(), {
          site: 'claudeDocs', enabled, active: enabled && Boolean(document.querySelector(`.steps [data-component-part="step-title"]`)),
          imageCount: 0, normalizedImageCount: 0, label: 'Claude Code Docs',
        }));
      }
    });
    ctx.onInvalidated(() => {
      browser.storage.onChanged.removeListener(onChanged);
      observer.disconnect();
      restoreLayout();
    });
  },
});
