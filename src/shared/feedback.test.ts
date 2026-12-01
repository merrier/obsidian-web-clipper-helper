import { afterEach, expect, it, vi } from 'vitest';
import { submitFeedback } from './feedback';

const draft = { id: crypto.randomUUID(), body: 'first\nsecond', contact: '' };
afterEach(() => vi.unstubAllGlobals());

it('sends only the draft and reports provider acceptance', async () => {
  const send = vi.fn().mockResolvedValue(Response.json({ status: 'sent' }));
  vi.stubGlobal('fetch', send);
  expect(await submitFeedback(draft, 'https://example.com/feedback')).toBe('feedbackSent');
  expect(JSON.parse(send.mock.calls[0][1].body)).toEqual(draft);
});

it.each([
  [202, 'pending', 'feedbackPending'], [502, 'failed', 'feedbackFailed'],
  [503, 'configuration', 'feedbackConfiguration'], [429, 'rate', 'feedbackRate'],
])('reports HTTP %s as %s', async (code, status, label) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ status }, { status: Number(code) })));
  expect(await submitFeedback(draft, 'https://example.com/feedback')).toBe(label);
});
