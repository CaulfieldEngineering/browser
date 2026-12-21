// Instagram's notifications marked as seen, the part in the page's own world. Instagram's web code clears the heart's
// dot only from its wide-screen Notifications tab (a click there posts /api/v1/news/inbox_seen/ and sets the page's own
// badge count to 0). At phone width that tab is a plain link to the Notifications page, which loads the list and never
// says it was seen, so the dot stays on the oldest unseen item for good. ig-tidy.js (the filter's own world) decides
// when the Notifications page is open and asks here with the event "igt-inbox-seen"; this calls Instagram's own
// module for that request and zeroes the page's badge record, and answers "igt-inbox-seen-done" with "ok", "fail" or
// "none" (Instagram's modules not reachable). "igt-inbox-zero" zeroes the badge record only (after ig-tidy.js sent the
// request itself). Nothing here hides, shows or judges anything.
(function () {
  const w = window;
  if (w.__igInboxPage || !/(^|\.)instagram\.com$/i.test(location.hostname)) return;
  w.__igInboxPage = true;
  const mod = (name) => {
    const r = w.require;
    if (typeof r !== 'function') return null;
    try { return r(name) || null; } catch { return null; }
  };
  const fn = (m, name) => m && (typeof m[name] === 'function' ? m[name] : m.default && typeof m.default[name] === 'function' ? m.default[name] : null);
  const reply = (what) => { try { document.dispatchEvent(new CustomEvent('igt-inbox-seen-done', { detail: what })); } catch {} };
  // The badge the dot is drawn from: the root record xdt_notification_badge(device_id) -> badge_count.total_count, as
  // Instagram's own usePolarisNotificationsActivityFeedChecked does it.
  function zero() {
    try {
      const relay = mod('CometRelay'), envMod = mod('PolarisRelayEnvironment'), config = mod('PolarisConfig');
      const commit = fn(relay, 'commitLocalUpdate'), deviceId = fn(config, 'getDeviceId');
      const env = envMod && (envMod.default || envMod);
      if (!commit || !env || !deviceId) return false;
      commit(env, (store) => {
        const badge = store.getRoot().getLinkedRecord('xdt_notification_badge', { device_id: deviceId() });
        const count = badge && badge.getLinkedRecord('badge_count');
        if (count) count.setValue(0, 'total_count');
      });
      return true;
    } catch { return false; }
  }
  document.addEventListener('igt-inbox-seen', () => {
    const post = fn(mod('PolarisAPIPostInboxSeenData'), 'postInboxSeenData');
    if (!post) { reply('none'); return; }
    let p;
    try { p = Promise.resolve(post()); } catch { reply('fail'); return; }
    p.then(() => { zero(); reply('ok'); }, () => reply('fail'));
  });
  document.addEventListener('igt-inbox-zero', () => { zero(); });
})();
