// @vitest-environment-options {"url":"https://example.feishu.cn/docx/test"}
import { expect, it, vi } from 'vitest';
import type { EnhancementStatus } from './site-enhancements';
import { createPageSnapshotRequest } from './messages';

const { onMessage, collect, defineScript } = vi.hoisted(() => ({
  defineScript: vi.fn((script: { main(): void }) => script),
  onMessage: vi.fn(),
  collect: vi.fn(),
}));
vi.mock('wxt/utils/define-content-script', () => ({ defineContentScript: defineScript }));
vi.mock('wxt/browser', () => ({ browser: {
  runtime: { onMessage: { addListener: onMessage } },
  storage: { onChanged: { addListener: vi.fn() } },
} }));
vi.mock('./storage', () => ({
  SETTINGS_STORAGE_KEY: 'settings',
  getSettings: async () => ({ enabledSites: ['feishu'], enabledGlobalProcessors: [] }),
}));
vi.mock('./feishu', async importOriginal => ({
  ...await importOriginal<typeof import('./feishu')>(),
  enhanceFeishuDocument: collect,
}));

it('collects on popup requests only, shares concurrent work and refreshes on the next click', async () => {
  await import('../entrypoints/page.content');
  defineScript.mock.calls[0][0].main();
  await Promise.resolve();
  window.dispatchEvent(new Event('scroll'));
  expect(collect).not.toHaveBeenCalled();

  const status = { site: 'feishu', active: true } as EnhancementStatus;
  let finish!: (value: EnhancementStatus) => void;
  collect.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValue(status);
  const request = () => onMessage.mock.calls[0][0](createPageSnapshotRequest());
  const first = request();
  const duplicate = request();
  await Promise.resolve();
  expect(collect).toHaveBeenCalledTimes(1);
  finish(status);
  await Promise.all([first, duplicate]);
  await request();
  expect(collect).toHaveBeenCalledTimes(2);
});
