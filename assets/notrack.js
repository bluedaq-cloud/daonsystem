// 우리 쪽 테스트 접속을 접속 통계(네이버 애널리틱스, 하루 접속 수)에서 빼기
// - localhost(개발 PC 미리 보기)는 항상 제외
// - 홈페이지 주소 뒤에 ?daon-test=on 을 붙여 한 번 열면 그 브라우저는 계속 제외, ?daon-test=off 로 해제
// 네이버 스크립트와 hit.js 보다 먼저 불러와야 한다.
(function () {
  var skip = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  try {
    var m = /[?&]daon-test=(on|off)(&|$)/.exec(location.search);
    if (m && m[1] === 'on') localStorage.setItem('daon.notrack', '1');
    if (m && m[1] === 'off') localStorage.removeItem('daon.notrack');
    if (localStorage.getItem('daon.notrack') === '1') skip = true;
    if (m) alert(m[1] === 'on' ? '이 브라우저의 접속은 이제 통계에서 빠집니다.' : '이 브라우저의 접속을 다시 통계에 셉니다.');
  } catch (e) {}
  window.daonNoTrack = skip;
})();
