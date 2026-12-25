import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';

import { createRuntimePong, isRuntimePingRequest } from '../shared/messages';

export default defineBackground({
  type: 'module',
  main() {
    browser.runtime.onInstalled.addListener(({ reason }) => {
      if (reason === 'install') {
        void browser.tabs.create({ url: new URL('/welcome.html', self.location.origin).href });
      }
    });

    browser.runtime.onMessage.addListener((message, sender) => {
      if (message?.type === 'clipper:is-current' && sender.tab?.id !== undefined && sender.frameId === 0) {
        // Match the official clipper's background query, including its window context.
        const tabId = sender.tab.id;
        return browser.tabs.query({ active: true, currentWindow: true })
          .then(([active]) => active?.id === tabId);
      }

      if (isRuntimePingRequest(message)) {
        return Promise.resolve(createRuntimePong(message));
      }

      return undefined;
    });
  },
});
