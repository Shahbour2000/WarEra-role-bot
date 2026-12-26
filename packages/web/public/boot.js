/**
 * First-visit boot screen (owner, 2026-12-26). Loaded from the head, before the body, so it can set .boot-skip before anything
 * paints. It is a file and not an inline script because production sends script-src 'self'; the styles it depends on live in
 * app.css for the same reason (style-src 'self').
 *
 * The tag that loads it carries two things: data-fallback, the hard cap in milliseconds, and data-hide, how the screen ends:
 *   "dom"    - on DOMContentLoaded (the landing page, which has nothing to wait for)
 *   "signal" - when the app calls window.__bootDone(), once its session call has answered (the dashboard)
 * Either way the cap fires, so the screen can never stick, and there is no artificial minimum display time.
 */
(function () {
  var el = document.documentElement;
  var tag = document.currentScript;
  var fallback = Number((tag && tag.getAttribute('data-fallback')) || 1500);
  var mode = (tag && tag.getAttribute('data-hide')) || 'dom';
  try { if (sessionStorage.getItem('bootSeen')) el.className += ' boot-skip'; } catch (e) { /* private mode */ }
  var done = false;
  function hide() {
    if (done) return;
    done = true;
    var b = document.getElementById('boot');
    if (!b) return;
    b.classList.add('out');
    setTimeout(function () { if (b) b.remove(); }, 220);
  }
  window.__bootDone = hide;
  document.addEventListener('DOMContentLoaded', function () {
    try { sessionStorage.setItem('bootSeen', '1'); } catch (e) { /* private mode */ }
    if (mode === 'dom') hide();
  });
  setTimeout(hide, fallback);
})();
