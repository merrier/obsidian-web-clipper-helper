import { Mail, MessageSquare } from 'lucide-react';
import { useRef, useState } from 'react';
import { browser } from 'wxt/browser';

import { submitFeedback, type FeedbackDraft } from './feedback';
import { t } from './i18n';
import type { EnhancedSiteId, EnhancementStatus } from './site-enhancements';

function emptyDraft(): FeedbackDraft {
  return { id: crypto.randomUUID(), body: '', contact: '' };
}

export function FeedbackPanel({ enhancement, ruleSite }: {
  enhancement?: EnhancementStatus | null;
  ruleSite?: EnhancedSiteId;
}) {
  const draftKey = ruleSite ? `rule-feedback-${ruleSite}` : 'email-feedback-draft';
  const [draft, setDraft] = useState<FeedbackDraft>(() => {
    const saved = localStorage.getItem(draftKey);
    return saved ? JSON.parse(saved) : emptyDraft();
  });
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState('');
  const inFlight = useRef(false);

  const diagnostics = draft.diagnostics ?? {
    version: browser.runtime.getManifest().version,
    userAgent: navigator.userAgent,
    language: browser.i18n.getUILanguage(),
    enhancement: ruleSite ? `URL rule / ${ruleSite}` : enhancement?.site
      ? [enhancement.site, enhancement.enabled ? 'enabled' : 'disabled', enhancement.active ? 'active' : 'inactive'].join(' / ')
      : undefined,
  };

  function edit(field: 'body' | 'contact', value: string) {
    const next = { ...draft, [field]: value, id: crypto.randomUUID(), diagnostics: undefined };
    setDraft(next);
    localStorage.setItem(draftKey, JSON.stringify(next));
    setStatus('');
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current || !draft.body.trim()) return;
    inFlight.current = true;
    setSending(true);
    const submission = { ...draft, diagnostics };
    setDraft(submission);
    localStorage.setItem(draftKey, JSON.stringify(submission));
    const result = await submitFeedback(submission);
    setStatus(result);
    setSending(false);
    inFlight.current = false;
    if (result === 'feedbackSent') {
      localStorage.removeItem(draftKey);
      setDraft(emptyDraft());
    }
  }

  return (
    <section className="feedback-panel" aria-labelledby="feedback-title">
      <div className="section-title">
        <MessageSquare size={17} />
        <h2 id="feedback-title">{t(ruleSite ? 'reportRule' : 'reportMarkdownIssue')}</h2>
      </div>
      <form className="feedback-form" onSubmit={send}>
        <label htmlFor="feedback-notes">{t('feedbackBody')}</label>
        <textarea id="feedback-notes" className="feedback-textarea" rows={4} required
          placeholder={ruleSite ? t('rulePrompt') : undefined}
          maxLength={5000} disabled={sending} value={draft.body}
          onChange={event => edit('body', event.target.value)} />
        <label htmlFor="feedback-contact">{t('feedbackContact')}</label>
        <input id="feedback-contact" type="text" maxLength={254} disabled={sending}
          value={draft.contact} onChange={event => edit('contact', event.target.value)} />
        <details>
          <summary>{t('feedbackDiagnostics')}</summary>
          <p>{t('extensionShortName')} {diagnostics.version} · {diagnostics.language}</p>
          <p>UA: {diagnostics.userAgent}</p>
          {diagnostics.enhancement && <p>{t('enhancementTitle')} · {diagnostics.enhancement}</p>}
        </details>
        <button className="primary-button" type="submit" disabled={sending || !draft.body.trim()}>
          <Mail size={16} /><span>{t(sending ? 'feedbackSending' : 'feedbackSend')}</span>
        </button>
        {status && <p role="status" className="feedback-status">{t(status)}</p>}
      </form>
    </section>
  );
}
