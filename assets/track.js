// 구글 광고 측정 이벤트 (구글 태그 GTM-NT7K8H3T 로 보낸다). 측정이 실패해도 페이지 동작은 막지 않는다.
// 보내는 것: 이벤트 이름과 고른 항목(관심 분야·업종, 가상 매장 종류)뿐. 이름·연락처·문의 내용·계산기 숫자는 보내지 않는다.
// - generate_lead: 문의 접수 성공 (inquiry.js 가 부름)   - phone_click: 전화 링크 클릭
// - roi_calculate: 계산기 숫자를 바꾸고 1.5초 멈췄을 때, 화면을 열 때마다 한 번   - demo_view: 가상 매장 보기 클릭
(function () {
  function track(name, params) {
    try { if (typeof window.gtag === 'function') window.gtag('event', name, params || {}); } catch (e) {}
  }
  window.daonTrack = track;

  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('a[href],button[id]') : null;
    if (!t) return;
    var href = t.getAttribute('href') || '', m;
    if (/^tel:/i.test(href)) track('phone_click');
    else if ((m = /#demo-([a-z-]+)$/.exec(href))) track('demo_view', { demo: m[1] });
    // 클과장 첫 화면의 미리 보기 버튼. #demo- 링크로 들어오면 app.js 가 버튼을 대신 누르므로 사람이 누른 것만 센다.
    else if (e.isTrusted && /^demo(-mkt|-margin)?$/.test(t.id)) {
      var k = document.querySelector('input[name=demo-type]:checked');
      track('demo_view', { demo: (k ? k.value : 'food') + t.id.slice(4) });
    }
  }, true);

  if (document.getElementById('storeCount') && document.getElementById('monthlySaving')) {
    var timer, done = false;
    var touched = function () {
      if (done) return;
      clearTimeout(timer);
      timer = setTimeout(function () { done = true; track('roi_calculate'); }, 1500);
    };
    document.addEventListener('input', touched);
    document.querySelectorAll('.quick button').forEach(function (b) { b.addEventListener('click', touched); });
  }
})();
