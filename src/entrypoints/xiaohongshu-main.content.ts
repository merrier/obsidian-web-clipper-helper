import { defineContentScript } from 'wxt/utils/define-content-script';
import { prepareNote, XHS_ARTICLE, XHS_READY, XHS_TOGGLE, type XiaohongshuNote } from '../shared/xiaohongshu';

interface NoteStore {
  noteDetailMap?: Record<string, { note?: XiaohongshuNote }>;
}
type NoteState = { note?: NoteStore };

export default defineContentScript({
  matches: ['https://www.xiaohongshu.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    let article: HTMLElement | undefined;
    let signature = '';
    const excluded = new Map<Element, string | null>();
    let metadata: HTMLScriptElement | undefined;
    let original: string | null = null;
    let replacement = '';
    let enabled = false;
    let timer = 0;

    function restore() {
      article?.remove();
      article = undefined;
      signature = '';
      for (const [element, previous] of excluded) {
        if (element.getAttribute('data-print-layout') !== 'hide') continue;
        if (previous === null) element.removeAttribute('data-print-layout');
        else element.setAttribute('data-print-layout', previous);
      }
      excluded.clear();
      if (metadata && metadata.textContent === replacement) {
        if (original === null) metadata.remove();
        else metadata.textContent = original;
      }
      metadata = undefined;
      original = null;
    }

    function sync() {
      const id = location.pathname.match(/^\/(?:explore|discovery\/item|search_result)\/([a-f\d]{24})\/?$/i)?.[1];
      const app = document.querySelector<HTMLElement & {
        __vue_app__?: { config: { globalProperties: { $pinia?: { state: { value: NoteState } } } } };
      }>('#app');
      const initial = (window as Window & { __INITIAL_STATE__?: NoteState }).__INITIAL_STATE__;
      const live = app?.__vue_app__?.config.globalProperties.$pinia?.state.value.note;
      const note = id && document.querySelector('#noteContainer[data-type="normal"]')
        ? prepareNote(live?.noteDetailMap?.[id]?.note ?? initial?.note?.noteDetailMap?.[id]?.note, id) : null;
      if (!note || !document.body) {
        restore();
        return;
      }
      const key = JSON.stringify(note);
      if (key !== signature || !article?.isConnected || !metadata?.isConnected || metadata.textContent !== replacement) {
        restore();
        signature = key;
        article = document.createElement('article');
        article.setAttribute(XHS_ARTICLE, note.id);
        article.className = 'instapaper_body';
        article.inert = true;
        article.style.cssText = 'position:fixed;left:-10000px;top:0;pointer-events:none';
        for (const line of note.description.split(/\r?\n/)) {
          if (!line.trim()) continue;
          const paragraph = document.createElement('p');
          paragraph.textContent = line;
          article.append(paragraph);
        }
        for (const url of note.images) {
          const img = document.createElement('img');
          img.src = url;
          article.append(img);
        }
        document.body.prepend(article);

        let schema: Record<string, unknown> = { '@context': 'https://schema.org', '@type': 'Article' };
        for (const script of document.querySelectorAll<HTMLScriptElement>('script[type="application/ld+json"]')) {
          try {
            const value = JSON.parse(script.textContent || 'null');
            if (value?.['@type'] !== 'Article') continue;
            schema = value;
            metadata = script;
            original = script.textContent;
            break;
          } catch { /* Ignore unrelated invalid structured data. */ }
        }
        if (!metadata) {
          metadata = document.createElement('script');
          metadata.type = 'application/ld+json';
          document.head.append(metadata);
        }
        replacement = JSON.stringify({
          ...schema, headline: note.title || document.title, datePublished: note.published,
          author: { '@type': 'Person', name: note.author }, image: note.images,
          description: note.description,
        });
        metadata.textContent = replacement;
      }
      // Short notes can trigger Web Clipper's full-body fallback. Exclude the live UI from its print layout.
      for (const element of document.body.children) {
        if (element === article || element.matches('script,style,link,meta') || element.getAttribute('data-print-layout') === 'hide') continue;
        excluded.set(element, element.getAttribute('data-print-layout'));
        element.setAttribute('data-print-layout', 'hide');
      }
    }

    function schedule() {
      if (!enabled || timer) return;
      timer = window.setTimeout(() => { timer = 0; sync(); }, 50);
    }
    const observer = new MutationObserver(schedule);
    function stop() {
      enabled = false;
      observer.disconnect();
      clearTimeout(timer);
      timer = 0;
      restore();
    }
    document.addEventListener(XHS_TOGGLE, event => {
      if ((event as CustomEvent).detail !== true) return stop();
      enabled = true;
      sync();
      observer.observe(document.documentElement, { childList: true, subtree: true });
    });
    window.addEventListener('popstate', schedule);
    document.dispatchEvent(new Event(XHS_READY));
  },
});
