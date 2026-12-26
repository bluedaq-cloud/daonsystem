// 서비스 3 · AI 남는 돈 리포트 — 외식: 파는 방식(매장·포장·배달)별로 앱·카드 비용, 재료비, 포장용기를 뺀 금액.
// 무인 소매(아이스크림·과자 가게): 상품 종류별로 카드수수료, 매입 원가, 분실·도난을 뺀 금액 (아래 '무인 소매' 부분).
// 재료비까지만 뺀다(월세·인건비 제외). 점주가 비워 둔 비용은 아래 def 값으로 예시하고 '추정'이라고 표시한다.
// 분석 결과(res)와 따로 계산하므로 비용은 서버로 가지 않는다. 저장은 app.js가 이 브라우저에만 한다.

import { esc, 원, mlabel, table } from './report.js?v=20261226c';
import { expandPeriod } from './adapters.js?v=20261218a';

const VAT = 0.1;                         // 중개수수료·결제수수료·배달비에 더하는 부가세
const LOW = { fee: 6.8, rider: 1900 };   // '낮은 경우' 예시

export const COST_FIELDS = [
  { key: 'fee', label: '배달앱 중개수수료', unit: '%', def: 7.8, note: '배달의민족·쿠팡이츠에서 매출이 많은 매장(상위 35%)의 요율입니다. 매출이 적은 매장은 6.8%나 2.0%일 수 있습니다.' },
  { key: 'pay', label: '배달앱 결제수수료', unit: '%', def: 3, note: '배달앱에서 결제할 때 드는 수수료의 어림값입니다.' },
  { key: 'rider', label: '가게가 내는 배달비', unit: '원/건', def: 3400, note: '업주가 내는 배달비 1,900~3,400원(2026년 11월 보도) 가운데 가장 높은 값입니다.' },
  { key: 'ad', label: '배달앱 광고비', unit: '원/월', def: 0, note: '얼마를 쓰시는지 알 수 없어 0원으로 두었습니다. 광고를 하시면 남는 돈은 더 적습니다.' },
  { key: 'card', label: '매장·포장 카드수수료', unit: '%', def: 1.5, note: '어림값입니다. 현금 결제도 카드로 보았고, 우대수수료를 받는 매장은 더 낮습니다.' },
  { key: 'food', label: '재료비 비율', unit: '%', def: 35, note: '외식업에서 흔히 쓰는 어림값입니다. 메뉴에 따라 크게 다릅니다.' },
  { key: 'pack', label: '포장용기', unit: '원/건', def: 500, note: '포장·배달 주문 1건에 드는 용기·봉투·수저의 어림값입니다.' },
];
// 무인 소매(아이스크림·과자 가게) — 방문 구매만 있다고 본다
export const RETAIL_FIELDS = [
  { key: 'ice', label: '아이스크림 매입 원가율', unit: '%', def: 72, note: '무인 아이스크림 가게의 상품 원가율은 65~70%라는 창업 안내가 많고, 아이스크림은 그중 마진이 박한 편이라 조금 높게 잡았습니다.' },
  { key: 'snack', label: '과자 매입 원가율', unit: '%', def: 65, note: '과자·젤리는 아이스크림보다 마진이 높다는 창업 안내의 어림값입니다. 수입 과자·젤리는 더 낮을 수 있습니다.' },
  { key: 'drink', label: '음료 매입 원가율', unit: '%', def: 65, note: '어림값입니다. 매입처와 상품에 따라 크게 다릅니다.' },
  { key: 'etc', label: '기타 매입 원가율', unit: '%', def: 70, note: '종류를 알 수 없는 상품(미분류 등)은 가게 전체 어림값으로 보았습니다.' },
  { key: 'rcard', label: '카드수수료', unit: '%', def: 0.4, note: '연매출 3억 원 이하 영세 가맹점의 신용카드 우대수수료율입니다(2026년 2월 14일부터, 금융위원회). 체크카드는 0.15%로 더 낮고, 결제대행(PG)으로 받는 무인 결제기는 더 높을 수 있습니다. 현금 결제도 카드로 보았습니다.' },
  { key: 'loss', label: '분실·도난', unit: '%', def: 2, note: '공개된 통계가 없어 매출의 2%로 가정했습니다. 도난과 유통기한이 지나 버린 상품을 함께 본 값입니다.' },
];
const F = Object.fromEntries([...COST_FIELDS, ...RETAIL_FIELDS].map((f) => [f.key, f]));
const RATE_KEYS = new Set(['food', 'ice', 'snack', 'drink', 'etc']);   // 원가율 칸: 0.35처럼 적으면 % 숫자로 고쳐 달라고 한다
const GROUPS = [['dine', '매장'], ['take', '포장'], ['deliv', '배달']];
// 그 방식의 앱·카드 비용에 들어가는 칸
const APP_KEYS = { dine: ['card'], take: ['card'], deliv: ['fee', 'pay', 'rider', 'ad'] };

// 칸에 적은 글자 → { value } · 빈칸은 null · 읽을 수 없으면 error
export function parseCost(key, text) {
  const s = String(text ?? '').normalize('NFKC').replace(/[\s,원%]/g, '');
  if (s === '') return { value: null };
  const v = Number(s), pct = F[key].unit === '%';
  if (!/^\d*\.?\d+$/.test(s) || !Number.isFinite(v)) return { value: null, error: '숫자만 적어 주세요.' };
  if (RATE_KEYS.has(key) && v > 0 && v < 1) return { value: null, error: `${Math.round(v * 100)}처럼 % 숫자로 적어 주세요.` };
  if (pct && v > (RATE_KEYS.has(key) ? 100 : 50)) return { value: null, error: '% 숫자가 너무 큽니다.' };
  if (!pct && v > (key === 'ad' ? 1e8 : 1e5)) return { value: null, error: '금액이 너무 큽니다.' };
  return { value: v };
}

// 주문채널 이름 → 매장·포장·배달. 배달앱 이름은 배달로, 키오스크·포스·QR 주문은 매장으로 본다.
const APPS = /배달의민족|배민|쿠팡이츠|요기요|땡겨요/;
const groupOf = (c) => (/배달/.test(c.channel) || APPS.test(c.channel) || APPS.test(c.sub || '') ? 'deliv' : /포장|테이크아웃|픽업/.test(c.channel) ? 'take' : 'dine');

export function calcMargin(tables, costs = {}) {
  const all = (tables?.channels || []).filter((c) => c.period);
  const period = [...new Set(all.map((c) => c.period))].sort().at(-1);
  const list = all.filter((c) => c.period === period);
  if (!list.some((c) => c.sales > 0)) return null;
  const months = expandPeriod(period).length;
  const assumed = new Set(COST_FIELDS.filter((f) => costs[f.key] == null).map((f) => f.key));
  const u = Object.fromEntries(COST_FIELDS.map((f) => [f.key, costs[f.key] ?? f.def]));
  const appOf = (sales, orders, { fee, rider }) => (sales * (fee + u.pay) / 100 + orders * rider) * (1 + VAT);

  const rows = GROUPS.map(([key, name]) => {
    const g = list.filter((c) => groupOf(c) === key);
    const sales = g.reduce((s, c) => s + c.sales, 0), orders = g.reduce((s, c) => s + (c.orders || 0), 0);
    const app = Math.round(key === 'deliv' ? appOf(sales, orders, u) + u.ad * months : sales * u.card / 100);
    const food = Math.round(sales * u.food / 100);
    const pack = key === 'dine' ? 0 : Math.round(orders * u.pack);
    const left = sales - app - food - pack;
    return { key, name, sales, orders, app, food, pack, left, rate: left / sales, perOrder: orders ? left / orders : null };
  }).filter((r) => r.sales > 0);
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  const total = Object.fromEntries(['sales', 'orders', 'app', 'food', 'pack', 'left'].map((k) => [k, sum(k)]));
  total.rate = total.left / total.sales; total.perOrder = total.orders ? total.left / total.orders : null;

  const d = rows.find((r) => r.key === 'deliv');
  const noOrders = rows.some((r) => r.key !== 'dine' && !r.orders);
  // 배달비·수수료가 낮은 경우의 앱 비용 (둘 중 추정으로 채운 것만 낮춘다)
  const lowU = { fee: assumed.has('fee') ? LOW.fee : u.fee, rider: assumed.has('rider') ? LOW.rider : u.rider };
  const low = d && d.orders && (assumed.has('fee') || assumed.has('rider')) ? { ...lowU, app: Math.round(appOf(d.sales, d.orders, lowU) + u.ad * months) } : null;
  // 배달 10%를 옮기면: 포장은 배달앱 비용이 카드수수료로 바뀌고, 자체 앱 배달은 중개수수료만 아낀다(배달비는 그대로)
  const move = d && d.orders ? {
    orders: Math.round(d.orders * 0.1),
    take: Math.round(0.1 * appOf(d.sales, d.orders, u) - 0.1 * d.sales * u.card / 100),
    own: Math.round(0.1 * d.sales * u.fee / 100 * (1 + VAT)),
  } : null;
  return { period, months, rows, total, used: u, assumed, noOrders, low, move };
}

const 만원 = (v) => (Math.abs(v) >= 10000 ? `${Math.round(v / 10000).toLocaleString()}만 원` : `${원(v)}원`);
const pct = (v) => `${Math.round(v * 100)}%`;
const money = (v) => (v < 0 ? `<b class="mg-minus">${원(v)}</b>` : `<b>${원(v)}</b>`);
const EST = ' <i class="est">추정</i>';

// 그 리포트에 쓰인 추정 칸만
const keysIn = (m) => new Set([...m.rows.flatMap((r) => APP_KEYS[r.key]), 'food', ...(m.rows.some((r) => r.key !== 'dine') ? ['pack'] : [])]);

// 한 줄 결론: 1만 원어치 팔면 얼마가 남는가
export function marginLine(m) {
  if (m.kind === 'retail') return retailLine(m);
  const est = [...keysIn(m)].some((k) => m.assumed.has(k));
  const parts = m.rows.map((r) => (r.left < 0 ? `${r.name}은 <b>${원(-r.rate * 10000)}원 손해</b>` : `${r.name} <b>${원(r.rate * 10000)}원</b>`));
  return `${mlabel(m.period)}에 1만 원어치를 팔면 재료비까지 빼고 ${parts.join(', ')}${m.rows.at(-1).left < 0 ? '입니다' : '이 남았습니다'}${est ? '(추정)' : ''}.`;
}

export function marginOut(m) {
  const used = keysIn(m), est = (keys) => (keys.some((k) => used.has(k) && m.assumed.has(k)) ? EST : '');
  const appKeys = [...new Set(m.rows.flatMap((r) => APP_KEYS[r.key]))];
  const hasPack = used.has('pack'), hasOrd = m.total.orders > 0;
  const cells = (r, name) => [name, 원(r.sales), 원(r.app), 원(r.food), ...(hasPack ? [원(r.pack)] : []), money(r.left), pct(r.rate), ...(hasOrd ? [r.perOrder == null ? '-' : 원(r.perOrder)] : [])];
  const head = ['파는 방식', '매출(원)', `앱·카드 비용${est(appKeys)}`, `재료비${est(['food'])}`, ...(hasPack ? [`포장용기${est(['pack'])}`] : []), `남는 돈${est([...used])}`, '남는 비율', ...(hasOrd ? ['1건당 남는 돈'] : [])];
  const rows = [...m.rows.map((r) => cells(r, r.name)), ...(m.rows.length > 1 ? [{ hl: true, cells: cells(m.total, '합계') }] : [])];

  const d = m.rows.find((r) => r.key === 'deliv');
  const shareLine = d && m.rows.length > 1 && m.total.left > 0 && d.left > 0
    ? `<p>배달은 매출의 <b>${pct(d.sales / m.total.sales)}</b>이지만 남는 돈에서는 <b>${pct(d.left / m.total.left)}</b>입니다.</p>` : '';
  const mv = m.move;
  const moveHtml = mv && mv.orders > 0 && (mv.take > 0 || mv.own > 0) ? `<div class="mg-move">
      <h3>배달 10%를 포장이나 자체 앱으로 옮기면?</h3>
      <p>배달 ${원(m.rows.find((r) => r.key === 'deliv').orders)}건 가운데 약 ${원(mv.orders)}건입니다. ${[mv.take > 0 ? `<b>포장</b>으로 옮기면 약 <b>${만원(mv.take)}</b>` : '', mv.own > 0 ? `<b>자체 앱 배달</b>로 옮기면 약 <b>${만원(mv.own)}</b>` : ''].filter(Boolean).join(', ')}이 더 남습니다.</p>
      <p class="note">손님이 같은 금액을 산다고 본 계산입니다. 자체 앱은 중개수수료만 줄고 배달비는 그대로 든다고 보았으며, 앱 이용료와 쿠폰 비용은 넣지 않았습니다. <a href="../index.html#brandapp" target="_blank" rel="noopener">자체 앱 알아보기 →</a></p>
    </div>` : '';

  const list = COST_FIELDS.filter((f) => used.has(f.key) && m.assumed.has(f.key));
  const val = (f, v = f.def) => (f.unit === '%' ? `${v}%` : `${f.unit === '원/건' ? '1건 ' : '한 달 '}${원(v)}원`);
  const own = COST_FIELDS.filter((f) => used.has(f.key) && !m.assumed.has(f.key));   // 점주가 적은 값 (인쇄물에는 입력 칸이 없다)
  const lowTxt = m.low ? `<li>조건이 좋은 매장이라면: 중개수수료 ${m.low.fee}%, 배달비 ${원(m.low.rider)}원으로 계산하면 배달의 앱 비용은 ${원(d.app)}원이 아니라 <b>${원(m.low.app)}원</b>입니다.</li>` : '';
  const rules = [
    d ? '<li>중개수수료·결제수수료·배달비에는 부가세 10%를 더했습니다.</li>' : '',
    d ? '<li>배달앱이 여러 개여도 같은 조건으로 계산했습니다.</li>' : '',
    m.rows.some((r) => r.key === 'take') ? '<li>포장 주문은 앱 수수료 없이 카드수수료만 넣었습니다. 배달앱으로 받은 포장 주문은 비용이 더 들 수 있습니다.</li>' : '',
  ].join('');
  const how = `<div class="mg-how">
      <h3>${list.length ? '임의 계산은 이렇게 했습니다. 참고만 하세요' : '이렇게 계산했습니다'}</h3>
      ${list.length ? `<p>비워 둔 ${list.length}칸은 클과장이 계산한 방식으로 예시했습니다. 실제 정산 금액과 다를 수 있습니다.</p>` : ''}
      <ul>${own.length ? `<li><b>점주님이 적은 값</b>: ${own.map((f) => `${f.label} ${val(f, m.used[f.key])}`).join(', ')}</li>` : ''}${list.map((f) => `<li><b>${f.label} ${val(f)}</b>: ${f.note}</li>`).join('')}${rules}${lowTxt}</ul>
    </div>`;

  return `${m.noOrders ? `<p class="warn">이 자료에는 ${d && !d.orders ? '배달' : '포장'} 주문건수가 없어 ${d && !d.orders ? '배달비와 포장용기를' : '포장용기를'} 빼지 못했습니다. 실제로 남는 돈은 이보다 적습니다.</p>` : ''}
    ${table(head, rows)}
    ${shareLine}
    ${moveHtml}
    ${how}`;
}

// 서비스 3 화면 전체. 채널 자료가 없으면 빈 글자를 돌려준다.
export function renderMargin(tables, costs = {}, { store = {}, demo = false, warnings = [], generatedAt = new Date() } = {}) {
  if (store.storeType === 'retail') return renderRetail(tables, costs, { store, demo, warnings, generatedAt });
  const m = calcMargin(tables, costs);
  if (!m) return '';
  const used = keysIn(m);
  const gen = `${generatedAt.getFullYear()}-${String(generatedAt.getMonth() + 1).padStart(2, '0')}-${String(generatedAt.getDate()).padStart(2, '0')}`;
  return `<article class="report">
  <header class="rp-head">
    <div class="rp-kicker">클과장 남는 돈 리포트</div>
    <h1>${esc(store.name || '내 매장')} ${mlabel(m.period)} 남는 돈</h1>
    <div class="rp-period">자료 <b>${m.period.replace(/-/g, '.')}</b> 주문채널·전달방식별 매출 · 재료비까지 뺀 금액</div>
    <div class="rp-meta">${gen} 작성 · ${esc(store.id || '')} · 외식 매장${store.industry ? `(${esc(store.industry)})` : ''}${demo ? ' · 가상 자료' : ''}</div>
  </header>
  <section id="s-margin">
    <p class="mg-line">${marginLine(m)}</p>
    <p class="note">매출에서 앱·카드 비용, 재료비, 포장용기를 뺀 금액입니다. <b>월세·인건비·공과금은 빼지 않았으니</b> 최종 이익이 아닙니다.</p>
    ${warnings.map((w) => `<p class="warn">⚠ ${esc(w)}</p>`).join('')}
    <div class="mg-in">
      <b>우리 매장 비용을 적어 보세요</b>
      <p class="note">적으면 바로 다시 계산합니다. 수수료와 배달비는 부가세를 뺀 값으로 적으세요. 비워 두면 클과장이 계산한 방식으로 예시합니다. ${demo ? '미리 보기에서 적은 숫자는 저장하지 않습니다.' : '적은 숫자는 이 브라우저에만 저장하고 서버로 보내지 않습니다.'}</p>
      <div class="mg-fields">${COST_FIELDS.filter((f) => used.has(f.key)).map((f) => `<label>${f.label}
        <span class="mg-box"><input data-cost="${f.key}" inputmode="decimal" autocomplete="off" value="${costs[f.key] ?? ''}" placeholder="예: ${원(f.def) === '0' ? '0' : f.def.toLocaleString()}"><em>${f.unit}</em></span>
        <small class="mg-err" hidden></small></label>`).join('')}</div>
    </div>
    <div class="mg-out">${marginOut(m)}</div>
  </section>
  <footer class="rp-foot">매출은 올린 자료에서, 비용은 점주님이 적은 값과 예시 값으로 코드가 계산했습니다(계산은 이 브라우저 안에서 했습니다). 세무·회계 자료로 쓰지 마시고 참고만 하세요.</footer>
</article>`;
}

// 칸을 고치면 표와 한 줄 결론을 바로 다시 그린다
export function mountMargin(root, { tables, costs = {}, save, retail = false }) {
  const sec = root.querySelector('#s-margin');
  if (!sec) return;
  const cur = { ...costs };
  for (const inp of sec.querySelectorAll('input[data-cost]')) inp.addEventListener('input', () => {
    const key = inp.dataset.cost, r = parseCost(key, inp.value), err = inp.closest('label').querySelector('.mg-err');
    err.hidden = !r.error; err.textContent = r.error ? `${r.error} 지금은 예시 값으로 계산합니다.` : '';
    if (r.value == null) delete cur[key]; else cur[key] = r.value;
    const m = retail ? calcRetail(tables, cur) : calcMargin(tables, cur);
    sec.querySelector('.mg-out').innerHTML = retail ? retailOut(m) : marginOut(m);
    sec.querySelector('.mg-line').innerHTML = marginLine(m);
    save?.({ ...cur });
  });
}


// ───────── 무인 소매 (아이스크림·과자 가게) ─────────
// 상품(분류) 자료의 가장 최근 달 매출을 종류별로 묶어, 카드수수료·매입 원가·분실·도난을 뺀다.
// 월세·전기료(냉동고)·키오스크 이용료·인건비는 빼지 않는다.
const RGROUPS = [
  ['ice', '아이스크림', /아이스|빙과|빙수|콘$|하드/],
  ['snack', '과자', /과자|스낵|젤리|사탕|캔디|초콜|쿠키|껌|비스킷/],
  ['drink', '음료', /음료|커피|우유|주스|생수|탄산|드링크/],
  ['etc', '기타', null],
];
const rgroupOf = (p) => (RGROUPS.find(([, , re]) => re && (re.test(p.category) || re.test(p.product))) || RGROUPS[3])[0];

export function calcRetail(tables, costs = {}, { today } = {}) {
  // 상품분류별 자료가 있으면 그것으로(분류가 곧 상품 종류), 없으면 상품별 자료로 묶는다
  const src = tables?.categories?.length ? tables.categories : tables?.products || [];
  const all = src.filter((p) => p.period && p.period !== '기간 미상');
  // 아직 끝나지 않은 이번 달은 그 달 일부라, 끝난 달이 있으면 그 달을 쓴다 (한국 시간 기준)
  const openM = String(today || new Date(Date.now() + 9 * 36e5).toISOString()).slice(0, 7);
  const ps = [...new Set(all.map((p) => p.period))].sort(), done = ps.filter((p) => expandPeriod(p).every((m) => m < openM));
  const period = (done.length ? done : ps).at(-1);
  const list = all.filter((p) => p.period === period && p.amount > 0);
  if (!list.length) return null;
  const months = expandPeriod(period).length;
  const assumed = new Set(RETAIL_FIELDS.filter((f) => costs[f.key] == null).map((f) => f.key));
  const u = Object.fromEntries(RETAIL_FIELDS.map((f) => [f.key, costs[f.key] ?? f.def]));
  const names = {};
  const rows = RGROUPS.map(([key, name]) => {
    const g = list.filter((p) => rgroupOf(p) === key);
    names[key] = [...new Set(g.map((p) => p.category))];
    const sales = g.reduce((s, p) => s + p.amount, 0), qty = g.reduce((s, p) => s + (p.qty || 0), 0);
    const card = Math.round(sales * u.rcard / 100), cost = Math.round(sales * u[key] / 100), loss = Math.round(sales * u.loss / 100);
    const left = sales - card - cost - loss;
    return { key, name, sales, qty, card, cost, loss, left, rate: left / sales, perItem: qty ? left / qty : null };
  }).filter((r) => r.sales > 0);
  const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
  const total = Object.fromEntries(['sales', 'qty', 'card', 'cost', 'loss', 'left'].map((k) => [k, sum(k)]));
  total.rate = total.left / total.sales; total.perItem = total.qty ? total.left / total.qty : null;
  // 분실·도난을 1%p 줄이면 한 달에 더 남는 돈
  const lossCut = u.loss >= 1 ? Math.round(total.sales * 0.01 / months) : null;
  return { kind: 'retail', period, months, rows, total, used: u, assumed, names, lossCut };
}

const rKeysIn = (m) => new Set([...m.rows.map((r) => r.key), 'rcard', 'loss']);

export function retailLine(m) {
  const est = [...rKeysIn(m)].some((k) => m.assumed.has(k));
  const parts = m.rows.map((r) => (r.left < 0 ? `${r.name}은 <b>${원(-r.rate * 10000)}원 손해</b>` : `${r.name} <b>${원(r.rate * 10000)}원</b>`));
  return `${mlabel(m.period)}에 1만 원어치를 팔면 매입 원가까지 빼고 ${parts.join(', ')}${m.rows.at(-1).left < 0 ? '입니다' : '이 남았습니다'}${est ? '(추정)' : ''}.`;
}

export function retailOut(m) {
  const used = rKeysIn(m), est = (keys) => (keys.some((k) => used.has(k) && m.assumed.has(k)) ? EST : '');
  const hasQty = m.total.qty > 0;
  const cells = (r, name) => [name, 원(r.sales), 원(r.card), 원(r.cost), 원(r.loss), money(r.left), pct(r.rate), ...(hasQty ? [r.perItem == null ? '-' : 원(r.perItem)] : [])];
  const head = ['상품 종류', '매출(원)', `카드수수료${est(['rcard'])}`, `매입 원가${est(m.rows.map((r) => r.key))}`, `분실·도난${est(['loss'])}`, `남는 돈${est([...used])}`, '남는 비율', ...(hasQty ? ['1건당 남는 돈'] : [])];
  const rows = [...m.rows.map((r) => cells(r, r.name)), ...(m.rows.length > 1 ? [{ hl: true, cells: cells(m.total, '합계') }] : [])];

  // 가장 많이 파는 종류가 남는 돈에서는 얼마인가
  const top = [...m.rows].sort((a, b) => b.sales - a.sales)[0];
  const shareLine = m.rows.length > 1 && m.total.left > 0 && top.left > 0 && Math.abs(top.sales / m.total.sales - top.left / m.total.left) >= 0.02
    ? `<p>${top.name}은 매출의 <b>${pct(top.sales / m.total.sales)}</b>이지만 남는 돈에서는 <b>${pct(top.left / m.total.left)}</b>입니다.</p>` : '';
  const lossHtml = m.lossCut ? `<div class="mg-move">
      <h3>분실·도난을 1%p 줄이면?</h3>
      <p>${m.months > 1 ? '이 기간 매출로 보면 ' : ''}매출의 1%는 한 달에 약 <b>${만원(m.lossCut)}</b>입니다. 분실·도난을 ${m.used.loss}%에서 ${+(m.used.loss - 1).toFixed(1)}%로 줄이면 그만큼 더 남습니다.</p>
      <p class="note">무인 매장에서는 결제하지 않은 상품, 유통기한이 지나 버리는 상품이 바로 남는 돈을 줄입니다. 계산대 쪽 카메라 안내문, 늦은 밤 출입 인증, 오래 남은 상품 먼저 할인하기 같은 방법을 함께 보세요.</p>
    </div>` : '';

  const list = RETAIL_FIELDS.filter((f) => used.has(f.key) && m.assumed.has(f.key));
  const own = RETAIL_FIELDS.filter((f) => used.has(f.key) && !m.assumed.has(f.key));
  const grouped = m.rows.map((r) => `${r.name}: ${m.names[r.key].map(esc).join(', ')}`).join(' · ');
  const how = `<div class="mg-how">
      <h3>${list.length ? '임의 계산은 이렇게 했습니다. 참고만 하세요' : '이렇게 계산했습니다'}</h3>
      ${list.length ? `<p>비워 둔 ${list.length}칸은 클과장이 계산한 방식으로 예시했습니다. 실제 매입가·정산 금액과 다를 수 있습니다.</p>` : ''}
      <ul>${own.length ? `<li><b>점주님이 적은 값</b>: ${own.map((f) => `${f.label} ${m.used[f.key]}%`).join(', ')}</li>` : ''}${list.map((f) => `<li><b>${f.label} ${f.def}%</b>: ${f.note}</li>`).join('')}
        <li>POS의 분류 이름으로 묶었습니다 — ${grouped}. 이름에 아이스크림·과자·음료가 없는 분류는 기타로 보았습니다.</li>
        <li>매입 원가율은 판매 금액에 대한 비율입니다(예: 1,000원에 판 상품을 700원에 사 왔으면 70%).</li></ul>
    </div>`;
  return `${table(head, rows)}
    ${shareLine}
    ${lossHtml}
    ${how}`;
}

function renderRetail(tables, costs, { store = {}, demo = false, warnings = [], generatedAt = new Date() } = {}) {
  const m = calcRetail(tables, costs);
  if (!m) return '';
  const used = rKeysIn(m);
  const gen = `${generatedAt.getFullYear()}-${String(generatedAt.getMonth() + 1).padStart(2, '0')}-${String(generatedAt.getDate()).padStart(2, '0')}`;
  return `<article class="report">
  <header class="rp-head">
    <div class="rp-kicker">클과장 남는 돈 리포트</div>
    <h1>${esc(store.name || '내 매장')} ${mlabel(m.period)} 남는 돈</h1>
    <div class="rp-period">자료 <b>${m.period.replace(/-/g, '.')}</b> 상품(분류)별 매출 · 매입 원가까지 뺀 금액</div>
    <div class="rp-meta">${gen} 작성 · ${esc(store.id || '')} · 무인 매장${store.industry ? `(${esc(store.industry)})` : ''}${demo ? ' · 가상 자료' : ''}</div>
  </header>
  <section id="s-margin">
    <p class="mg-line">${retailLine(m)}</p>
    <p class="note">매출에서 카드수수료, 매입 원가, 분실·도난을 뺀 금액입니다. <b>월세·전기료(냉동고)·키오스크 이용료는 빼지 않았으니</b> 최종 이익이 아닙니다.</p>
    ${warnings.map((w) => `<p class="warn">⚠ ${esc(w)}</p>`).join('')}
    <div class="mg-in">
      <b>우리 매장 비용을 적어 보세요</b>
      <p class="note">적으면 바로 다시 계산합니다. 원가율은 판매 금액에 대한 % 숫자로 적으세요. 비워 두면 클과장이 계산한 방식으로 예시합니다. ${demo ? '미리 보기에서 적은 숫자는 저장하지 않습니다.' : '적은 숫자는 이 브라우저에만 저장하고 서버로 보내지 않습니다.'}</p>
      <div class="mg-fields">${RETAIL_FIELDS.filter((f) => used.has(f.key)).map((f) => `<label>${f.label}
        <span class="mg-box"><input data-cost="${f.key}" inputmode="decimal" autocomplete="off" value="${costs[f.key] ?? ''}" placeholder="예: ${f.def}"><em>${f.unit}</em></span>
        <small class="mg-err" hidden></small></label>`).join('')}</div>
    </div>
    <div class="mg-out">${retailOut(m)}</div>
  </section>
  <footer class="rp-foot">매출은 올린 자료에서, 비용은 점주님이 적은 값과 예시 값으로 코드가 계산했습니다(계산은 이 브라우저 안에서 했습니다). 세무·회계 자료로 쓰지 마시고 참고만 하세요.</footer>
</article>`;
}
