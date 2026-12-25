import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';

import {
  createPageSnapshotResponse,
  isPageSnapshotRequest,
} from '../shared/messages';
import { readPageSnapshot } from '../shared/page-snapshot';
import {
  enhanceMarkdownLinks,
  isGlobalProcessorEnabled,
  restoreMarkdownLinks,
} from '../shared/global-processing';
import {
  INACTIVE_ENHANCEMENT_STATUS,
  isSiteEnabled,
  type EnhancementStatus,
} from '../shared/site-enhancements';
import { getSettings, SETTINGS_STORAGE_KEY } from '../shared/storage';
import {
  disableBytetechArticleReceiver,
  getBytetechEnhancementStatus,
  installBytetechArticleReceiver,
  isBytetechArticleUrl,
  isBytetechSourceFrameUrl,
  postBytetechMainWorldRestore,
  postBytetechArticleFromSourceFrame,
  restoreBytetechEnhancement,
} from '../shared/bytetech';
import {
  enhanceFeishuDocument,
  getFeishuEnhancementStatus,
  isFeishuDocumentUrl,
  restoreFeishuEnhancement,
  resetFeishuDocumentCollection,
} from '../shared/feishu';
import {
  enhanceWeChatArticle,
  getWeChatEnhancementStatus,
  isWeChatArticleUrl,
  restoreWeChatEnhancement,
} from '../shared/wechat';

let enhancementStatus: EnhancementStatus = INACTIVE_ENHANCEMENT_STATUS;
let mutationObserver: MutationObserver | null = null;
const observedMutationRoots = new Set<Node>();
let scrollListenerInstalled = false;
const elementScrollListeners = new Set<HTMLElement>();
let applyingEnhancement = false;
let pendingEnhancement = false;
let syncId = 0;
let bytetechSourceCollectionPromise: Promise<EnhancementStatus> | null = null;
let bytetechSourceRetryTimer: number | null = null;
let bytetechSourceRetryCount = 0;
let bytetechSourceSamplerTimer: number | null = null;
let bytetechSourceFullCollectionUrl = '';
let bytetechSourceFullCollectionComplete = false;
let feishuDocumentCollectionPromise: Promise<EnhancementStatus> | null = null;
let feishuCaptureUrl = '';
let feishuCaptureGeneration = 0;

export default defineContentScript({
  matches: [
    'https://mp.weixin.qq.com/s*',
    'https://bytetech.info/articles/*',
    'https://feishu.cn/docx/*',
    'https://feishu.cn/wiki/*',
    'https://*.feishu.cn/docx/*',
    'https://*.feishu.cn/wiki/*',
    'https://larkoffice.com/docx/*',
    'https://larkoffice.com/wiki/*',
    'https://*.larkoffice.com/docx/*',
    'https://*.larkoffice.com/wiki/*',
    'https://larksuite.com/docx/*',
    'https://larksuite.com/wiki/*',
    'https://*.larksuite.com/docx/*',
    'https://*.larksuite.com/wiki/*',
  ],
  allFrames: true,
  runAt: 'document_start',
  main() {
    if (window.parent === window && isFeishuDocumentUrl(location.href)) {
      (window as Window & { navigation?: EventTarget }).navigation?.addEventListener('currententrychange', () => {
        if (feishuCaptureUrl && feishuCaptureUrl !== location.href) clearFeishuCapture();
      });
    }
    void syncEnhancement();

    browser.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && SETTINGS_STORAGE_KEY in changes) {
        void syncEnhancement();
      }
    });

    browser.runtime.onMessage.addListener((message) => {
      if (isPageSnapshotRequest(message)) {
        return syncEnhancement(true).then(() =>
          createPageSnapshotResponse(readPageSnapshot(), enhancementStatus),
        );
      }

      return undefined;
    });
  },
});

async function syncEnhancement(fromPopup = false) {
  const currentSyncId = (syncId += 1);
  const settings = await getSettings();

  if (!fromPopup && currentSyncId !== syncId) {
    return;
  }

  const markdownLinksEnabled = isGlobalProcessorEnabled(settings.enabledGlobalProcessors, 'markdownLinks');
  const wechatEnabled = isSiteEnabled(settings.enabledSites, 'wechat');
  const bytetechEnabled = isSiteEnabled(settings.enabledSites, 'bytetech');
  const feishuEnabled = isSiteEnabled(settings.enabledSites, 'feishu');
  const isDirectFeishuDocument = isFeishuDocumentUrl(window.location.href) && window.parent === window;

  if (isDirectFeishuDocument) {
    if (feishuCaptureUrl && (!feishuEnabled || feishuCaptureUrl !== window.location.href)) {
      clearFeishuCapture();
    }
    if (!markdownLinksEnabled) restoreMarkdownLinks(document);
    if (fromPopup) {
      if (markdownLinksEnabled) enhanceMarkdownLinks(document, window.location.href);
      enhancementStatus = feishuEnabled
        ? await captureFeishuDocument(markdownLinksEnabled)
        : getFeishuEnhancementStatus(document, window.location.href, false);
    }

    return;
  }

  syncMarkdownLinkProcessing(markdownLinksEnabled);

  if (!isWeChatArticleUrl(window.location.href)) {
    restoreWeChatEnhancement();
  } else {
    if (!wechatEnabled) {
      stopMutationObserverIfUnused(markdownLinksEnabled);
      restoreWeChatEnhancement();
      enhancementStatus = getWeChatEnhancementStatus(document, window.location.href, false);
      return;
    }

    enhancementStatus = enhanceWeChatArticle();
    startMutationObserver();
    return;
  }

  if (!isBytetechArticleUrl(window.location.href)) {
    disableBytetechArticleReceiver();
    restoreBytetechEnhancement();
    postBytetechMainWorldRestore();
  } else {
    if (!bytetechEnabled) {
      stopMutationObserverIfUnused(markdownLinksEnabled);
      disableBytetechArticleReceiver();
      restoreBytetechEnhancement();
      postBytetechMainWorldRestore();
      enhancementStatus = getBytetechEnhancementStatus(document, window.location.href, false);
      return;
    }

    installBytetechArticleReceiver();
    enhancementStatus = getBytetechEnhancementStatus(document, window.location.href, true);
    startMutationObserver();
    return;
  }

  if (isBytetechSourceFrameUrl(window.location.href) && window.parent !== window) {
    if (!bytetechEnabled) {
      stopMutationObserverIfUnused(markdownLinksEnabled);
      stopBytetechSourceSampler();
      resetBytetechSourceFullCollection();
      enhancementStatus = getBytetechEnhancementStatus(document, window.location.href, false);
      return;
    }

    startMutationObserver();
    startBytetechSourceSampler();
    enhancementStatus = await applyBytetechSourceEnhancement(markdownLinksEnabled);

    if (enhancementStatus.active) {
      clearBytetechSourceRetry();
    } else {
      scheduleBytetechSourceRetry();
    }

    return;
  }

  stopMutationObserverIfUnused(markdownLinksEnabled);
  clearBytetechSourceRetry();
  stopBytetechSourceSampler();
  resetBytetechSourceFullCollection();
  if (feishuCaptureUrl) clearFeishuCapture();
  enhancementStatus = INACTIVE_ENHANCEMENT_STATUS;
}

function syncMarkdownLinkProcessing(enabled: boolean): void {
  if (enabled) {
    enhanceMarkdownLinks(document, window.location.href);
    startMutationObserver();
    return;
  }

  restoreMarkdownLinks(document);
}

function stopMutationObserverIfUnused(markdownLinksEnabled: boolean): void {
  if (!markdownLinksEnabled) {
    stopMutationObserver();
  }
}

function startMutationObserver() {
  if (mutationObserver) {
    return;
  }

  mutationObserver = new MutationObserver(() => {
    refreshMutationRoots();
    refreshElementScrollListeners();
    scheduleEnhancement();
  });

  refreshMutationRoots();

  if (!scrollListenerInstalled) {
    window.addEventListener('scroll', scheduleEnhancement, true);
    document.addEventListener('scroll', scheduleEnhancement, true);
    scrollListenerInstalled = true;
  }

  refreshElementScrollListeners();
}

function observeMutationRoot(root: Node) {
  if (!mutationObserver || observedMutationRoots.has(root)) {
    return;
  }

  mutationObserver.observe(root, {
    attributes: true,
    attributeFilter: [
      'src',
      'data-src',
      'srcset',
      'href',
      'data-href',
      'data-link-node',
      'style',
      'class',
      'data-record-id',
      'data-block-id',
      'data-block-type',
    ],
    childList: true,
    characterData: true,
    subtree: true,
  });
  observedMutationRoots.add(root);
}

function refreshMutationRoots() {
  if (!mutationObserver) {
    return;
  }

  observeMutationRoot(document.documentElement ?? document);

  queryElementsDeep(document, '*').forEach((element) => {
    if (element.shadowRoot) {
      observeMutationRoot(element.shadowRoot);
    }
  });
}

function scheduleEnhancement() {
  if (applyingEnhancement) {
    pendingEnhancement = true;
    return;
  }

  applyingEnhancement = true;

  queueMicrotask(() => {
    pendingEnhancement = false;

    void syncEnhancement().finally(() => {
      applyingEnhancement = false;

      if (pendingEnhancement) {
        scheduleEnhancement();
      }
    });
  });
}

function stopMutationObserver() {
  mutationObserver?.disconnect();
  mutationObserver = null;
  observedMutationRoots.clear();
  pendingEnhancement = false;

  if (scrollListenerInstalled) {
    window.removeEventListener('scroll', scheduleEnhancement, true);
    document.removeEventListener('scroll', scheduleEnhancement, true);
    scrollListenerInstalled = false;
  }

  elementScrollListeners.forEach((element) => {
    element.removeEventListener('scroll', scheduleEnhancement);
  });
  elementScrollListeners.clear();
}

function scheduleBytetechSourceRetry() {
  if (bytetechSourceRetryTimer !== null || bytetechSourceRetryCount >= 45) {
    return;
  }

  bytetechSourceRetryCount += 1;
  bytetechSourceRetryTimer = window.setTimeout(() => {
    bytetechSourceRetryTimer = null;
    scheduleEnhancement();
  }, 1000);
}

function clearBytetechSourceRetry() {
  if (bytetechSourceRetryTimer !== null) {
    window.clearTimeout(bytetechSourceRetryTimer);
    bytetechSourceRetryTimer = null;
  }

  bytetechSourceRetryCount = 0;
}

function startBytetechSourceSampler() {
  if (bytetechSourceSamplerTimer !== null) {
    return;
  }

  bytetechSourceSamplerTimer = window.setInterval(() => {
    scheduleEnhancement();
  }, 1200);
}

function stopBytetechSourceSampler() {
  if (bytetechSourceSamplerTimer === null) {
    return;
  }

  window.clearInterval(bytetechSourceSamplerTimer);
  bytetechSourceSamplerTimer = null;
}

function resetBytetechSourceFullCollection() {
  bytetechSourceFullCollectionUrl = '';
  bytetechSourceFullCollectionComplete = false;
}

function clearFeishuCapture() {
  feishuCaptureGeneration++;
  feishuCaptureUrl = '';
  feishuDocumentCollectionPromise = null;
  restoreFeishuEnhancement();
  resetFeishuDocumentCollection();
}

function refreshElementScrollListeners() {
  if (!mutationObserver) {
    return;
  }

  elementScrollListeners.forEach((element) => {
    if (!element.isConnected || !isScrollableElement(element)) {
      element.removeEventListener('scroll', scheduleEnhancement);
      elementScrollListeners.delete(element);
    }
  });

  queryElementsDeep(document, '*').forEach((element) => {
    if (!isScrollableElement(element) || elementScrollListeners.has(element)) {
      return;
    }

    element.addEventListener('scroll', scheduleEnhancement, { passive: true });
    elementScrollListeners.add(element);
  });
}

function isScrollableElement(element: HTMLElement): boolean {
  return element.scrollHeight > element.clientHeight + 20 || element.scrollWidth > element.clientWidth + 20;
}

function queryElementsDeep(root: ParentNode, selector: string): HTMLElement[] {
  const results = Array.from(root.querySelectorAll<HTMLElement>(selector));
  const shadowHosts = Array.from(root.querySelectorAll<HTMLElement>('*')).filter((element) => element.shadowRoot);

  shadowHosts.forEach((host) => {
    results.push(...queryElementsDeep(host.shadowRoot as ShadowRoot, selector));
  });

  return results;
}

async function applyBytetechSourceEnhancement(markdownLinksEnabled: boolean): Promise<EnhancementStatus> {
  const sourceUrl = window.location.href;

  if (bytetechSourceFullCollectionUrl !== sourceUrl) {
    bytetechSourceFullCollectionUrl = sourceUrl;
    bytetechSourceFullCollectionComplete = false;
  }

  if (!bytetechSourceCollectionPromise) {
    const shouldCollectFullArticle = !bytetechSourceFullCollectionComplete;

    bytetechSourceCollectionPromise = postBytetechArticleFromSourceFrame(undefined, undefined, undefined, {
      maxScrollSteps: shouldCollectFullArticle ? 160 : 0,
      preserveMarkdownLinks: markdownLinksEnabled,
      waitMs: shouldCollectFullArticle ? 200 : 0,
    })
      .then((status) => {
        if (shouldCollectFullArticle && status.active) {
          bytetechSourceFullCollectionComplete = true;
        }

        return status;
      })
      .finally(() => {
        bytetechSourceCollectionPromise = null;
      });
  }

  return bytetechSourceCollectionPromise;
}

function captureFeishuDocument(markdownLinksEnabled: boolean): Promise<EnhancementStatus> {
  if (feishuDocumentCollectionPromise) return feishuDocumentCollectionPromise;

  const sourceUrl = window.location.href;
  const generation = ++feishuCaptureGeneration;
  feishuCaptureUrl = sourceUrl;
  restoreFeishuEnhancement();
  resetFeishuDocumentCollection();
  feishuDocumentCollectionPromise = enhanceFeishuDocument(window, document, sourceUrl, {
    maxScrollSteps: 160,
    preserveMarkdownLinks: markdownLinksEnabled,
    waitMs: 70,
    async waitForRender(milliseconds) {
      await new Promise(resolve => window.setTimeout(resolve, milliseconds));
      if (generation !== feishuCaptureGeneration || window.location.href !== sourceUrl) {
        throw new DOMException('Feishu capture canceled', 'AbortError');
      }
    },
  }).catch(error => {
    if (error.name !== 'AbortError') throw error;
    return INACTIVE_ENHANCEMENT_STATUS;
  }).finally(() => {
    if (generation === feishuCaptureGeneration) feishuDocumentCollectionPromise = null;
  });
  return feishuDocumentCollectionPromise;
}
