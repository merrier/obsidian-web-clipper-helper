import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';

import { createPageSnapshotResponse, isPageSnapshotRequest } from '../shared/messages';
import { readPageSnapshot } from '../shared/page-snapshot';
import { normalizeSettings, type ExtensionSettings } from '../shared/settings';
import { isSiteEnabled } from '../shared/site-enhancements';
import { getSettings, SETTINGS_STORAGE_KEY } from '../shared/storage';

export default defineContentScript({
  matches: ['https://www.sciencedirect.com/science/article/*'],
  main(ctx) {
    let enabled = false;
    const marker = 'data-clipper-prep-sciencedirect-caption';
    const mathMarker = 'data-clipper-prep-sciencedirect-symbol';
    const observer = new MutationObserver(prepareCaptions);

    function restoreLayout() {
      for (const wrapper of document.querySelectorAll(`figcaption[${marker}]`)) {
        wrapper.replaceWith(...wrapper.childNodes);
      }
      for (const math of document.querySelectorAll(`[${mathMarker}]`)) {
        if (math.getAttribute('data-latex') === math.getAttribute(mathMarker)) {
          math.removeAttribute('data-latex');
        }
        math.removeAttribute(mathMarker);
      }
    }

    function prepareCaptions() {
      for (const caption of document.querySelectorAll('figure:not(:has(> figcaption)) > span.captions')) {
        const wrapper = document.createElement('figcaption');
        wrapper.setAttribute(marker, '');
        caption.before(wrapper);
        wrapper.append(caption);
      }

      // Preserve a single MathJax identifier when the publisher supplies no TeX.
      for (const math of document.querySelectorAll('figure figcaption .math:not([data-latex])')) {
        const glyph = math.querySelector(':scope > mjx-container > mjx-math > mjx-mi:only-child > mjx-c:only-child');
        const symbol = glyph?.textContent?.trim();
        if (symbol && /^\p{L}$/u.test(symbol)) {
          math.setAttribute('data-latex', symbol);
          math.setAttribute(mathMarker, symbol);
        }
      }
    }

    function applySettings(settings: ExtensionSettings) {
      enabled = isSiteEnabled(settings.enabledSites, 'scienceDirect');
      if (enabled) {
        prepareCaptions();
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
          site: 'scienceDirect', enabled, active: enabled && Boolean(document.querySelector('figure > figcaption')),
          imageCount: 0, normalizedImageCount: 0, label: 'ScienceDirect captions',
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
