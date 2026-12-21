// 들어온 길 기록: 어느 광고·사이트에서 왔는지와 처음 본 화면을 이 브라우저 탭 안에만 적어 둔다.
// 손님이 문의 보내기를 눌렀을 때만 문의 내용과 함께 담당자 메일로 간다. 광고 클릭 번호(gclid 등)와 전체 주소는 적지 않는다.
(function () {
  var K = 'daon-src', PAGES = { 'roi-calculator.html': 'ROI 계산기', 'ai-assistant.html': '클과장 소개', 'franchise-food.html': '외식 본사 안내', 'franchise-unmanned.html': '무인소매 본사 안내', 'privacy.html': '개인정보처리방침' };
  function page(path) { return /\/ai\/(index\.html)?$/.test(path) ? '클과장' : PAGES[path.split('/').pop()] || '메인'; }
  function cut(v) { return String(v || '').replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim().slice(0, 40); }
  function read() { try { return JSON.parse(sessionStorage.getItem(K) || 'null'); } catch (e) { return null; } }
  try {
    var q = new URLSearchParams(location.search), host = '';
    try { host = new URL(document.referrer).hostname; } catch (e) {}
    var own = host === location.hostname || /(^|\.)daonsysteminc\.com$/.test(host);
    var google = q.has('gclid') || q.has('gbraid') || q.has('wbraid'), naver = q.has('n_media') || q.has('NaPm'), utm = cut(q.get('utm_source'));
    var ad = google || naver || utm;
    if (ad || !read()) {
      var from = google ? '구글 광고' : naver ? '네이버 광고' : utm ? utm + (q.get('utm_medium') ? '/' + cut(q.get('utm_medium')) : '')
        : !host || own ? '직접 방문' : /(^|\.)google\./.test(host) ? '구글 검색' : /(^|\.)naver\.com$/.test(host) ? '네이버'
        : /(^|\.)(daum\.net|kakao\.com)$/.test(host) ? '다음·카카오' : cut(host);
      var more = [];
      if (q.get('utm_campaign')) more.push('캠페인: ' + cut(q.get('utm_campaign')));
      if (q.get('utm_term')) more.push('검색어: ' + cut(q.get('utm_term')));
      if (q.get('utm_content')) more.push('소재: ' + cut(q.get('utm_content')));
      sessionStorage.setItem(K, JSON.stringify({ from: from + (more.length ? ' (' + more.join(', ') + ')' : ''), first: page(location.pathname) }));
    }
  } catch (e) {}
  // 문의 폼이 보낼 때 부른다. 예: "구글 광고 (캠페인: hq) / 처음 본 화면: ROI 계산기 / 문의 직전 화면: 클과장 소개"
  window.daonSource = function () {
    var s = read(), out = s && s.from ? [s.from, '처음 본 화면: ' + s.first] : [];
    try { var r = new URL(document.referrer); if (r.origin === location.origin && page(r.pathname) !== '메인') out.push('문의 직전 화면: ' + page(r.pathname)); } catch (e) {}
    return out.join(' / ').slice(0, 300);
  };
})();
