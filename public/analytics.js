(() => {
  // Counts visible page loads, not people. Do not send URLs, referrers or IDs.
  const allowed = () => window.top === window.self && navigator.doNotTrack !== '1' && window.doNotTrack !== '1' && navigator.globalPrivacyControl !== true;
  if (!allowed()) return;
  const path = window.location.pathname;
  const section = path === '/' || path === '/index.html' ? 'home' : path.startsWith('/course/') || path === '/course' ? 'course' : path.startsWith('/store/') || path === '/store' ? 'store' : path.startsWith('/transcription/') || path === '/transcription' || path.startsWith('/transcriptions/') || path === '/transcriptions' ? 'transcription' : 'other';
  const whenVisible = action => {
    let sent = false;
    const send = () => { if (sent || document.visibilityState !== 'visible' || !allowed()) return; sent = true; document.removeEventListener('visibilitychange',send); action(); };
    document.addEventListener('visibilitychange',send); send();
  };
  whenVisible(() => fetch('/api/analytics-view', {method:'POST',credentials:'omit',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify({section})}).catch(() => {}));
  window.armoniaRecordLessonView = (lessonId, token) => {
    if (typeof token !== 'string' || !token || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(lessonId)) return;
    whenVisible(() => fetch('/api/analytics-lesson', {method:'POST',credentials:'omit',keepalive:true,headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({lessonId})}).catch(() => {}));
  };
})();
