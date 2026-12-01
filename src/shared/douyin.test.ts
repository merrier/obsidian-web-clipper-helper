import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openClipperForPage, douyinCaptureTarget } from './douyin';

describe('Douyin capture', () => {
  const id = '7664850121472927962';
  const labels = { waiting: 'Waiting…', heading: 'Douyin AI summary', close: 'Close panel', name: 'Obsidian Web Clipper Helper' };
  const url = new URL('https://www.douyin.com/search/example?modal_id=' + id);
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('location', url);
    document.body.innerHTML = `<div data-e2e="feed-active-video" data-e2e-vid="${id}"><button class="ai-douyin-entry"></button></div>`;
  });
  afterEach(() => {
    document.querySelector<HTMLButtonElement>('[data-clipper-prep-panel-close]')?.click();
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('opens one panel for an ordinary page and excludes it from the clip', async () => {
    expect(await openClipperForPage(null, labels, location.href)).toBe('ready');
    expect(await openClipperForPage(null, labels, location.href)).toBe('alreadyOpen');
    expect(document.querySelectorAll('[data-print-layout="hide"] iframe')).toHaveLength(1);
    document.querySelector<HTMLButtonElement>('[data-clipper-prep-panel-close]')!.click();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('uses the selected video on Douyin only', () => {
    expect(douyinCaptureTarget(url)).toBe(id);
    expect(douyinCaptureTarget(new URL('https://www.douyin.com/video/' + id))).toBe(id);
    expect(douyinCaptureTarget(new URL('https://example.com/video/' + id))).toBeNull();
  });

  it('waits for the completed answer before opening the panel', async () => {
    const button = document.querySelector('button')!;
    const click = vi.spyOn(button, 'click');
    const result = openClipperForPage(id, labels, location.href);
    const overlay = document.querySelector<HTMLElement>('[role=status]');
    expect(overlay?.style.position).toBe('fixed');
    expect(overlay?.style.inset).toBe('0');
    expect(overlay?.textContent).toContain(labels.waiting);
    expect(click).toHaveBeenCalledOnce();
    button.insertAdjacentHTML('afterend', '<div class="flower-sidecard-message-round"><div class="round-answer"><div class="flow-markdown-body"><h3>步骤</h3><ul><li>第一步</li></ul></div></div></div>');
    const round = document.querySelector('.flower-sidecard-message-round')!;
    vi.spyOn(round, 'getBoundingClientRect').mockReturnValue({ width: 400 } as DOMRect);
    await vi.advanceTimersByTimeAsync(1000);
    expect(document.querySelector('iframe')).toBeNull();
    round.insertAdjacentHTML('beforeend', '<div class="flower-action-bar--answer" data-visible="true"><button data-operation="copy"></button></div>');
    await vi.advanceTimersByTimeAsync(250);
    expect(await result).toBe('ready');
    expect(document.querySelector('[role=status]')).toBeNull();
    expect(document.querySelector('article h2')?.textContent).toBe(labels.heading);
    expect(document.querySelector('[data-clipper-prep-panel-close]')?.textContent).toContain(labels.close);
    expect(document.querySelector('article h3')?.textContent).toBe('步骤');
    expect(document.querySelector('article li')?.textContent).toBe('第一步');
    expect(document.querySelector('iframe')?.src).toContain('side-panel.html');
  });

  it('locks recommendation capture to the playing video when the URL stays the same', async () => {
    const feed = new URL('https://www.douyin.com/?recommend=1');
    vi.stubGlobal('location', feed);
    expect(douyinCaptureTarget(feed)).toBe('recommend');
    const click = vi.spyOn(document.querySelector('button')!, 'click');
    const result = openClipperForPage('recommend', labels, location.href);
    expect(document.querySelector('[role=status]')).not.toBeNull();
    expect(click).toHaveBeenCalledOnce();
    document.querySelector('[data-e2e-vid]')?.setAttribute('data-e2e-vid', '234');
    await vi.advanceTimersByTimeAsync(250);
    expect(await result).toBe('douyinChanged');
    expect(document.querySelector('[role=status]')).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('removes the waiting overlay on timeout', async () => {
    const result = openClipperForPage(id, labels, location.href);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(await result).toBe('douyinTimeout');
    expect(document.querySelector('[role=status]')).toBeNull();
  });

  it('cancels pending capture on a video switch', async () => {
    const result = openClipperForPage(id, labels, location.href);
    document.querySelector('[data-e2e-vid]')?.setAttribute('data-e2e-vid', '123');
    await vi.advanceTimersByTimeAsync(250);
    expect(await result).toBe('douyinChanged');
    expect(document.querySelector('[role=status]')).toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
  });
});
