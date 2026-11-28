import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';

import { createPageSnapshotResponse, isPageSnapshotRequest } from '../shared/messages';
import { readPageSnapshot } from '../shared/page-snapshot';
import { normalizeSettings, type ExtensionSettings } from '../shared/settings';
import { isSiteEnabled } from '../shared/site-enhancements';
import { getSettings, SETTINGS_STORAGE_KEY } from '../shared/storage';

import { XHS_ARTICLE, XHS_READY, XHS_TOGGLE } from '../shared/xiaohongshu';

export default defineContentScript({
  matches: ['https://www.xiaohongshu.com/*'],
  main(ctx) {
    let enabled = false;
    function toggle() {
      document.dispatchEvent(new CustomEvent(XHS_TOGGLE, { detail: enabled }));
    }
    ctx.addEventListener(document, XHS_READY, toggle);
    function applySettings(settings: ExtensionSettings) {
      enabled = isSiteEnabled(settings.enabledSites, 'xiaohongshu');
      toggle();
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
        return ready.then(() => {
          const article = document.querySelector(`article[${XHS_ARTICLE}]`);
          const imageCount = article?.querySelectorAll('img').length ?? 0;
          return createPageSnapshotResponse(readPageSnapshot(), {
            site: 'xiaohongshu', enabled, active: enabled && !!article,
            imageCount, normalizedImageCount: imageCount, label: 'Xiaohongshu photo note',
          });
        });
      }
    });
    ctx.onInvalidated(() => {
      browser.storage.onChanged.removeListener(onChanged);
      enabled = false;
      toggle();
    });
  },
});
