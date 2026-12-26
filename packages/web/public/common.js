/* Shared helpers: language (ar default, en), RTL/LTR switch, inline icons, tiny DOM builder.
   Data is only ever inserted via textContent / createElementNS: no markup strings. Single dark theme (no toggle). */
(() => {
  const dict = window.I18N;
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
  /* The languages the site ships. `endonym` is the name written in that language, so the switcher never needs a translation of itself;
     `dir` drives <html dir>. A locale is only offered once its file (i18n-<code>.js) has loaded, so a missing file can never leave a
     language in the list that would silently fall back to English. */
  // flag: the country flag warera.io itself shows for that language (media.warera.io/images/flags/<cc>.svg, self-hosted here
  // under /static/flags/). Owner asked for the same flags and the same dropdown shape (2026-12-26).
  const LANGS = [
    { code: 'ar', endonym: 'العربية', dir: 'rtl', flag: 'sa' },
    { code: 'en', endonym: 'English', dir: 'ltr', flag: 'uk' },
    { code: 'de', endonym: 'Deutsch', dir: 'ltr', flag: 'de' },
    { code: 'es', endonym: 'Español', dir: 'ltr', flag: 'es' },
    { code: 'pt-BR', endonym: 'Português (Brasil)', dir: 'ltr', flag: 'br' },
    { code: 'fr', endonym: 'Français', dir: 'ltr', flag: 'fr' },
    { code: 'tr', endonym: 'Türkçe', dir: 'ltr', flag: 'tr' },
    { code: 'it', endonym: 'Italiano', dir: 'ltr', flag: 'it' },
    { code: 'pl', endonym: 'Polski', dir: 'ltr', flag: 'pl' },
    { code: 'nl', endonym: 'Nederlands', dir: 'ltr', flag: 'nl' },
    { code: 'ro', endonym: 'Română', dir: 'ltr', flag: 'ro' },
    { code: 'id', endonym: 'Bahasa Indonesia', dir: 'ltr', flag: 'id' },
    { code: 'sv', endonym: 'Svenska', dir: 'ltr', flag: 'se' },
    { code: 'hr', endonym: 'Hrvatski', dir: 'ltr', flag: 'hr' },
  ];
  /** The flag chip: same 4:3 rounded shape and 1em sizing the warera.io menu uses. Styles are inline so this stays out of app.css. */
  const flagImg = (code) => {
    const i = document.createElement('img');
    i.src = `/static/flags/${code}.svg`; i.alt = ''; i.width = 32; i.height = 24; i.decoding = 'async'; i.loading = 'lazy';
    i.setAttribute('aria-hidden', 'true');
    applyStyle(i, 'width:1.5em;height:auto;aspect-ratio:4/3;object-fit:cover;border-radius:3px;flex:0 0 auto;display:inline-block;vertical-align:-0.25em');
    return i;
  };
  const available = () => LANGS.filter((l) => l.code === 'ar' || l.code === 'en' || !!dict[l.code]);
  const langOf = (code) => LANGS.find((l) => l.code === code) || LANGS[0];
  // The language preference used to be stored as 'aon_lang'; it is 'warera_lang' now. The old key is still read so nobody loses
  // their language, and it is rewritten under the new name on the next change (owner, 2026-12-26).
  const stored = store.get('warera_lang') || store.get('aon_lang');
  let lang = available().some((l) => l.code === stored) ? stored : 'ar';
  const t = (key, params = {}) => String(((dict[lang] || {})[key] ?? dict.en[key] ?? key)).replace(/\{(\w+)\}/g, (_, k) => (params[k] === undefined ? `{${k}}` : String(params[k])));
  /** The production CSP (style-src 'self') blocks a style ATTRIBUTE, but allows the CSSOM. Declarations such as `background:#fff;--x:red` are applied property by property. */
  const applyStyle = (n, decl) => { for (const part of decl.split(';')) { const i = part.indexOf(':'); if (i > 0) n.style.setProperty(part.slice(0, i).trim(), part.slice(i + 1).trim()); } };
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === false || v === null || v === undefined) continue;
      if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'value') n.value = v; else if (k === 'checked') n.checked = !!v; else if (k === 'style') applyStyle(n, String(v)); else n.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(Infinity)) if (kid !== null && kid !== undefined && kid !== false) n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return n;
  };

  /**
   * Contact popover. Discord cannot open a direct message from a link, so the button shows the handle, copies it in one tap,
   * and offers the profile URL as the best thing that does open. Closes on Escape, on a click outside, and on resize.
   */
  function initContact() {
    const pop = document.getElementById('contact-pop'); if (!pop) return;
    const triggers = Array.from(document.querySelectorAll('.js-contact'));
    const copyBtn = document.getElementById('contact-copy');
    const handle = pop.querySelector('.pop-handle');
    const place = () => {
      const b = (triggers[0] || pop).getBoundingClientRect();
      const w = pop.offsetWidth, h = pop.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
      const left = Math.min(Math.max(8, b.left), Math.max(8, vw - w - 8));
      let top = b.bottom + 8; if (top + h > vh - 8) top = Math.max(8, b.top - h - 8);
      pop.style.setProperty('left', `${Math.round(left)}px`); pop.style.setProperty('top', `${Math.round(top)}px`);
    };
    const open = (ev) => { if (ev) ev.preventDefault(); pop.hidden = false; place(); (copyBtn || pop).focus?.(); };
    const close = () => { pop.hidden = true; };
    for (const b of triggers) b.addEventListener('click', open);
    document.addEventListener('click', (e) => { if (pop.hidden) return; if (pop.contains(e.target) || triggers.some((b) => b.contains(e.target))) return; close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { close(); triggers[0]?.focus?.(); } });
    window.addEventListener('resize', () => { if (!pop.hidden) place(); });
    if (copyBtn) copyBtn.addEventListener('click', async () => {
      const done = await copyText(String(handle ? handle.textContent : '').trim());
      copyBtn.textContent = t(done ? 'contact_copied' : 'contact_copy');
      setTimeout(() => { copyBtn.textContent = t('contact_copy'); }, 1000);
    });
  }

  // ---- icons: 24x24 stroke paths (each entry = list of path "d" strings). Unknown names fall back to a dot, never to an error.
  const ICONS = {
    globe: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M3 12h18', 'M12 3c3 3.5 3 14.5 0 18', 'M12 3c-3 3.5-3 14.5 0 18'],
    overview: ['M3 13h8V3H3z', 'M13 21h8V11h-8z', 'M13 3h8v6h-8z', 'M3 17h8v4H3z'],
    setup: ['M4 6h10', 'M18 6h2', 'M4 12h2', 'M10 12h10', 'M4 18h12', 'M20 18h0', 'M16 4v4', 'M6 10v4', 'M18 16v4'],
    roles: ['M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z', 'M9 12l2 2 4-4'],
    builds: ['M14.5 4.5l5 5', 'M3 21l6-2 10.5-10.5-4-4L5 15z', 'M13 7l4 4'],
    ranks: ['M12 3l2.6 5.4 5.9.9-4.3 4.1 1 5.9L12 16.6 6.8 19.3l1-5.9L3.5 9.3l5.9-.9z'],
    card: ['M3 6.5A2.5 2.5 0 0 1 5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z', 'M7 9.5h5', 'M7 13h10', 'M7 16h6'],
    applications: ['M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1z', 'M8 6H6a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-2', 'M9 14l2 2 4-4'],
    players: ['M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20', 'M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M21 20v-1.5a4 4 0 0 0-3-3.9', 'M16 4.2a3.5 3.5 0 0 1 0 6.6'],
    sync: ['M20 11a8 8 0 0 0-14.5-3.5L4 9', 'M4 4v5h5', 'M4 13a8 8 0 0 0 14.5 3.5L20 15', 'M20 20v-5h-5'],
    audit: ['M8 3h8l4 4v14H4V3z', 'M16 3v4h4', 'M8 12h8', 'M8 16h8', 'M8 8h4'],
    diag: ['M3 12h4l3-8 4 16 3-8h4'],
    server: ['M4 4h16v6H4z', 'M4 14h16v6H4z', 'M8 7h.01', 'M8 17h.01'],
    clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 7v5l3 2'],
    link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1'],
    verify: ['M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z', 'M8.5 12l2.5 2.5 4.5-5'],
    shield: ['M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z'],
    flag: ['M5 21V4', 'M5 4h12l-2 4 2 4H5'],
    users: ['M16 20v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V20', 'M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'],
    card: ['M3 6h18v12H3z', 'M3 10h18', 'M7 15h4'],
    bolt: ['M13 2L4 14h7l-1 8 9-12h-7z'],
    menu: ['M4 6h16', 'M4 12h16', 'M4 18h16'],
    logout: ['M9 21H5V3h4', 'M16 17l5-5-5-5', 'M21 12H9'],
    check: ['M5 12.5l4.5 4.5L19 7.5'],
    close: ['M6 6l12 12', 'M18 6L6 18'],
    chevron: ['M6 9l6 6 6-6'],
    back: ['M15 6l-6 6 6 6'],
    dot: ['M12 12h.01'],
    copy: ['M9 9h10v10H9z', 'M5 15V5h10'],
    alert: ['M12 3l10 18H2z', 'M12 10v5', 'M12 18h.01'],
    info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z', 'M12 11v5', 'M12 8h.01'],
    search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M20 20l-4-4'],
    up: ['M12 19V5', 'M6 11l6-6 6 6'],
    down: ['M12 5v14', 'M6 13l6 6 6-6'],
    external: ['M14 4h6v6', 'M20 4l-9 9', 'M18 14v5H5V6h5'],
    crown: ['M3 8l4 4 5-7 5 7 4-4-2 11H5z'],
    discord: ['M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z'],   // filled glyph: painted with data-icon-fill
  };
  ICONS.proxy = ICONS.flag; ICONS.admins = ICONS.shield; ICONS.embassies = ICONS.flag; ICONS.templates = ICONS.server;          // new dashboard pages reuse existing glyphs
  const SVG = 'http://www.w3.org/2000/svg';
  const icon = (name, cls = '') => {
    const s = document.createElementNS(SVG, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', `icon${cls ? ` ${cls}` : ''}`); s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false');
    for (const d of ICONS[name] ?? ICONS.dot) { const p = document.createElementNS(SVG, 'path'); p.setAttribute('d', d); s.append(p); }
    return s;
  };
  /** Paints every [data-icon] element once (idempotent: an already painted element is left alone). */
  const paintIcons = (root = document) => {
    root.querySelectorAll('[data-icon]').forEach((n) => { if (!n.querySelector(':scope > svg.icon')) n.prepend(icon(n.getAttribute('data-icon'), n.hasAttribute('data-icon-fill') ? 'fill' : '')); });
  };

  /**
   * Language switcher: the header button opens a list of the languages the site really ships. It reuses the contact popover's own styles
   * and placement, so no CSS is added and the topbar keeps one control. Picking a language runs the same 'aon:lang-before' / 'aon:lang'
   * pair the old two-way toggle fired, so a page still captures unsaved input before it re-renders.
   */
  function initLangMenu() {
    const btn = document.getElementById('lang-toggle'); if (!btn || document.getElementById('lang-pop')) return;
    const pop = el('div', { class: 'popover', id: 'lang-pop', role: 'dialog', 'aria-labelledby': 'lang-pop-h', hidden: true },
      el('p', { class: 'pop-title', id: 'lang-pop-h', text: t('switcher_aria') }),
      el('div', { class: 'pop-row', role: 'listbox', 'aria-labelledby': 'lang-pop-h', 'data-lang-list': '' }, available().map((l) => {
        const b = el('button', { class: 'btn', type: 'button', role: 'option', 'data-lang': l.code, lang: l.code }, flagImg(l.flag), el('span', { class: 'lbl', text: l.endonym }));
        applyStyle(b, 'display:flex;align-items:center;gap:.55em;justify-content:flex-start;text-align:start;width:100%;flex:1 1 auto;color:inherit');
        b.addEventListener('click', () => { close(); if (l.code === lang) return; document.dispatchEvent(new CustomEvent('aon:lang-before')); setLang(l.code); paintIcons(); document.dispatchEvent(new CustomEvent('aon:lang')); });
        return b;
      })));
    // Anchored dropdown: the menu hangs under the button, aligned with it, and is clamped so it never leaves the viewport.
    const place = () => {
      const host = pop.parentElement; if (!host) return;
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      const hb = host.getBoundingClientRect(); const bb = btn.getBoundingClientRect();
      const vw = document.documentElement.clientWidth; const w = pop.offsetWidth;
      let left = bb.left - hb.left;
      left = Math.max(8 - hb.left, Math.min(left, vw - w - 8 - hb.left));
      pop.style.left = `${Math.round(left)}px`; pop.style.right = 'auto';
    };
    const open = () => { pop.hidden = false; place(); btn.setAttribute('aria-expanded', 'true'); pop.querySelector(`[data-lang="${lang}"]`)?.focus?.(); };
    const close = () => { if (pop.hidden) return; pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    const ico = btn.querySelector('.ico');
    if (ico) { ico.removeAttribute('data-icon'); ico.removeAttribute('data-icon-fill'); ico.replaceChildren(flagImg(available().find((l) => l.code === lang)?.flag || 'uk')); }
    btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-controls', 'lang-pop'); btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('click', (e) => { e.preventDefault(); if (pop.hidden) open(); else close(); });
    document.addEventListener('click', (e) => { if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) close(); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { close(); btn.focus?.(); } });
    window.addEventListener('resize', close);
    applyStyle(pop, 'color:var(--text-bright,#eaf2f0);position:absolute;left:auto;right:auto;top:calc(100% + 8px);z-index:95;inline-size:min(78vw,16rem);max-block-size:70dvh;overflow:auto;text-align:start');
    const row = pop.querySelector('.pop-row'); if (row) applyStyle(row, 'display:grid;gap:2px;flex-wrap:nowrap');
    (btn.parentElement || document.body).append(pop); place();
  }

  const applyLang = () => {
    const root = document.documentElement; const cur = langOf(lang);
    root.lang = lang; root.dir = cur.dir;
    document.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(n.getAttribute('data-i18n')); });
    document.querySelectorAll('[data-i18n-aria]').forEach((n) => { n.setAttribute('aria-label', t(n.getAttribute('data-i18n-aria'))); });
    document.querySelectorAll('[data-i18n-title]').forEach((n) => { n.setAttribute('title', t(n.getAttribute('data-i18n-title'))); });
    // The button shows the language you are in, written in that language (so Arabic never gets Latin tracking); the label lives in its
    // own span so the phone shows the globe alone (owner, 2026-12-26). The list itself is built once by initLangMenu().
    const lt = document.getElementById('lang-toggle');
    if (lt) { lt.setAttribute('aria-label', t('lang_toggle')); lt.setAttribute('title', t('lang_toggle')); const ll = document.getElementById('lang-lbl'); if (ll) { ll.textContent = cur.endonym; ll.lang = lang; } else { lt.textContent = cur.endonym; lt.lang = lang; } }
    const fi = lt && lt.querySelector('.ico img');
    if (fi) { const fc = cur.flag || 'uk'; if (!fi.src.endsWith(`/flags/${fc}.svg`)) fi.src = `/static/flags/${fc}.svg`; }
    const pop = document.getElementById('lang-pop');
    if (pop) { pop.querySelector('.pop-title')?.replaceChildren(t('switcher_aria')); pop.querySelectorAll('[data-lang]').forEach((b) => { const on = b.getAttribute('data-lang') === lang; b.setAttribute('aria-selected', String(on)); b.classList.toggle('primary', on); }); }
    document.title = t('app_name');
  };
  const setLang = (l) => { lang = available().some((x) => x.code === l) ? l : 'ar'; store.set('warera_lang', lang); applyLang(); };
  const locale = () => (lang === 'ar' ? 'ar-u-nu-latn' : lang === 'en' ? 'en-US' : lang);
  const fmtNum = (n) => (n === null || n === undefined || Number.isNaN(Number(n)) ? '—' : Number(n).toLocaleString(locale()));
  /** 1.2M / 3.4K style for big counters; the exact value belongs in a title (see numNode). */
  const fmtCompact = (n) => (n === null || n === undefined || Number.isNaN(Number(n)) ? '—' : Math.abs(Number(n)) < 10000 ? fmtNum(n) : new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n)));
  const validDate = (d) => { const x = d instanceof Date ? d : new Date(d); return Number.isNaN(x.getTime()) ? null : x; };
  /** One date format everywhere: "30 Nov 2026, 14:05" (local time, Latin digits in both languages). */
  const fmtDate = (d) => { const x = d ? validDate(d) : null; return x ? new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(x) : '—'; };
  const fmtDay = (d) => { const x = d ? validDate(d) : null; return x ? new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric' }).format(x) : '—'; };
  /** "5 minutes ago" within a week, the plain date beyond; null for unknown. */
  const fmtRel = (d, now = Date.now()) => {
    const x = d ? validDate(d) : null; if (!x) return '—';
    const diff = (x.getTime() - now) / 1000; const abs = Math.abs(diff);
    if (abs > 7 * 86400) return fmtDay(x);
    const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
    if (abs < 45) return rtf.format(0, 'second');
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
    return rtf.format(Math.round(diff / 86400), 'day');
  };
  /** <time> with the relative text and the exact date in the tooltip. */
  const timeNode = (d, opts = {}) => { const x = d ? validDate(d) : null; if (!x) return el('span', { class: 'muted', text: '—' }); return el('time', { datetime: x.toISOString(), title: fmtDate(x), text: opts.absolute ? fmtDate(x) : fmtRel(x) }); };
  const numNode = (n) => el('span', { class: 'num', title: fmtNum(n), text: fmtCompact(n) });

  // ---- technical identifiers: never the main text. A discreet chip that copies the value (the title shows it in full).
  const copyText = async (text) => {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
    try { const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.className = 'sr-only'; document.body.append(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return !!ok; } catch { return false; }
  };
  const shortId = (id) => { const s = String(id); return s.length > 12 ? `${s.slice(0, 4)}…${s.slice(-4)}` : s; };
  const idChip = (id, opts = {}) => {
    if (!id) return el('span', { class: 'muted', text: '—' });
    const label = t('copy_id'); const txt = el('span', { class: 'id-text', dir: 'ltr', text: opts.full ? String(id) : shortId(id) });
    const b = el('button', { class: `id-chip${opts.compact ? ' compact' : ''}`, type: 'button', title: `${label}: ${id}`, 'aria-label': `${label}: ${id}` }, icon('copy'), opts.compact ? el('span', { class: 'sr-only', text: label }) : txt);
    b.addEventListener('click', async (e) => {
      e.stopPropagation(); const ok = await copyText(String(id));
      b.classList.toggle('copied', ok); b.title = ok ? t('copied') : label; const svg = b.querySelector('svg'); if (svg) svg.replaceWith(icon(ok ? 'check' : 'copy'));
      setTimeout(() => { b.classList.remove('copied'); const s2 = b.querySelector('svg'); if (s2) s2.replaceWith(icon('copy')); b.title = `${label}: ${id}`; }, 1400);
    });
    return b;
  };

  // ---- tables: every header text becomes the label of its cells, so the phone layout (stacked cards) can show it.
  const labelTables = (rootEl = document) => {
    rootEl.querySelectorAll('.scroll > table').forEach((tb) => {
      const heads = [...tb.querySelectorAll('thead th')].map((h) => h.textContent.trim()); if (!heads.length) return;
      tb.classList.add('stack');
      tb.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => { const h = heads[i]; if (h && td.getAttribute('data-label') !== h) td.setAttribute('data-label', h); else if (!h && td.hasAttribute('data-label')) td.removeAttribute('data-label'); }));
    });
  };
  const watchTables = (target) => {
    if (!target || typeof MutationObserver === 'undefined') return;
    let queued = false;
    new MutationObserver(() => { if (queued) return; queued = true; (window.requestAnimationFrame || setTimeout)(() => { queued = false; labelTables(target); }); }).observe(target, { childList: true, subtree: true });
    labelTables(target);
  };

  window.AON = { t, el, icon, paintIcons, applyLang, setLang, getLang: () => lang, fmtNum, fmtCompact, fmtDate, fmtDay, fmtRel, timeNode, numNode, idChip, copyText, labelTables, watchTables };
  document.addEventListener('DOMContentLoaded', () => {
    applyLang(); paintIcons(); initContact(); initLangMenu();
  });
})();
