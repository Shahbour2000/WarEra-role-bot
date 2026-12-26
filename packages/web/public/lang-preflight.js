/* Paints the stored language before the first frame on the two legal pages, which do not load common.js.
   It used to be an inline <script>, which production's `script-src 'self'` refuses to run (same fault as the boot screen). */
try {
  var l = localStorage.getItem('warera_lang') || localStorage.getItem('aon_lang');
  if (l && l !== 'ar') {
    document.documentElement.lang = l;
    document.documentElement.dir = /^(ar|ur|fa|he)$/.test(l) ? 'rtl' : 'ltr';
    document.documentElement.setAttribute('data-legal', 'en');
  }
} catch (e) { /* private mode */ }
