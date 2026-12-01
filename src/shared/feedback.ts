interface FeedbackDiagnostics {
  version: string;
  userAgent: string;
  language: string;
  enhancement?: string;
}

export interface FeedbackDraft {
  id: string;
  body: string;
  contact: string;
  diagnostics?: FeedbackDiagnostics;
}

export async function submitFeedback(draft: FeedbackDraft, endpoint = import.meta.env.WXT_PUBLIC_FEEDBACK_URL ?? 'https://feedback.merrier.wang/feedback') {
  if (!endpoint) return 'feedbackConfiguration';
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      body: JSON.stringify(draft),
      signal: AbortSignal.timeout(25000),
    });
    const { status } = await response.json();
    if (response.status === 200 && status === 'sent') return 'feedbackSent';
    if (response.status === 202 && status === 'pending') return 'feedbackPending';
    if (response.status === 400) return 'feedbackInvalid';
    if (response.status === 429) return 'feedbackRate';
    if (status === 'configuration') return 'feedbackConfiguration';
    if (status === 'failed') return 'feedbackFailed';
    return 'feedbackUnknown';
  } catch {
    return 'feedbackUnknown';
  }
}
