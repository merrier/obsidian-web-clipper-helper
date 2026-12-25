export function douyinCaptureTarget(url: URL): string | null {
  if (url.origin !== 'https://www.douyin.com') return null;
  const id = url.searchParams.get('modal_id') ?? url.pathname.match(/^\/video\/(\d+)\/?$/)?.[1];
  if (id == null && url.pathname === '/' && url.searchParams.get('recommend') === '1') return 'recommend';
  return id && /^\d+$/.test(id) ? id : null;
}

// Injected into the active tab. Keep all dependencies inside the function.
export async function openClipperForPage(target: string | null, labels: { waiting: string; heading: string; close: string; name: string }, expectedUrl: string, includeJuejinTags = false, includeBytetech = false): Promise<string> {
  async function isCurrentTab() {
    const { chrome } = globalThis as typeof globalThis & {
      chrome: { runtime: { sendMessage(message: { type: string }): Promise<boolean> } };
    };
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (await chrome.runtime.sendMessage({ type: 'clipper:is-current' })) return true;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return false;
  }

  if (location.href !== expectedUrl) return 'pageChanged';
  if (document.querySelector('[data-clipper-prep-panel-close]')) return 'alreadyOpen';
  if (includeBytetech && location.hostname === 'bytetech.info' && location.pathname.startsWith('/articles/')) {
    const articlePath = location.pathname;
    const sameArticle = () => location.pathname === articlePath;
    for (let attempt = 0; attempt < 420; attempt += 1) {
      if (!sameArticle()) return 'pageChanged';
      if (document.querySelector('[data-clipper-prep-panel-close]')) return 'alreadyOpen';
      const mirror = document.querySelector('article#obsidian-clipper-extended-bytetech-article[data-bytetech-collected]');
      if (mirror?.childElementCount) {
        if (!(await isCurrentTab()) || !sameArticle()) return 'pageChanged';
        if (document.querySelector('[data-clipper-prep-panel-close]')) return 'alreadyOpen';
        // Isolate one snapshot from the shadow DOM copy and recommendation lists.
        const snapshot = document.createElement('article');
        snapshot.className = 'instapaper_body';
        snapshot.style.cssText = 'position:fixed;left:-10000px;top:0';
        snapshot.append(...Array.from(mirror.children, node => node.cloneNode(true)));
        document.body.prepend(snapshot);
        const selection = window.getSelection();
        // The official clipper prioritizes selected HTML. Respect an existing user selection.
        if (selection?.isCollapsed) {
          const range = document.createRange();
          range.selectNodeContents(snapshot);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        return openArticlePanel(snapshot, sameArticle);
      }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return 'pageScriptUnavailable';
  }
  if (target === null) return openStandardPanel();

  const active = '[data-e2e="feed-active-video"][data-e2e-vid]';
  const video = document.querySelector(target === 'recommend' ? active : `${active}[data-e2e-vid="${target}"]`);
  const id = video?.getAttribute('data-e2e-vid');
  const entry = video?.querySelector<HTMLElement>('.ai-douyin-entry');
  if (!video || !id || !/^\d+$/.test(id) || !entry) return openStandardPanel();
  const current = () => {
    const url = new URL(location.href);
    const urlId = url.searchParams.get('modal_id') ?? url.pathname.match(/^\/video\/(\d+)\/?$/)?.[1];
    const samePage = urlId ? urlId === id : target === 'recommend' &&
      url.pathname === '/' && url.searchParams.get('recommend') === '1';
    return samePage && video.isConnected && video.matches(active) && video.getAttribute('data-e2e-vid') === id;
  };
  if (!current()) return 'douyinChanged';
  const round = () => video.querySelector('.flower-sidecard-message-round');
  const status = document.createElement('div');
  status.setAttribute('role', 'status');
  status.setAttribute('data-print-layout', 'hide');
  status.style.cssText = [
    'position:fixed', 'inset:0', 'z-index:2147483647', 'pointer-events:none',
    'display:grid', 'place-items:end center', 'box-sizing:border-box',
    'padding:0 12px max(16px, env(safe-area-inset-bottom))',
    'background:rgba(50,125,235,.035)',
    'box-shadow:inset 0 0 0 2px rgba(72,149,255,.7), inset 0 0 16px 3px rgba(52,137,255,.55)',
  ].join(';');

  const bar = document.createElement('div');
  bar.style.cssText = [
    'display:grid', 'gap:2px', 'max-width:100%', 'box-sizing:border-box',
    'padding:9px 18px', 'border-radius:14px', 'background:rgba(12,14,18,.94)',
    'box-shadow:0 4px 18px rgba(0,0,0,.32)', 'color:white',
    'font:600 14px/1.4 system-ui,sans-serif', 'text-align:start',
  ].join(';');
  const name = document.createElement('span');
  name.textContent = labels.name;
  const label = document.createElement('span');
  label.textContent = labels.waiting;
  label.style.cssText = 'color:#82baff;font-size:13px;overflow-wrap:anywhere';
  bar.append(name, label);
  status.append(bar);
  (document.fullscreenElement ?? document.body).append(status);

  let summary: Element | null = null;
  try {
    if (!round()?.getBoundingClientRect().width) entry.click();
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      if (!current()) return 'douyinChanged';
      const answer = round();
      const body = answer?.querySelector('.round-answer .flow-markdown-body');
      if (body?.textContent?.trim() && answer?.getBoundingClientRect().width &&
          answer.querySelector('.flower-action-bar--answer[data-visible="true"] [data-operation="copy"]')) {
        summary = body;
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  } finally {
    status.remove();
  }
  if (!summary) return 'douyinTimeout';
  if (!(await isCurrentTab()) || !current()) return 'pageChanged';
  if (document.querySelector('[data-clipper-prep-panel-close]')) return 'alreadyOpen';
  const article = document.createElement('article');
  article.className = 'instapaper_body';
  article.style.cssText = 'position:fixed;left:-10000px;top:0';
  article.inert = true;
  const author = video.querySelector('[data-e2e="feed-video-nickname"]')?.textContent;
  const description = video.querySelector('[data-e2e="video-desc"]')?.textContent;
  const source = document.createElement('a');
  source.href = 'https://www.douyin.com/video/' + id;
  source.textContent = author || source.href;
  article.append(source);
  const paragraph = document.createElement('p');
  paragraph.textContent = description || '';
  const heading = document.createElement('h2');
  heading.textContent = labels.heading;
  article.append(paragraph, heading, ...Array.from(summary.children, node => node.cloneNode(true)));
  document.body.prepend(article);
  return openArticlePanel(article, current);

  function openArticlePanel(article: HTMLElement, isCurrent: () => boolean) {
    const panel = openPanel(cleanup);
    const excluded = Array.from(document.body.children).filter(node =>
      node !== article && !node.matches('script,style,link') && !node.hasAttribute('data-print-layout'));
    for (const node of excluded) node.setAttribute('data-print-layout', 'hide');
    const timer = window.setInterval(() => {
      if (!isCurrent() || !panel.isConnected) cleanup();
    }, 350);
    function cleanup() {
      clearInterval(timer);
      const selection = window.getSelection();
      if (selection && article.contains(selection.anchorNode)) selection.removeAllRanges();
      article.remove();
      panel.remove();
      for (const node of excluded) {
        if (node.getAttribute('data-print-layout') === 'hide') node.removeAttribute('data-print-layout');
      }
    }
    return 'ready';
  }

  async function openStandardPanel() {
    if (!(await isCurrentTab()) || location.href !== expectedUrl) return 'pageChanged';
    if (document.querySelector('[data-clipper-prep-panel-close]')) return 'alreadyOpen';
    // Juejin renders the current post's tags outside the article.
    const post = includeJuejinTags && location.hostname === 'juejin.cn' && location.pathname.match(/^\/post\/(\d+)\/?$/);
    let tagLine: HTMLElement | undefined;
    if (post) {
      const article = document.querySelector(`article[data-entry-id="${post[1]}"]`);
      const body = article?.querySelector('#article-root .markdown-body');
      const links = article?.closest('.article-area')?.querySelectorAll(
        ':scope > .article-end .tag-list-container a.tag-item[href^="/tag/"]',
      );
      if (body && links?.length) {
        const tags = new Set<string>();
        for (const link of links) {
          const name = link.textContent?.trim().replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '');
          if (name) tags.add(/^\d+$/.test(name) ? '#_' + name : '#' + name);
        }
        if (tags.size) {
          tagLine = document.createElement('p');
          tagLine.textContent = '标签： ' + [...tags].join(' ');
          body.append(tagLine);
        }
      }
    }
    const panel = openPanel(() => {
      tagLine?.remove();
      panel.remove();
    });
    return 'ready';
  }

  function openPanel(onClose: () => void) {
    const panel = document.createElement('div');
    panel.style.cssText = 'position:fixed;right:12px;top:12px;width:min(450px,95vw);height:85vh;z-index:2147483647;background:white;display:flex;flex-direction:column';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = labels.close + ' ×';
    close.dataset.clipperPrepPanelClose = '';
    const frame = document.createElement('iframe');
    frame.src = 'chrome-extension://cnjifjpddelmedmihgijeibhnjfabmlf/side-panel.html?context=iframe';
    frame.title = 'Obsidian Web Clipper';
    frame.style.cssText = 'width:100%;flex:1;border:0';
    frame.allow = 'clipboard-write; web-share';
    panel.append(close, frame);
    panel.dataset.printLayout = 'hide';
    close.onclick = onClose;
    (document.fullscreenElement ?? document.body).append(panel);
    return panel;
  }
}
