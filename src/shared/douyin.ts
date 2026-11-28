export function douyinCaptureTarget(url: URL): string | null {
  if (url.origin !== 'https://www.douyin.com') return null;
  const id = url.searchParams.get('modal_id') ?? url.pathname.match(/^\/video\/(\d+)\/?$/)?.[1];
  if (id == null && url.pathname === '/' && url.searchParams.get('recommend') === '1') return 'recommend';
  return id && /^\d+$/.test(id) ? id : null;
}

// Injected into the active tab. Keep all dependencies inside the function.
export async function captureDouyinSummary(target: string): Promise<string> {
  const active = '[data-e2e="feed-active-video"][data-e2e-vid]';
  const video = document.querySelector(target === 'recommend' ? active : `${active}[data-e2e-vid="${target}"]`);
  const id = video?.getAttribute('data-e2e-vid');
  const entry = video?.querySelector<HTMLElement>('.ai-douyin-entry');
  if (!video || !id || !/^\d+$/.test(id) || !entry) return 'douyinUnavailable';
  const current = () => {
    const url = new URL(location.href);
    const urlId = url.searchParams.get('modal_id') ?? url.pathname.match(/^\/video\/(\d+)\/?$/)?.[1];
    const samePage = urlId ? urlId === id : target === 'recommend' &&
      url.pathname === '/' && url.searchParams.get('recommend') === '1';
    return samePage && video.isConnected && video.matches(active) && video.getAttribute('data-e2e-vid') === id;
  };
  if (!current()) return 'douyinChanged';
  const round = () => video.querySelector('.flower-sidecard-message-round');
  if (!round()?.getBoundingClientRect().width) entry.click();

  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (!current()) return 'douyinChanged';
    const answer = round();
    const summary = answer?.querySelector('.round-answer .flow-markdown-body');
    if (summary?.textContent?.trim() && answer?.getBoundingClientRect().width &&
        answer.querySelector('.flower-action-bar--answer[data-visible="true"] [data-operation="copy"]')) {
      document.querySelector('[data-clipper-prep-douyin-close]')?.dispatchEvent(new Event('click'));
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
      heading.textContent = '抖音 AI 总结';
      article.append(paragraph, heading, ...Array.from(summary.children, node => node.cloneNode(true)));
      document.body.prepend(article);

      const panel = document.createElement('div');
      panel.style.cssText = 'position:fixed;right:12px;top:12px;width:min(450px,95vw);height:85vh;z-index:2147483647;background:white;display:flex;flex-direction:column';
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = '关闭剪藏面板 ×';
      close.dataset.clipperPrepDouyinClose = '';
      const frame = document.createElement('iframe');
      frame.src = 'chrome-extension://cnjifjpddelmedmihgijeibhnjfabmlf/side-panel.html?context=iframe';
      frame.title = 'Obsidian Web Clipper';
      frame.style.cssText = 'width:100%;flex:1;border:0';
      frame.allow = 'clipboard-write; web-share';
      panel.append(close, frame);
      document.body.append(panel);
      const excluded = Array.from(document.body.children).filter(node =>
        node !== article && !node.matches('script,style,link') && !node.hasAttribute('data-print-layout'));
      for (const node of excluded) node.setAttribute('data-print-layout', 'hide');
      const timer = window.setInterval(() => {
        if (!current() || !panel.isConnected) cleanup();
      }, 350);
      function cleanup() {
        clearInterval(timer);
        article.remove();
        panel.remove();
        for (const node of excluded) {
          if (node.getAttribute('data-print-layout') === 'hide') node.removeAttribute('data-print-layout');
        }
      }
      close.onclick = cleanup;
      return 'ready';
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return 'douyinTimeout';
}
