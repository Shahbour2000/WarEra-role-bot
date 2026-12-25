(() => {
  const { t } = window.AON;
  const $ = (id) => document.getElementById(id);
  // The tab of the section being read is the last one whose heading has reached the sticky header.
  const followScroll = () => {
    const tabs = [...document.querySelectorAll('.l-tabs a')];
    const line = document.querySelector('.l-top').getBoundingClientRect().bottom + 24;
    let current = tabs.filter((a) => $(a.hash.slice(1)).getBoundingClientRect().top <= line).pop();
    // a short last section may never reach the header: the bottom of the page counts as reading it
    if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2 && document.documentElement.scrollHeight > 0) current = tabs[tabs.length - 1];
    for (const a of tabs) if (a === current) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
  };
  let waiting = false;
  const schedule = () => { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; followScroll(); }); };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  document.addEventListener('DOMContentLoaded', async () => {
    schedule();
    if (new URLSearchParams(location.search).get('error') === 'login_failed') $('login-error').hidden = false;
    // Both calls are best-effort and time-boxed: the page is fully usable (login link, dashboard link) if either fails or hangs.
    const get = (path) => fetch(path, { credentials: 'same-origin', signal: AbortSignal.timeout(8000) });
    try {
      const pub = await (await get('/api/public')).json();
      if (typeof pub.inviteUrl === 'string' && pub.inviteUrl.startsWith('https://discord.com/')) for (const id of ['add-bot', 'add-bot-2']) $(id).href = pub.inviteUrl;
    } catch { /* keep the login fallback */ }
    try {
      const me = await get('/api/session');
      if (me.ok) { const b = $('login-btn'); b.href = '/app'; b.dataset.i18n = 'open_dashboard'; b.textContent = t('open_dashboard'); const od = $('open-dashboard'); if (od) od.hidden = true; }
    } catch { /* anonymous */ }
  });
})();
