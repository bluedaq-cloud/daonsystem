// 홈페이지 하루 접속 수 세기 (다온시스템 서버, 클과장 매일 점검 보고용)
// 보내는 것: 페이지 이름, 오늘 첫 방문인지, 이번 창의 첫 페이지인지, 유입처 갈래(naver/google/daum/direct/other)뿐.
// 주소·검색어·쿠키·입력값은 보내지 않는다.
(function () {
  if (!/(^|\.)daonsysteminc\.com$/.test(location.hostname)) return;
  if (window.daonNoTrack) return; // 우리 쪽 테스트 접속 제외 (notrack.js)
  var me = document.currentScript, p = me && me.getAttribute('data-page');
  if (!p) return;
  var b = { p: p };
  var today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  try { if (localStorage.getItem('daon.visit') !== today) { localStorage.setItem('daon.visit', today); b.u = 1; } } catch (e) {}
  try {
    if (!sessionStorage.getItem('daon.session')) {
      sessionStorage.setItem('daon.session', '1');
      b.s = 1;
      var h = '';
      try { h = new URL(document.referrer).hostname; } catch (e) {}
      b.r = !h || /daonsysteminc\.com$/.test(h) ? 'direct'
        : /naver\./.test(h) ? 'naver'
        : /google\./.test(h) ? 'google'
        : /daum\.|kakao\./.test(h) ? 'daum' : 'other';
    }
  } catch (e) {}
  var url = 'https://c2rkstvw75.execute-api.ap-southeast-2.amazonaws.com/hit', data = JSON.stringify(b);
  try {
    if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([data], { type: 'text/plain' }))) return;
  } catch (e) {}
  try { fetch(url, { method: 'POST', body: data, mode: 'no-cors', keepalive: true }); } catch (e) {}
})();
