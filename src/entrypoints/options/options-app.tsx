import { CheckCircle2, Link, LoaderCircle, Newspaper, Save, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { browser } from 'wxt/browser';

import {
  createRuntimePing,
  isRuntimePongResponse,
} from '../../shared/messages';
import {
  DEFAULT_SETTINGS,
  settingsToFormValues,
  type SettingsFormValues,
} from '../../shared/settings';
import {
  isGlobalProcessorEnabled,
  type GlobalProcessorId,
} from '../../shared/global-processing';
import { ENHANCED_SITE_IDS, isSiteEnabled, type EnhancedSiteId } from '../../shared/site-enhancements';
import { getSettings, saveSettings } from '../../shared/storage';
import { FeedbackPanel } from '../../shared/feedback-panel';
import { t } from '../../shared/i18n';

const sites: Record<EnhancedSiteId, { label: string; domain: string }> = {
  wechat: { label: 'siteWeChat', domain: 'mp.weixin.qq.com' },
  bytetech: { label: 'siteByteTech', domain: 'bytetech.info' },
  feishu: { label: 'siteFeishu', domain: 'feishu.cn · larkoffice.com' },
  zhihu: { label: 'siteZhihu', domain: 'zhihu.com' },
  claudeDocs: { label: 'siteClaudeDocs', domain: 'code.claude.com' },
  quartoMath: { label: 'siteQuartoMath', domain: 'learningstatisticswithr.com' },
  scienceDirect: { label: 'siteScienceDirect', domain: 'sciencedirect.com' },
  xiaohongshu: { label: 'siteXiaohongshu', domain: 'xiaohongshu.com' },
  douyin: { label: 'siteDouyin', domain: 'douyin.com' },
  juejin: { label: 'siteJuejin', domain: 'juejin.cn' },
};

// Display the URL checks against origin + pathname. Query parameters are handled separately.
const rules: Record<EnhancedSiteId, RegExp> = {
  wechat: /^https:\/\/mp\.weixin\.qq\.com\/s(?:\/|$)/,
  bytetech: /^https:\/\/bytetech\.info\/articles\//,
  feishu: /^https:\/\/(?:[\w-]+\.)*(?:feishu\.cn|larkoffice\.com|larksuite\.com)\/(?:docx|wiki)\//,
  zhihu: /^https:\/\/www\.zhihu\.com\/question\/\d+\/answer\/\d+\/?$/,
  claudeDocs: /^https:\/\/code\.claude\.com\/docs\//,
  quartoMath: /^https:\/\/learningstatisticswithr\.com\//,
  scienceDirect: /^https:\/\/www\.sciencedirect\.com\/science\/article\//,
  xiaohongshu: /^https:\/\/www\.xiaohongshu\.com\/(?:explore|discovery\/item|search_result)\/[a-f\d]{24}\/?$/i,
  douyin: /^https:\/\/www\.douyin\.com\/video\/\d+\/?$/,
  juejin: /^https?:\/\/juejin\.cn\/post\/\d+\/?$/,
};

type SaveState = 'idle' | 'loading' | 'saved' | 'error';

export function OptionsApp() {
  const [reportSite, setReportSite] = useState<EnhancedSiteId | null>(null);
  const [formValues, setFormValues] = useState<SettingsFormValues>(DEFAULT_SETTINGS);
  const [saveState, setSaveState] = useState<SaveState>('loading');
  const [message, setMessage] = useState(t('statusLoadingSettings'));
  const [runtimeReady, setRuntimeReady] = useState(false);

  useEffect(() => {
    document.documentElement.lang = t('@@ui_locale').replaceAll('_', '-');
    document.title = t('optionsDocumentTitle');

    let cancelled = false;

    async function load() {
      try {
        const [settings, pingResponse] = await Promise.all([
          getSettings(),
          browser.runtime.sendMessage(createRuntimePing('options')),
        ]);

        if (cancelled) {
          return;
        }

        setFormValues(settingsToFormValues(settings));
        setRuntimeReady(isRuntimePongResponse(pingResponse));
        setSaveState('idle');
        setMessage(t('statusSettingsLoaded'));
      } catch (error) {
        if (cancelled) {
          return;
        }

        setSaveState('error');
        setMessage(getErrorMessage(error));
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveState('loading');
    setMessage(t('statusSavingSettings'));

    try {
      const savedSettings = await saveSettings(formValues);
      setFormValues(settingsToFormValues(savedSettings));
      setSaveState('saved');
      setMessage(t('statusSettingsSaved'));
    } catch (error) {
      setSaveState('error');
      setMessage(getErrorMessage(error));
    }
  }

  function setSiteEnabled(site: EnhancedSiteId, enabled: boolean) {
    setFormValues((current) => {
      const nextSites = enabled
        ? [...new Set([...current.enabledSites, site])]
        : current.enabledSites.filter((enabledSite) => enabledSite !== site);

      return {
        ...current,
        enabledSites: nextSites,
      };
    });
  }

  function setGlobalProcessorEnabled(processor: GlobalProcessorId, enabled: boolean) {
    setFormValues((current) => {
      const nextProcessors = enabled
        ? [...new Set([...current.enabledGlobalProcessors, processor])]
        : current.enabledGlobalProcessors.filter(
            (enabledProcessor) => enabledProcessor !== processor,
          );

      return {
        ...current,
        enabledGlobalProcessors: nextProcessors,
      };
    });
  }

  return (
    <main className="options-shell">
      <header className="options-header">
        <div>
          <p className="eyebrow">{t('extensionName')}</p>
          <h1>{t('settingsTitle')}</h1>
        </div>
        <RuntimeStatus ready={runtimeReady} />
      </header>

      <form className="settings-form" onSubmit={(event) => void handleSubmit(event)}>
        <section className="settings-section" aria-labelledby="enhanced-sites-title">
          <div className="section-heading">
            <Newspaper size={18} />
            <h2 id="enhanced-sites-title">{t('enhancedSitesTitle')}</h2>
          </div>

          <div className="site-grid">
            {ENHANCED_SITE_IDS.map((site) => (
              <article className="site-card" key={site}>
                <label className="site-header">
                  <img src={`/sites/${site}.${site === 'xiaohongshu' ? 'ico' : 'png'}`} alt="" width="32" height="32" />
                  <span>
                    <strong>{t(sites[site].label)}</strong>
                    <small>{sites[site].domain}</small>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={isSiteEnabled(formValues.enabledSites, site)}
                    onChange={(event) => setSiteEnabled(site, event.target.checked)}
                  />
                </label>
                <p className="site-effect">{t(`${site}After`)}</p>
                <details className="site-details">
                  <summary>{t('compareRules')}</summary>
                  <dl>
                    <dt>{t('clipBefore')}</dt>
                    <dd>{t(`${site}Before`)}</dd>
                    <dt>{t('clipAfter')}</dt>
                    <dd>{t(`${site}After`)}</dd>
                  </dl>
                  <strong>{t('ruleTitle')}</strong>
                  <code>{rules[site].toString()}</code>
                  {site === 'douyin' && <p>{t('douyinQueryRules')}</p>}
                  <button type="button" className="report-rule" onClick={() => setReportSite(site)}>
                    {t('reportRule')}
                  </button>
                </details>
              </article>
            ))}
          </div>
        </section>

        <section className="settings-section" aria-labelledby="global-processing-title">
          <div className="section-heading">
            <Link size={18} />
            <h2 id="global-processing-title">{t('globalProcessingTitle')}</h2>
          </div>

          <label className="site-option">
            <input
              type="checkbox"
              checked={isGlobalProcessorEnabled(formValues.enabledGlobalProcessors, 'markdownLinks')}
              onChange={(event) => setGlobalProcessorEnabled('markdownLinks', event.target.checked)}
            />
            <span>
              <strong>{t('processorMarkdownLinks')}</strong>
              <small>{t('processorMarkdownLinksDescription')}</small>
            </span>
          </label>
        </section>

        <footer className="form-footer">
          <StatusMessage state={saveState} message={message} />
          <button className="save-button" type="submit" disabled={saveState === 'loading'}>
            {saveState === 'loading' ? <LoaderCircle size={18} className="spin" /> : <Save size={18} />}
            <span>{t('saveButton')}</span>
          </button>
        </footer>
      </form>
      {reportSite && (
        <dialog
          className="rule-dialog"
          aria-labelledby="rule-site"
          ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
          onClose={() => setReportSite(null)}
        >
          <header>
            <strong id="rule-site">{t(sites[reportSite].label)}</strong>
            <button type="button" aria-label={t('closeRule')} onClick={() => setReportSite(null)}>
              <X size={20} />
            </button>
          </header>
          <FeedbackPanel ruleSite={reportSite} />
        </dialog>
      )}
    </main>
  );
}

function RuntimeStatus({ ready }: { ready: boolean }) {
  return (
    <div className={ready ? 'runtime-status ready' : 'runtime-status'}>
      {ready ? <CheckCircle2 size={17} /> : <LoaderCircle size={17} className="spin" />}
      <span>{ready ? t('runtimeConnected') : t('runtimePending')}</span>
    </div>
  );
}

function StatusMessage({ state, message }: { state: SaveState; message: string }) {
  return (
    <p className={`status-message ${state}`}>
      {state === 'loading' ? <LoaderCircle size={16} className="spin" /> : null}
      <span>{message}</span>
    </p>
  );
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : t('unknownError');
}
