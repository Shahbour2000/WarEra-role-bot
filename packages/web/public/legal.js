/* Legal pages: show the language block that matches the site's chosen language.
   The language itself is owned by common.js (localStorage "warera_lang" + the header #lang-toggle); this file only mirrors that choice
   onto <html data-legal>, which legal.css uses to show one block and hide the other. Nothing here fetches or stores anything. */
(() => {
  const apply = () => {
    const lang = (window.AON && typeof window.AON.getLang === 'function' && window.AON.getLang()) || 'ar';
    const en = lang !== 'ar';                                  // the legal text itself stays Arabic and English only (owner's rule)
    document.documentElement.setAttribute('data-legal', en ? 'en' : 'ar');
    const t = window.AON && window.AON.t;
    if (typeof t === 'function') document.title = `${t(location.pathname.replace(/\/$/, '').endsWith('/privacy') ? 'legal_privacy' : 'legal_terms')} · ${t('app_name')}`;
  };
  document.addEventListener('DOMContentLoaded', apply);
  document.addEventListener('aon:lang', apply);
})();
