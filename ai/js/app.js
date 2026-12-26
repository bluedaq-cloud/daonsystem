// 화면 흐름 — 로그인/가입 → [서비스 1] 자료 올리기 → 설정 → 리포트 요청
//                         → [서비스 2] 리포트가 넘긴 홍보 기회 → 게시글 초안 (리포트를 받아야 열림)
//                         → [서비스 3] 남는 돈 리포트: 매장·포장·배달별 (주문채널·전달방식 자료가 있으면 열림)
// 가입 정보·올린 자료는 이 브라우저(localStorage)에 저장한다.
// 서버 보관(js/server.js)은 SERVER_URL이 있을 때만: 리포트를 만들 때 매출 통계와 예측 결과를 보낸다(엑셀 원본·매장명·연락처·아이디·비밀번호 제외).

import './migrate.js?v=20261214a';
import { loadFiles } from './adapters.js?v=20261218a';
import { analyze } from './analysis.js?v=20261226b';
import { renderReport } from './report.js?v=20261226b';
import { DEFAULT_VACATIONS } from './calendar.js?v=20261210d';
import { demoTables, DEMO_STORES } from './demo.js?v=20261226b';
import { loadWeather, stationOf } from './region.js?v=20261226b';
import { buildHandoff, buildHandoffMonthly, makeDraft, actionOptions, CHANNELS } from './marketing.js?v=20261218a';
import { canMonthly, analyzeMonthly, renderMonthly } from './monthly.js?v=20261226b';
import { mergeData, slimData, monthCoverage, dataWarnings, dataGuide, FORMATS } from './store.js?v=20261218a';
import { calcMargin, calcRetail, marginLine, renderMargin, mountMargin } from './margin.js?v=20261226b';
import { serverOn, registerStore, buildPayload, sendPayload, retryOutbox, lastSent, hasOutbox } from './server.js?v=20261226b';

if (serverOn()) document.body.classList.add('srv');

// 시범 참여 코드(가입할 때만, 예전 계정은 첫 로그인 때 한 번)의 SHA-256 값.
// 시범사업기간에는 임시코드 'daon'을 가입 화면에 공개한다(2026-12-11 대표 결정). 바꾸면 서버 스택의 TrialCodeHash도 같이 바꾼다.
const PW_HASH = 'f7319652b08efe63884dc50af70dbbb30da5fc6798ceeae2ff0c5dd63a1c982e';
const K = { users: 'aisb.users', session: 'aisb.session', data: (id) => `aisb.data.${id}`,
  handoff: (id) => `aisb.handoff.${id}`, post: (id) => `aisb.post.${id}`, costs: (id) => `aisb.costs.${id}` };
const loadJSON = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const users = () => JSON.parse(localStorage.getItem(K.users) || '[]');
const saveUsers = (u) => localStorage.setItem(K.users, JSON.stringify(u));
const current = () => users().find((u) => u.id === sessionStorage.getItem(K.session)) || null;
const KIND = { daily: '일자별 매출', weekdaySummary: '요일별 매출', hourlySummary: '시간별 매출', monthly: '월별 매출', products: '상품 판매량', categories: '분류별 매출', hourlyProducts: '시간별 상품매출', channels: '주문채널', unknown: '알 수 없음', error: '열기 실패' };

// 개인 비밀번호: 소금(무작위) + PBKDF2-SHA256 15만 번. 원래 비밀번호는 저장하지 않는다.
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function pbkdf2(pw, saltHex, iter) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
async function makePw(pw) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16))), iter = 150000;
  return { salt, iter, hash: await pbkdf2(pw, salt, iter) };
}
const checkPw = async (u, pw) => !!u.pw && (await pbkdf2(pw, u.pw.salt, u.pw.iter)) === u.pw.hash;
const pwProblem = (pw, pw2) => (pw.length < 8 ? '비밀번호는 8자 이상으로 정해 주세요.' : pw !== pw2 ? '비밀번호 확인이 다릅니다.' : '');

async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function show(view) {
  for (const v of document.querySelectorAll('[data-view]')) v.hidden = v.dataset.view !== view;
  window.scrollTo(0, 0);
}

function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = bad ? 'toast bad' : 'toast'; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 3500);
}

// ── 가입 ─────────────────────────────────────────────
// 아이디: 매장이 직접 정한다. 영문 소문자로 시작, 영문 소문자·숫자·. _ - 로 8~20자 (대문자는 소문자로 바꿔 받음)
const ID_RE = /^[a-z][a-z0-9._-]{7,19}$/;
const idProblem = (id) => (id.length < 8 ? '아이디는 8자 이상으로 정해 주세요.' : id.length > 20 ? '아이디는 20자까지 쓸 수 있습니다.'
  : !ID_RE.test(id) ? '아이디는 영문 소문자로 시작하고, 영문·숫자·. _ - 만 쓸 수 있습니다.'
  : users().some((u) => u.id === id) ? '이 브라우저에 이미 있는 아이디입니다. 다른 아이디를 정해 주세요.' : '');

// 매장 구분: food(외식) / retail(소매). 예전 계정은 업종 글자로 짐작한다.
const RETAIL_RE = /편의|마트|슈퍼|무인|소매|반찬|정육|과일|청과|문구|잡화|약국|화장품|생활용품|밀키트|아이스크림/;
const typeOf = (u) => u?.storeType || (RETAIL_RE.test(u?.industry || '') ? 'retail' : 'food');
const TYPE_LABEL = { food: '외식 매장', retail: '소매 매장' };

// 아이디 사용 가능 확인 — 통과한 아이디를 기억하고, 칸을 고치면 다시 확인하게 한다
let idOk = '';
function showIdCheck() {
  const inp = $('#su-id'), msg = $('#id-msg');
  const id = inp.value.trim().toLowerCase();
  if (inp.value !== id) inp.value = id;
  const bad = id ? idProblem(id) : '아이디를 적어 주세요.';
  msg.textContent = bad ? `✗ ${bad}` : `✓ ${id} — 사용할 수 있는 아이디입니다.`;
  msg.className = `id-msg small ${bad ? 'bad' : 'ok'}`;
  idOk = bad ? '' : id;
  return !bad;
}
$('#id-check').addEventListener('click', showIdCheck);
$('#su-id').addEventListener('input', () => { idOk = ''; const m = $('#id-msg'); m.textContent = ''; m.className = 'id-msg small'; });
$('#su-id').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); showIdCheck(); } });

// 적은 지역으로 어느 관측지점 날씨를 쓰게 되는지 바로 알려 준다 (소매 매장)
const showStation = () => {
  const v = $('#su-region').value.trim(), at = stationOf(v), retail = $('#signup-form [name=storeType]:checked').value === 'retail';
  $('#region-msg').textContent = !v ? '' : !at ? '시·도와 시·군·구를 함께 적어 주세요. 예: 충남 천안시' : retail ? `지난 매출은 기상청 ${at.name} 관측지점 날씨와 함께 분석합니다.` : '';
};
$('#su-region').addEventListener('input', showStation);
$('#signup-form').addEventListener('change', showStation);

$('#signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  // 시범 참여 코드(공통)는 가입할 때만 확인하고, 로그인은 각자 정한 비밀번호로 한다
  if ((await sha256(String(fd.get('code') || ''))) !== PW_HASH) { toast('시범 참여 코드가 맞지 않습니다.', true); return; }
  const id = String(fd.get('id') || '').trim().toLowerCase();
  if (idOk !== id) { toast("아이디 옆 '사용 가능 확인'을 눌러 주세요.", true); $('#su-id').focus(); return; }
  const badId = idProblem(id);   // 확인한 뒤 다른 탭에서 같은 아이디로 가입했을 수 있어 한 번 더
  if (badId) { idOk = ''; showIdCheck(); toast(badId, true); return; }
  const pw = String(fd.get('pw') || ''), bad = pwProblem(pw, String(fd.get('pw2') || ''));
  if (bad) { toast(bad, true); return; }
  if (pw.toLowerCase() === id) { toast('비밀번호를 아이디와 다르게 정해 주세요.', true); return; }
  // 연락처·주소는 받지 않는다. 매장명·업종·지역은 필수이고 이 브라우저에 저장된다(서버에는 업종과 시·도만).
  const f = Object.fromEntries(['name', 'industry', 'region'].map((k) => [k, String(fd.get(k) || '').trim()]));
  for (const [k, label] of [['name', '매장명을'], ['industry', '세부 업종을'], ['region', '지역을']]) if (!f[k]) { toast(`${label} 적어 주세요.`, true); e.target.elements[k].focus(); return; }
  const storeType = fd.get('storeType') === 'retail' ? 'retail' : 'food';
  // 서버 보관을 켠 경우: 자료 보관 동의(필수) → 서버가 시범 참여 코드를 확인하고 매장 번호를 준다
  let server = null;
  if (serverOn()) {
    if (!fd.has('agree')) { toast('시범 참여 조건(자료 보관)에 동의해 주세요.', true); return; }
    const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true;
    const r = await registerStore({ code: String(fd.get('code') || ''), storeType, industry: f.industry, region: f.region });
    btn.disabled = false;
    if (!r.ok) { toast(r.reason === 'code' ? '시범 참여 코드가 맞지 않습니다.' : '서버에 연결하지 못했습니다. 인터넷 연결을 확인하고 잠시 뒤 다시 가입해 주세요.', true); return; }
    server = r.server;
  }
  const u = { id, ...f, storeType, createdAt: new Date().toISOString(),
    settings: { vacations: DEFAULT_VACATIONS, useVacation: true, extraHolidays: [], removedHolidays: [] }, pw: await makePw(pw), ...(server ? { server, agreedAt: server.at } : {}) };
  saveUsers([...users(), u]);
  e.target.reset(); idOk = ''; $('#id-msg').textContent = ''; $('#id-msg').className = 'id-msg small'; $('#region-msg').textContent = '';
  $('#issued').innerHTML = `<b>${id}</b> 아이디로 가입했습니다(${TYPE_LABEL[u.storeType]}). 방금 정한 <b>내 비밀번호</b>로 로그인하세요.`;
  $('#issued').hidden = false;
  $('#login-form [name=id]').value = id;
  $('#login-form').scrollIntoView({ behavior: 'smooth', block: 'start' });   // 휴대폰에서는 로그인 칸이 위에 있다
  $('#login-form [name=pw]').focus({ preventScroll: true });
  toast(`${id} 아이디로 가입했습니다. 이제 로그인하세요.`);
});

// ── 로그인 ───────────────────────────────────────────
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const id = String(fd.get('id') || '').trim().toLowerCase();
  const pw = String(fd.get('pw') || '');
  const u = users().find((x) => x.id === id);
  if (!u) { toast('이 브라우저에 가입된 아이디가 아닙니다. 먼저 가입해 주세요.', true); return; }
  if (!u.pw) {
    // 예전 계정(공통 비밀번호로 만든 것): 공통 비밀번호를 한 번 확인하고 내 비밀번호를 정하게 한다
    if ((await sha256(pw)) !== PW_HASH) { toast('아이디 또는 비밀번호가 맞지 않습니다.', true); return; }
    e.target.reset();
    const f = $('#setpw-form'); f.dataset.id = id; f.querySelector('.setpw-id').textContent = id; f.hidden = false;
    f.scrollIntoView({ behavior: 'smooth', block: 'start' }); f.elements.pw.focus({ preventScroll: true });
    return;
  }
  if (!(await checkPw(u, pw))) { toast('아이디 또는 비밀번호가 맞지 않습니다.', true); return; }
  sessionStorage.setItem(K.session, id);
  e.target.reset();
  openHome();
});

$('#setpw-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, id = f.dataset.id;
  const pw = f.elements.pw.value, bad = pwProblem(pw, f.elements.pw2.value);
  if (bad) { toast(bad, true); return; }
  const list = users(), u = list.find((x) => x.id === id);
  if (!u || u.pw) { f.hidden = true; return; }
  u.pw = await makePw(pw);
  saveUsers(list);
  f.reset(); f.hidden = true;
  sessionStorage.setItem(K.session, id);
  toast('내 비밀번호를 정했습니다. 다음부터 이 비밀번호로 로그인하세요.');
  openHome();
});

$('#logout').addEventListener('click', () => { sessionStorage.removeItem(K.session); show('login'); });

// ── 홈: 자료 · 설정 · 리포트 ─────────────────────────
// 자료는 달별로 쌓는다: 새 달은 더하고, 같은 달·같은 종류는 바꾼다 (store.js)
function loadData(id) { try { return slimData(JSON.parse(localStorage.getItem(K.data(id)) || 'null')); } catch { return null; } }
function saveData(id, d) {
  try { localStorage.setItem(K.data(id), JSON.stringify(d)); return true; }
  catch { toast('브라우저 저장 공간이 부족합니다. 이번 화면에서는 쓸 수 있지만 다음에 다시 올려야 합니다.', true); return false; }
}

let session = { tables: null, checks: [], fileInfo: [] };
let pendingBatch = null;   // 몇 월 자료인지 물어보는 중인 파일들 (저장하지 않음)

function openHome() {
  const u = current();
  if (!u) { show('login'); return; }
  $('#who').textContent = `${u.name || '이름 없는 매장'} · ${u.id}`;
  const place = u.region || u.address || '';
  $('#store-info').innerHTML = `<b>${esc(u.name || '(매장명 없음)')}</b> · ${TYPE_LABEL[typeOf(u)]}${u.industry ? `(${esc(u.industry)})` : ''}${place ? ` · ${esc(place)}` : ''}`;
  for (const r of document.querySelectorAll('input[name=homeType]')) r.checked = r.value === typeOf(u);
  const saved = loadData(u.id);
  session = saved || { tables: null, checks: [], fileInfo: [] };
  pendingBatch = null;
  renderFiles();
  renderSettings(u);
  renderSvc2();
  renderSvc3();
  renderServer();
  show('home');
  if (serverOn() && u.server && hasOutbox(u.id)) retryOutbox(u.id).then(renderServer);
}

// ── 서버 보관 상태 ───────────────────────────────────
const dt = (iso) => new Date(iso).toLocaleString('ko-KR', { year: '2-digit', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function renderServer() {
  const box = $('#srv-box'), u = current();
  if (!box || !u || !serverOn()) return;
  if (!u.server) {
    // 서버를 붙이기 전에 가입한 계정: 시범 참여 코드와 동의를 한 번 받아 매장 번호를 받는다
    box.innerHTML = `<p><b>서버 연결이 필요합니다.</b> 이 계정은 서버 보관을 시작하기 전에 가입했습니다. 시범 참여 조건(자료 보관)에 동의하고 시범 참여 코드를 한 번 넣어 주세요. <small>(시범사업기간 임시코드 : daon)</small></p>
      <label class="check"><input type="checkbox" id="srv-agree"> <span><b>(필수)</b> 리포트를 만들 때 매출 통계와 예측 결과를 다온시스템 서버(AWS 시드니(호주))에 보관하는 데 동의합니다. 엑셀 원본·매장명·연락처·아이디·비밀번호는 보내지 않습니다.</span></label>
      <div class="row"><input id="srv-code" type="text" autocomplete="off" placeholder="시범 참여 코드"><button type="button" id="srv-connect" class="secondary">서버 연결</button></div>`;
    $('#srv-connect').addEventListener('click', async () => {
      if (!$('#srv-agree').checked) { toast('자료 보관에 동의해 주세요.', true); return; }
      const r = await registerStore({ code: $('#srv-code').value, storeType: typeOf(u), industry: u.industry, region: u.region });
      if (!r.ok) { toast(r.reason === 'code' ? '시범 참여 코드가 맞지 않습니다.' : '서버에 연결하지 못했습니다. 잠시 뒤 다시 눌러 주세요.', true); return; }
      const all = users(), me = all.find((x) => x.id === u.id); me.server = r.server; me.agreedAt = r.server.at; saveUsers(all);
      toast('서버에 연결했습니다. 다음 리포트부터 매출 통계와 예측 결과를 보관합니다.');
      renderServer();
    });
    return;
  }
  const last = lastSent(u.id);
  box.innerHTML = `<p>☁️ <b>서버 보관</b>: ${last ? `마지막으로 ${dt(last.sentAt)}에 보냈습니다(약 ${last.kb}KB).` : '리포트를 요청하면 매출 통계와 예측 결과를 보냅니다.'}${hasOutbox(u.id) ? ' <span class="warn">보내지 못한 자료가 있어 다음에 다시 보냅니다.</span>' : ''}</p>
    ${last?.preview ? `<details><summary>보낸 내용 보기</summary><pre>${esc(last.preview)}</pre></details>` : ''}`;
}

const ML = (m) => (m.includes('~') ? m.split('~').map(ML).join('~') : `${m.slice(2, 4)}년 ${+m.slice(5)}월`);
const KSHORT = { daily: '일별', monthly: '월합계', products: '상품', hourly: '시간대', channels: '채널' };

// 자료 점검: 읽지 못한 파일(빼고 분석) · 꼭 필요한데 빠진 자료(콕 집어 다시 요청) · 있으면 좋은 자료
function guideHtml() {
  const u = current(), g = dataGuide(session, u ? typeOf(u) : 'food');
  const fmt = `<details class="formats"><summary>클과장이 읽는 표 모양 보기 (다른 POS 자료일 때)</summary>
      <p class="small muted">엑셀(.xlsx·.xls)·CSV 모두 됩니다. 제목 줄(첫 줄)의 칸 이름이 아래와 비슷하면 어느 POS 자료든 읽습니다. 칸 이름이 다르면 엑셀에서 제목 줄만 고쳐 올려 주세요.</p>
      ${'<table class="small"><tr><th>자료</th><th>필요한 칸</th><th>쓰는 곳</th></tr>' + FORMATS.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('') + '</table>'}
    </details>`;
  const parts = [];
  if (g.skipped.length) parts.push(`<div class="warn guide-box"><b>⚠ 분석하지 못한 파일 ${g.skipped.length}개</b> — 이 파일은 빼고, 읽은 자료로만 분석합니다.
    <ul>${g.skipped.map((s) => `<li><b>${esc(s.name)}</b>: ${esc(s.why)}</li>`).join('')}</ul></div>`);
  const need1 = g.need.filter((n) => n.svc === 1), need3 = g.need.filter((n) => n.svc === 3);
  if (need1.length) parts.push(`<div class="warn guide-box"><b>📌 다시 올려 주세요</b><ul>${need1.map((n) => `<li><b>${esc(n.what)}</b> — ${esc(n.ask)}</li>`).join('')}</ul></div>`);
  if (need3.length && session.tables) parts.push(`<p class="small muted">${need3.map((n) => esc(n.ask)).join(' ')}</p>`);
  if (g.skipped.length || need1.length) parts.push(fmt);
  return parts.join('');
}

function renderFiles() {
  const { tables, checks, fileInfo } = session;
  const box = $('#files');
  const ask = pendingBatch ? monthAskHtml() : '';
  if (!tables || !tables.daily.length && !tables.products.length && !(tables.categories || []).length && !(tables.monthly || []).length) {
    box.innerHTML = ask + (pendingBatch ? '' : (fileInfo || []).length ? guideHtml() : '<p class="muted">아직 올린 자료가 없습니다.</p>');
    $('#request').disabled = true; wireMonthAsk(); return;
  }
  const cov = monthCoverage(session);
  const bad = checks.filter((c) => !c.ok);
  const mixed = dataWarnings(session);
  box.innerHTML = `${ask}
    ${guideHtml()}
    ${mixed.map((w) => `<p class="warn mixed">⚠ ${esc(w)}</p>`).join('')}
    <div class="months">${cov.map((c) => `<div class="mon"><b>${ML(c.month)}</b>${c.days ? `<small>${c.days}일</small>` : ''}<span>${[c.kinds.has('monthly') && !c.kinds.has('daily') ? 'monthly' : 'daily', 'products', 'hourly', 'channels'].map((k) => `<i class="${c.kinds.has(k) ? 'on' : ''}">${KSHORT[k]}</i>`).join('')}</span></div>`).join('')}</div>
    <div class="filestat">
      ${tables.daily.length || !(tables.monthly || []).length ? `<div><b>${tables.daily.length}</b>일치 일별 매출</div>` : `<div><b>${tables.monthly.length}</b>개월 월 합계</div>`}
      <div><b>${new Set(tables.products.map((p) => p.product)).size}</b>개 상품</div>
      <div><b>${fileInfo.length}</b>개 파일</div>
      <div class="${bad.length ? 'warn' : 'ok'}">${checks.length ? `검산 <b>${checks.length - bad.length}/${checks.length}</b> 일치` : '검산 항목 없음'}</div>
    </div>
    <details ${bad.length ? 'open' : ''}><summary>파일별 결과 보기</summary>
      <ul class="filelist">${fileInfo.map((f) => `<li><span class="tag ${f.note ? 'warn' : ''}">${KIND[f.kind] || f.kind}</span> ${f.periods?.length ? `<small>${f.periods.map(ML).join('·')}</small> ` : ''}${esc(f.name)}${f.note ? ` — <em>${esc(f.note)}</em>` : ''}</li>`).join('')}</ul>
      ${bad.length ? `<p class="warn">확인 필요: ${bad.map((c) => esc(c.msg)).join(' / ')}</p>` : ''}
    </details>`;
  // 일별 4주 이상 → 일 단위 리포트, 아니면 월 합계 3개월 이상 → 월 단위 리포트
  const monthlyOk = tables.daily.length < 28 && canMonthly(tables);
  $('#request').disabled = tables.daily.length < 28 && !monthlyOk;
  if (monthlyOk) box.insertAdjacentHTML('beforeend', '<p class="muted small">일별 매출 없이 월 합계로 <b>월 단위 리포트</b>를 만듭니다. 일자별 매출 파일을 함께 올리면 요일·휴일 효과와 날짜별 예측이 더해집니다.</p>');
  wireMonthAsk();
}

// 파일 이름에 '몇 월'이 없고 함께 올린 일별 자료로도 알 수 없을 때 — 한 번만 물어본다
function monthAskHtml() {
  const { res } = pendingBatch;
  const known = monthCoverage(session).map((c) => c.month);
  // POS 파일 이름 끝의 내려받은 날짜(_20260405)가 있으면 그 전달을 먼저 제안 — 월말 마감 뒤에 내려받기 때문
  const dl = res.undated.map((f) => f.match(/(20\d\d)(\d\d)\d\d/)).find(Boolean);
  const guess = dl ? new Date(Date.UTC(+dl[1], +dl[2] - 2, 1)).toISOString().slice(0, 7) : null;
  const base = res.months.at(-1) || guess || known.at(-1) || new Date().toISOString().slice(0, 7);
  const opts = new Set([...res.months, ...known]);
  for (let i = -12; i <= 1; i++) { const [y, m] = base.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + i, 1)); opts.add(d.toISOString().slice(0, 7)); }
  const list = [...opts].sort().reverse();
  return `<div class="month-ask">
    <b>이 파일들은 몇 월 자료인가요?</b>
    <p>${pendingBatch.res.undated.map(esc).join(', ')}</p>
    <p class="small muted">파일 이름에 달이 없어서 한 번만 여쭙니다. 일별 자료와 함께 한 달치씩 올리면 묻지 않습니다.</p>
    <div class="row"><select id="ask-month">${list.map((m) => `<option value="${m}" ${m === base ? 'selected' : ''}>${ML(m)}</option>`).join('')}</select>
    <button type="button" id="ask-ok">이 달로 올리기</button><button type="button" id="ask-cancel" class="ghost">취소</button></div>
  </div>`;
}
function wireMonthAsk() {
  if (!pendingBatch) return;
  $('#ask-ok').addEventListener('click', async () => {
    const month = $('#ask-month').value;
    const res = await loadFiles(pendingBatch.files, { month, known: monthCoverage(session).map((c) => c.month) });
    pendingBatch = null;
    commitBatch(res);
  });
  $('#ask-cancel').addEventListener('click', () => { pendingBatch = null; renderFiles(); toast('올리기를 취소했습니다.'); });
}

function commitBatch(res) {
  const before = new Map(monthCoverage(session).map((c) => [c.month, c.kinds]));
  const incoming = monthCoverage({ tables: { daily: [], products: [], hourly: [], channels: [], ...res.tables } });
  session = mergeData(session.tables ? session : null, res);
  saveData(current().id, session);
  renderFiles();
  renderSvc2();
  renderSvc3();
  // 달마다 무엇이 새로 들어왔고 무엇이 바뀌었는지 한 줄로 — 같은 내용은 '26년 2월·3월·4월'처럼 묶는다
  const kl = (ks) => [...ks].map((k) => KSHORT[k]).join('·');
  // 이어진 달이 3개 이상이면 '22년 1월~12월'처럼 줄인다
  const nextM = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; };
  const MLs = (ms) => {
    const runs = [];
    for (const m of ms) { const r = runs.at(-1); if (r && nextM(r.at(-1)) === m) r.push(m); else runs.push([m]); }
    let prevY = null;
    return runs.map((r) => {
      const lab = (m) => { const s = m.slice(0, 4) === prevY ? `${+m.slice(5)}월` : ML(m); prevY = m.slice(0, 4); return s; };
      return r.length >= 3 ? `${lab(r[0])}~${lab(r.at(-1))}` : r.map(lab).join('·');
    }).join('·');
  };
  const groups = new Map();   // 문구 → [달]
  const put = (key, m) => (groups.get(key) || groups.set(key, []).get(key)).push(m);
  for (const { month, kinds } of incoming) {
    const had = before.get(month);
    if (!had) { put('|더했습니다', month); continue; }
    const add = [...kinds].filter((k) => !had.has(k)), same = [...kinds].filter((k) => had.has(k));
    if (add.length) put(`에 ${kl(add)}|더했습니다`, month);
    if (same.length) put(` ${kl(same)}|새 파일로 바꿨습니다`, month);
  }
  const msg = [...groups].map(([key, ms]) => { const [mid, verb] = key.split('|'); return `${MLs(ms)}${mid} 자료를 ${verb}`; }).join(' · ');
  toast(msg || '파일을 읽었습니다.');
}

async function handleFiles(list) {
  if (!current()) return;   // 로그인한 점주만 자료를 쌓는다
  const files = [];
  for (const f of list) {
    if (!/\.(xlsx|xls|csv|txt|tsv|html?)$/i.test(f.name)) { toast(`${f.name}: 엑셀(.xlsx·.xls)이나 CSV 파일이 아니라 읽지 못했습니다. POS에서 엑셀 또는 CSV로 내려받아 올려 주세요.`, true); continue; }
    // 글자 방식(UTF-8·EUC-KR)은 읽는 쪽에서 알아서 판단하므로 바이트 그대로 넘긴다
    files.push({ name: f.name, data: await f.arrayBuffer() });
  }
  if (!files.length) return;
  $('#files').insertAdjacentHTML('afterbegin', '<p class="muted">읽는 중…</p>');
  const res = await loadFiles(files, { known: monthCoverage(session).map((c) => c.month) });
  if (res.undated.length) { pendingBatch = { files, res }; renderFiles(); $('#files').scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  commitBatch(res);
}

const drop = $('#drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); handleFiles([...e.dataTransfer.files]); });
// 파일 목록을 먼저 복사한다 — 입력 칸을 비우면 원래 목록도 비어 첫 파일만 읽히던 문제
$('#file-input').addEventListener('change', (e) => { const list = [...e.target.files]; e.target.value = ''; handleFiles(list); });
$('#clear-data').addEventListener('click', () => {
  if (!confirm('이 브라우저에 저장된 매출 자료를 지울까요? (가입 정보는 남습니다)')) return;
  localStorage.removeItem(K.data(current().id)); session = { tables: null, checks: [], fileInfo: [] }; pendingBatch = null; renderFiles(); renderSvc3();
});

// 매장 구분 바꾸기 — 다음 리포트부터 할 일·보충 기준이 달라진다
for (const r of document.querySelectorAll('input[name=homeType]')) r.addEventListener('change', () => {
  const all = users(); const u = all.find((x) => x.id === current()?.id);
  if (!u || !r.checked) return;
  u.storeType = r.value; saveUsers(all);
  openHome();
  toast(`${TYPE_LABEL[r.value]}으로 바꿨습니다. 리포트를 다시 요청하면 반영됩니다.`);
});

// 설정: 방학·공휴일
function renderSettings(u) {
  const s = u.settings || {};
  const v = s.vacations || DEFAULT_VACATIONS;
  $('#use-vac').checked = s.useVacation !== false;
  $('#vac-rows').innerHTML = v.map((x, i) => `<div class="vac"><input name="vn${i}" value="${esc(x.name)}" aria-label="이름"><input name="vf${i}" value="${esc(x.from)}" placeholder="MM-DD" aria-label="시작"> ~ <input name="vt${i}" value="${esc(x.to)}" placeholder="MM-DD" aria-label="끝"></div>`).join('');
  $('#extra-hol').value = (s.extraHolidays || []).map((h) => `${h.date} ${h.name || ''}`.trim()).join('\n');
  $('#removed-hol').value = (s.removedHolidays || []).join('\n');
}

$('#settings-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const all = users(); const u = all.find((x) => x.id === current().id);
  const vacations = [];
  for (let i = 0; fd.has(`vn${i}`); i++) {
    const from = String(fd.get(`vf${i}`)).trim(), to = String(fd.get(`vt${i}`)).trim();
    if (/^\d{2}-\d{2}$/.test(from) && /^\d{2}-\d{2}$/.test(to)) vacations.push({ name: String(fd.get(`vn${i}`)).trim() || '방학', from, to });
  }
  const extra = String(fd.get('extra') || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [date, ...n] = l.split(/\s+/); return { date, name: n.join(' ') || '추가 휴일' }; }).filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h.date));
  const removed = String(fd.get('removed') || '').split('\n').map((l) => l.trim()).filter((l) => /^\d{4}-\d{2}-\d{2}$/.test(l));
  u.settings = { vacations, useVacation: fd.has('useVac'), extraHolidays: extra, removedHolidays: removed, vacationsSet: true };
  saveUsers(all);
  toast('설정을 저장했습니다.');
});

// ── 리포트 요청 ──────────────────────────────────────
function openReport(tables, store, checks, fileInfo, settings, { demo = false } = {}) {
  const monthly = (tables.daily || []).length < 28 && canMonthly(tables);
  const res = monthly ? analyzeMonthly(tables, { ...settings, storeType: store?.storeType }) : analyze(tables, { ...settings, storeType: store?.storeType });
  if (res.error) { toast(res.error, true); return null; }
  // 남는 돈은 분석 결과와 따로 계산한다 — 점주가 적은 비용이 서버로 가지 않게
  const m = (store?.storeType === 'retail' ? calcRetail : calcMargin)(tables, demo ? {} : costsOf(store.id));
  const ctx = { store, checks, fileInfo, demo, marginLine: m ? marginLine(m) : '' };
  $('#report-slot').innerHTML = monthly ? renderMonthly(res, ctx) : renderReport(res, ctx);
  $('#report-slot [data-go=margin]')?.addEventListener('click', (e) => { e.preventDefault(); openMargin(tables, store, fileInfo, { demo }); });
  $('#to-mkt').hidden = demo || !current();
  show('report');
  return res;
}

$('#request').addEventListener('click', () => {
  const u = current();
  const btn = $('#request');
  btn.disabled = true; btn.textContent = '클과장이 리포트를 만드는 중…';
  setTimeout(async () => {
    try {
      // 소매 매장은 가입 때 적은 지역의 지난 날씨를 함께 본다 (못 읽으면 날씨 항목만 빠진다)
      const weather = typeOf(u) === 'retail' ? await loadWeather(u.region) : null;
      const res = openReport({ ...session.tables, weather }, { ...u, storeType: typeOf(u), vacationsSet: u.settings?.vacationsSet }, session.checks, session.fileInfo, u.settings);
      if (res) {
        // 서비스 1 완료 → 홍보 기회를 서비스 2로 넘긴다
        const first = !loadJSON(K.handoff(u.id));
        const h = res.mode === 'monthly' ? buildHandoffMonthly(res, typeOf(u)) : buildHandoff(res, typeOf(u));
        if (h.ops.length) localStorage.setItem(K.handoff(u.id), JSON.stringify(h));
        toast(first ? '서비스 2 · AI 마케팅·홍보가 열렸습니다. 리포트 위의 버튼으로 이동하세요.' : '홍보 기회를 새 리포트 기준으로 바꿨습니다.');
        // 서버 보관: 리포트와 같은 자료로 만든 통계·예측 결과를 보낸다 (실패해도 리포트는 그대로)
        if (serverOn() && u.server) {
          const payload = buildPayload({ tables: session.tables, res, store: { ...u, storeType: typeOf(u) }, fileInfo: session.fileInfo, checks: session.checks });
          sendPayload(u.id, u.server, payload).then(renderServer).catch((err) => console.warn('서버 보관 실패', err));
        }
      }
    }
    catch (err) { console.error(err); toast('리포트를 만들지 못했습니다: ' + err.message, true); }
    btn.disabled = false; btn.textContent = '리포트 요청';
  }, 30);
});

// ── 서비스 3: AI 남는 돈 리포트 ─────────────────────
// 적은 비용은 이 브라우저에만 저장한다(서버로 보내지 않음). 가상 매장 미리 보기는 저장하지 않는다.
const costsOf = (id) => loadJSON(K.costs(id)) || {};
function openMargin(tables, store, fileInfo, { demo = false } = {}) {
  const costs = demo ? {} : costsOf(store.id);
  $('#margin-slot').innerHTML = renderMargin(tables, costs, { store, demo, warnings: demo ? [] : dataWarnings({ tables, fileInfo }) });
  mountMargin($('#margin-slot'), { tables, costs, retail: store.storeType === 'retail', save: demo ? null : (c) => { try { localStorage.setItem(K.costs(store.id), JSON.stringify(c)); } catch { toast('브라우저 저장 공간이 부족해 적은 비용을 저장하지 못했습니다.', true); } } });
  $('#margin-demo').hidden = !demo;
  show('margin');
}

function renderSvc3() {
  const u = current(), box = $('#svc3'), st = $('#svc3-state');
  const retail = typeOf(u) === 'retail', m = session.tables ? (retail ? calcRetail : calcMargin)(session.tables, costsOf(u.id)) : null;
  st.textContent = m ? '열림' : '자료 필요'; st.className = m ? 'tag ok' : 'tag';
  box.classList.toggle('locked', !m);
  if (!m) {
    box.innerHTML = retail
      ? '<p><b>상품별 또는 상품분류별 매출 파일을 올리면 열립니다.</b> 아이스크림·과자·음료로 나눠 카드수수료, 매입 원가, 분실·도난을 빼고 얼마가 남는지 보여 드립니다. 지금은 무인 아이스크림·과자 가게를 기준으로 계산합니다.</p><button disabled>남는 돈 리포트 보기</button>'
      : '<p><b>주문채널별 또는 전달방식별 매출 파일을 올리면 열립니다.</b> 매장·포장·배달로 나눠 앱·카드 비용과 재료비를 빼고 얼마가 남는지 보여 드립니다.</p><button disabled>남는 돈 리포트 보기</button>';
    return;
  }
  box.innerHTML = `<p>${marginLine(m)}</p>
    <p class="muted small">${m.assumed.size ? '우리 매장 비용을 적으면 더 정확해집니다. ' : ''}${retail ? '월세·전기료' : '월세·인건비'}는 빼지 않은 금액입니다.</p>
    <button type="button" id="open-margin">남는 돈 리포트 보기</button>`;
  $('#open-margin').addEventListener('click', () => openMargin(session.tables, { ...u, storeType: typeOf(u) }, session.fileInfo));
}
$('#demo-margin').addEventListener('click', () => { const t = demoType(); openMargin(demoTables(t), DEMO_STORES[t], [], { demo: true }); });
for (const id of ['#mg-back', '#mg-back2']) $(id).addEventListener('click', () => (current() ? openHome() : show('login')));
$('#mg-print').addEventListener('click', () => window.print());

const demoType = () => document.querySelector('input[name=demo-type]:checked')?.value === 'retail' ? 'retail' : 'food';
$('#demo').addEventListener('click', () => { const t = demoType(); openReport(demoTables(t), DEMO_STORES[t], [], [], {}, { demo: true }); });
// 첫 화면의 ①②③ 카드는 어디를 눌러도 미리 보기가 열린다 (홈페이지 메인의 카드처럼). 글자를 끌어 고르는 중이면 열지 않는다.
for (const c of document.querySelectorAll('.flow-card')) c.addEventListener('click', (e) => {
  if (!e.target.closest('button') && !String(getSelection())) c.querySelector('button').click();
});
$('#to-mkt').addEventListener('click', () => { openHome(); $('#svc2').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
for (const id of ['#back', '#back2']) $(id)?.addEventListener('click', () => (current() ? openHome() : show('login')));
$('#print').addEventListener('click', () => window.print());

// ── 서비스 2: AI 마케팅·홍보 ─────────────────────────
// 로그인한 매장(입력·초안을 저장)과 가상 매장 미리 보기(저장 안 함)가 같은 화면 코드를 쓴다.
const DEMO_MKT_SAMPLE = {
  food: { what: '아메리카노', benefit: '1+1', action: 'kiosk', channel: 'naver', tone: 'friendly' },
  retail: { what: '콘 아이스크림', benefit: '5개 이상 사면 500원 할인', action: 'self', channel: 'naver', tone: 'friendly' },
};

function renderSvc2() {
  const u = current();
  const h = loadJSON(K.handoff(u.id));
  const box = $('#svc2');
  const s1 = $('#svc1-state');
  s1.textContent = h ? `리포트 받음 · ${h.createdAt.slice(5, 10).replace('-', '/')}` : session.tables ? '자료 준비됨' : '자료 필요';
  s1.className = `tag ${h ? 'ok' : ''}`;
  const s2 = $('#svc2-state');
  if (!h || !h.ops?.length) {
    s2.textContent = '🔒 잠김'; s2.className = 'tag';
    box.classList.add('locked');
    box.innerHTML = `
      <p><b>서비스 1의 매출예측 리포트를 한 번 받으면 열립니다.</b> 리포트가 찾은 홍보 기회를 넘겨받아, 점주님이 적은 내용으로 게시글 초안을 씁니다.</p>
      <ul class="lockedlist">
        <li>한산한 평일 시간 → 손님을 늘리는 글</li>
        <li>다가오는 휴일·방학 → 맞이 글</li>
        ${typeOf(u) === 'retail'
          ? '<li>잘 팔리는 상품·새로 들어온 상품 → 알리는 글</li><li>손님이 몰리는 장보기 시간 → 입고 알림</li><li>안 팔리는 상품 → 진열 정리 전 알림</li>'
          : '<li>비중이 커질 계절 메뉴, 새 메뉴, 줄어든 메뉴 → 알리는 글</li>'}
      </ul>
      <button disabled>홍보글 만들기</button>`;
    return;
  }
  s2.textContent = '열림'; s2.className = 'tag ok';
  box.classList.remove('locked');
  mountMkt(box, {
    key: 'home', handoff: h, store: { ...u, storeType: typeOf(u) }, settings: u.settings, saved: loadJSON(K.post(u.id)),
    save: (d) => localStorage.setItem(K.post(u.id), JSON.stringify(d)),
    intro: `<p>${h.createdAt.slice(5, 10).replace('-', '/')} 리포트에서 넘겨받은 <b>홍보 기회 ${h.ops.length}가지</b>입니다. 하나를 고르고 알릴 내용을 적으면 클과장이 게시글 초안을 씁니다. <b>게시는 점주님이 직접</b> 합니다.</p>`,
  });
}

function mountMkt(box, ctx) {
  const h = ctx.handoff;
  const saved = ctx.saved;
  const st = { op: h.ops.find((o) => o.key === saved?.op) || h.ops[0], variant: 0 };
  const opt = (list, sel) => list.map(([v, l]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const rt = ctx.store.storeType === 'retail';
  const L = rt
    ? { what: '알릴 상품 <small>여러 개면 쉼표로</small>', benefit: '예: 2개 이상 10% 할인, 3팩 묶음, 마감 할인', desc: '상품 특징, 입고 요일, 보관 방법 한두 줄', action: 'self' }
    : { what: '알릴 메뉴·행사', benefit: '예: 1+1, 20% 할인, 사이즈업', desc: '맛, 재료, 분위기 한두 줄', action: 'visit' };
  box.innerHTML = `
    ${ctx.intro || ''}
    <div class="ops">${h.ops.map((o) => `
      <label class="op ${o.key === st.op.key ? 'sel' : ''}">
        <input type="radio" name="op-${ctx.key}" value="${o.key}" ${o.key === st.op.key ? 'checked' : ''}>
        <span class="op-tag">${esc(o.tag)}</span>
        <b>${esc(o.title)}</b>
        <ul>${o.why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
      </label>`).join('')}</div>
    <form class="post-form">
      <label class="hol-row" hidden>어느 휴일을 알릴까요? <select name="holiday"></select></label>
      <div class="grid2">
        <label>${L.what} <em class="req">필수</em><input name="what" required></label>
        <label>혜택 <small>없으면 비워 두세요</small><input name="benefit" placeholder="${L.benefit}"></label>
        <label>시작일 <input type="date" name="from"></label>
        <label>끝일 <input type="date" name="to"></label>
        <label>시간 <small>선택</small><input name="hours" placeholder="예: 14~18시"></label>
        <label>손님이 할 일 <select name="action">${opt(actionOptions(ctx.store.storeType), L.action)}</select></label>
        <label>올릴 곳 <select name="channel">${opt(Object.entries(CHANNELS).map(([k, v]) => [k, v.label]), 'naver')}</select></label>
        <label>말투 <select name="tone">${opt([['friendly', '친근하게 (~해요)'], ['polite', '정중하게 (~합니다)']], 'friendly')}</select></label>
      </div>
      <label>덧붙일 설명 <small>선택 · ${L.desc} (그대로 본문에 들어갑니다)</small><textarea name="desc" rows="2"></textarea></label>
      <button type="submit">홍보글 초안 만들기</button>
      <p class="muted small">숫자·날짜·가격은 여기 적은 내용과 리포트에서만 가져옵니다. 매출 숫자는 손님이 보는 글에 넣지 않습니다.</p>
    </form>
    <div class="draft-slot"></div>`;

  const form = box.querySelector('.post-form');
  const slot = box.querySelector('.draft-slot');
  const make = (again, scroll = true) => {
    const input = Object.fromEntries(['what', 'benefit', 'from', 'to', 'hours', 'action', 'channel', 'tone', 'desc', 'holiday'].map((k) => [k, String(form.elements[k]?.value ?? '')]));
    if (!input.what.trim()) { toast(rt ? '알릴 상품을 적어 주세요.' : '알릴 메뉴·행사를 적어 주세요.', true); form.elements.what.focus(); return; }
    st.variant = again ? st.variant + 1 : 0;
    const d = makeDraft(st.op, input, { store: ctx.store, peakHour: h.peakHour, settings: ctx.settings, variant: st.variant, demo: !!ctx.demo, discRate: h.discRate, discMonth: h.discMonth });
    ctx.save?.(d);
    showDraft(slot, d, () => make(true));
    if (scroll) slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  fillOp(box, form, st.op);
  if (saved && saved.op === st.op.key) {
    for (const [k, v] of Object.entries(saved.input || {})) if (form.elements[k] && v != null) form.elements[k].value = v;
    showDraft(slot, saved, () => make(true));
  }
  for (const r of box.querySelectorAll(`input[name=op-${ctx.key}]`)) r.addEventListener('change', () => {
    st.op = h.ops.find((o) => o.key === r.value); st.variant = 0;
    box.querySelectorAll('.op').forEach((el) => el.classList.toggle('sel', el.contains(r)));
    form.elements.benefit.value = ''; form.elements.desc.value = '';   // 다른 기회의 혜택이 남지 않게
    fillOp(box, form, st.op); slot.innerHTML = '';
  });
  form.elements.holiday.addEventListener('change', (e) => {
    const d = e.target.value; const [y, m, dd] = d.split('-').map(Number);
    form.elements.from.value = new Date(Date.UTC(y, m - 1, dd - 7)).toISOString().slice(0, 10);
    form.elements.to.value = d;
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); make(false); });
  return { form, make };
}

function fillOp(box, form, op) {
  form.elements.what.value = op.what || '';
  form.elements.what.placeholder = op.hint || '';
  form.elements.hours.value = op.hours || '';
  form.elements.from.value = op.from || '';
  form.elements.to.value = op.to || '';
  box.querySelector('.hol-row').hidden = !op.holidays;
  form.elements.holiday.innerHTML = (op.holidays || []).map((x) => `<option value="${x.date}" ${x.date === op.holiday?.date ? 'selected' : ''}>${+x.date.slice(5, 7)}/${+x.date.slice(8)} ${esc(x.name)}</option>`).join('');
}

function showDraft(slot, d, regen) {
  const li = (a) => a.map((x) => `<li>${esc(x)}</li>`).join('');
  const full = `${d.title}\n\n${d.body}\n\n${d.tags.join(' ')}`;
  slot.innerHTML = `
    <div class="draft">
      <div class="draft-head"><h3>게시글 초안</h3><span class="tag">${esc(d.channel.label)}</span><span class="muted small">${d.body.length}자 · 해시태그 ${d.tags.length}개</span></div>
      <div class="post-preview">
        <div class="pp-title">${esc(d.title)}</div>
        <div class="pp-body">${esc(d.body).replace(/\n/g, '<br>')}</div>
        <div class="pp-tags">${esc(d.tags.join(' '))}</div>
      </div>
      <div class="btns">
        <button type="button" data-act="copy-full">본문 복사</button>
        <button type="button" data-act="copy-short" class="secondary">짧은 버전 복사</button>
        <button type="button" data-act="regen" class="ghost">다른 문장으로</button>
      </div>
      <h4>짧은 버전 <small>카카오톡·인스타 첫 줄용</small></h4>
      <p class="short">${esc(d.short)}</p>
      <h4>${esc(d.channel.label)}에 올릴 때</h4>
      <p>${esc(d.channel.tip)}</p>
      <h4>점주 확인 필요</h4>
      ${d.notes.length ? `<ul class="notes">${li(d.notes)}</ul>` : '<p>없음</p>'}
      <h4>자체 채점 <small>마케팅 기준 8가지</small></h4>
      <ul class="checks">${d.checks.map((c) => `<li class="${c.ok ? 'ok' : 'bad'}"><span>${c.ok ? '✓' : '✗'}</span> ${esc(c.q)}${c.note ? ` <small>— ${esc(c.note)}</small>` : ''}</li>`).join('')}</ul>
      <h4>확인하지 못한 것</h4>
      <ul>${li(d.unchecked)}</ul>
      <p class="muted small">초안입니다. 읽고 고친 뒤 점주님이 직접 게시하세요.</p>
    </div>`;
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); toast('복사했습니다.'); }
    catch { const t = document.createElement('textarea'); t.value = text; document.body.append(t); t.select(); document.execCommand('copy'); t.remove(); toast('복사했습니다.'); }
  };
  slot.querySelector('[data-act=copy-full]').addEventListener('click', () => copy(full));
  slot.querySelector('[data-act=copy-short]').addEventListener('click', () => copy(d.short));
  slot.querySelector('[data-act=regen]').addEventListener('click', regen);
}

// 가상 매장으로 서비스 2 미리 보기 — 로그인 없이, 아무것도 저장하지 않는다
function openMktDemo() {
  const t = demoType();
  const r = analyze(demoTables(t), { storeType: t });
  if (r.error) { toast(r.error, true); return; }
  const h = buildHandoff(r, t);
  const store = { ...DEMO_STORES[t], name: DEMO_STORES[t].name.replace(/\s*\(예시\)$/, '') };
  if (t === 'retail') { const pop = h.ops.findIndex((o) => o.key === 'popular'); if (pop > 0) h.ops.unshift(...h.ops.splice(pop, 1)); }
  const m = mountMkt($('#mkt-demo-slot'), {
    key: 'demo', handoff: h, store, settings: {}, demo: true,
    intro: `<p class="demo-note">가상 ${TYPE_LABEL[t]} <b>${esc(store.name)}</b>의 지난 3개월 <b>가상 매출</b>로 만든 리포트에서 넘겨받은 홍보 기회 ${h.ops.length}가지입니다. 숫자와 상품은 모두 예시입니다. 홍보 기회와 아래 칸을 바꿔 가며 초안을 만들어 보세요. <b>이 화면의 입력은 저장하지 않습니다.</b></p>`,
  });
  const sample = { ...DEMO_MKT_SAMPLE[t], ...(t === 'retail' ? { what: h.ops[0].what || DEMO_MKT_SAMPLE.retail.what } : {}) };
  for (const [k, v] of Object.entries(sample)) m.form.elements[k].value = v;
  m.make(false, false);
  show('mktdemo');
}

$('#demo-mkt').addEventListener('click', openMktDemo);
for (const id of ['#mkt-back', '#mkt-back2']) $(id)?.addEventListener('click', () => (current() ? openHome() : show('login')));

// 시작
if (current()) openHome(); else show('login');
// 홈페이지·광고 페이지에서 바로 여는 가상 매장: #demo-food, #demo-retail, 뒤에 -margin(남는 돈)·-mkt(홍보)
function openDemoLink() {
  const m = /^#demo-(food|retail)(-margin|-mkt)?$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);   // 새로고침하면 첫 화면으로
  document.querySelector(`input[name=demo-type][value=${m[1]}]`).checked = true;
  $(`#demo${m[2] || ''}`).click();
}
addEventListener('hashchange', openDemoLink); openDemoLink();
