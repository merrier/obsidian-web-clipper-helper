import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';

import { createPageSnapshotResponse, isPageSnapshotRequest } from '../shared/messages';
import { readPageSnapshot } from '../shared/page-snapshot';
import { normalizeSettings, type ExtensionSettings } from '../shared/settings';
import { isSiteEnabled } from '../shared/site-enhancements';
import { getSettings, SETTINGS_STORAGE_KEY } from '../shared/storage';

export default defineContentScript({
  matches: ['https://www.zhihu.com/question/*/answer/*'],
  main(ctx) {
    let enabled = false;
    let markedBody: Element | null = null;
    let block: HTMLDivElement | null = null;
    const observer = new MutationObserver(preserveAnswerLayout);

    function restoreLayout() {
      markedBody?.classList.remove('instapaper_body');
      markedBody = null;
      block?.remove();
      block = null;
    }

    function preserveAnswerLayout() {
      const id = location.pathname.match(/^\/question\/\d+\/answer\/(\d+)\/?$/)?.[1];
      const content = id && document.querySelector(
        `.AnswerItem[name="${id}"] span#content > span.RichText`,
      );
      const body = content ? content.parentElement : null;
      if ((markedBody && markedBody !== body) || (block && block.parentElement !== body)) {
        restoreLayout();
      }
      if (!body || !content) return false;

      // Defuddle checks this selector before the page-wide main element.
      if (!body.classList.contains('instapaper_body')) {
        body.classList.add('instapaper_body');
        markedBody = body;
      }
      if (content.querySelector('figure img') && !body.querySelector(':scope > div')) {
        // A direct block child prevents Defuddle from combining the figures into one.
        block = document.createElement('div');
        content.before(block);
      }
      return true;
    }

    function applySettings(settings: ExtensionSettings) {
      enabled = isSiteEnabled(settings.enabledSites, 'zhihu');
      if (enabled) {
        preserveAnswerLayout();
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
          site: 'zhihu', enabled, active: enabled && preserveAnswerLayout(),
          imageCount: 0, normalizedImageCount: 0, label: 'Zhihu answers',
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
