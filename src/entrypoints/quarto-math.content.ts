import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';

import { createPageSnapshotResponse, isPageSnapshotRequest } from '../shared/messages';
import { readPageSnapshot } from '../shared/page-snapshot';
import { normalizeSettings, type ExtensionSettings } from '../shared/settings';
import { isSiteEnabled } from '../shared/site-enhancements';
import { getSettings, SETTINGS_STORAGE_KEY } from '../shared/storage';

export default defineContentScript({
  matches: ['https://learningstatisticswithr.com/*'],
  main(ctx) {
    let enabled = false;
    // Keep the original MathJax rendering and expose its TeX on the wrapper read by Web Clipper.
    const marker = 'data-clipper-prep-quarto-latex';
    const observer = new MutationObserver(prepareMath);

    function restoreLayout() {
      for (const wrapper of document.querySelectorAll(`[${marker}]`)) {
        if (wrapper.getAttribute('data-latex') === wrapper.getAttribute(marker)) {
          wrapper.removeAttribute('data-latex');
        }
        wrapper.removeAttribute(marker);
      }
    }

    function prepareMath() {
      for (const math of document.querySelectorAll('.math > mjx-container > mjx-math[data-latex]')) {
        const wrapper = math.parentElement?.parentElement;
        const latex = math.getAttribute('data-latex')?.trim();
        if (!wrapper || !latex || wrapper.getAttribute('data-latex') !== wrapper.getAttribute(marker)) continue;
        if (wrapper.getAttribute('data-latex') !== latex) {
          wrapper.setAttribute(marker, latex);
          wrapper.setAttribute('data-latex', latex);
        }
      }
    }

    function applySettings(settings: ExtensionSettings) {
      enabled = isSiteEnabled(settings.enabledSites, 'quartoMath');
      if (enabled) {
        prepareMath();
        observer.observe(document.body, { childList: true, subtree: true, attributeFilter: ['data-latex'] });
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
          site: 'quartoMath', enabled, active: enabled && Boolean(document.querySelector('.math[data-latex]')),
          imageCount: 0, normalizedImageCount: 0, label: 'Quarto textbook math',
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
