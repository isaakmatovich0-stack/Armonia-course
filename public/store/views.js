(() => {
  // One count per page load, no cookies or client identifiers; opt out of prerender and DNT/GPC.
  if (window.top !== window.self || navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true) return;
  let sent = false;
  const record = () => {
    if (sent || document.visibilityState !== 'visible') return;
    sent = true;
    fetch('/api/store/view', { method: 'POST', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body: '' }).catch(() => {});
  };
  document.addEventListener('visibilitychange', record);
  record();
})();
