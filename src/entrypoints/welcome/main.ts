import { t } from '../../shared/i18n';
import './style.css';

document.documentElement.lang = t('@@ui_locale').replaceAll('_', '-');
document.title = t('welcomeTitle');
for (const element of document.querySelectorAll<HTMLElement>('[data-message]')) {
  element.textContent = t(element.dataset.message!);
}
