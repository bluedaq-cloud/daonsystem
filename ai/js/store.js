import { expandPeriod } from './adapters.js?v=20261218a';
import { addDays } from './calendar.js?v=20261210d';
// 달별로 쌓기 — 새 달을 올리면 더하고, 같은 달·같은 종류를 다시 올리면 바꾼다.
// 저장 모양: { tables: { daily, products, hourly, channels }, checks, fileInfo }

const KEYS = {
  daily: (x) => x.date.slice(0, 7),
  monthly: (x) => x.month,
  products: (x) => x.period,
  categories: (x) => x.period,
  hourly: (x) => x.period,
  channels: (x) => x.period,
};
// 파일 종류 → 그 파일이 채우는 표
const GROUP = { daily: 'daily', monthly: 'monthly', weekdaySummary: 'daily', hourlySummary: 'hourly', hourlyProducts: 'hourly', products: 'products', categories: 'categories', channels: 'channels' };

export const emptyData = () => ({ tables: { daily: [], monthly: [], products: [], categories: [], hourly: [], channels: [] }, checks: [], fileInfo: [] });

// 예전 저장본(시간별 상품 원자료를 통째로 저장하던 것)을 가볍게
export function slimData(d) {
  if (!d?.tables) return d;
  delete d.tables.hourlyProducts;
  delete d.tables.summaries;
  for (const k of Object.keys(KEYS)) d.tables[k] ||= [];
  d.checks ||= []; d.fileInfo ||= [];
  return d;
}

export function mergeData(old, add) {
  const base = old?.tables ? slimData(old) : emptyData();
  const keys = new Set();
  for (const [k, f] of Object.entries(KEYS)) for (const x of add.tables[k] || []) keys.add(`${k}|${f(x)}`);
  const tables = {};
  for (const [k, f] of Object.entries(KEYS)) {
    tables[k] = [...base.tables[k].filter((x) => !keys.has(`${k}|${f(x)}`)), ...(add.tables[k] || [])];
  }
  tables.daily.sort((a, b) => a.date.localeCompare(b.date));
  tables.monthly.sort((a, b) => a.month.localeCompare(b.month));
  tables.hourly.sort((a, b) => String(a.period).localeCompare(String(b.period)) || a.hour - b.hour);

  // 파일 목록·검산: 새 자료가 그 달·그 종류를 대신하면 옛 기록을 지운다. 같은 이름 파일도 바꾼다.
  const names = new Set(add.fileInfo.map((f) => f.name));
  const replaced = (kind, periods, name) => {
    if (names.has(name)) return true;
    const g = GROUP[kind];
    return !!g && (periods || []).length > 0 && periods.every((p) => keys.has(`${g}|${p}`));
  };
  // 읽지 못한 파일은 마지막에 올린 묶음의 것만 남긴다 (고쳐서 다른 이름으로 다시 올리면 옛 안내가 사라지게)
  const fileInfo = [...base.fileInfo.filter((f) => !f.skipped && !replaced(f.kind, f.periods, f.name)), ...add.fileInfo];
  const checks = [...base.checks.filter((c) => !replaced(c.kind, c.periods, c.file)), ...add.checks];
  return { tables, checks, fileInfo };
}

// 다른 매장 파일이 섞였는지 — 쌓아 둔 자료 전체로 그때그때 확인한다 (저장하지 않음)
export function dataWarnings(d) {
  const t = d?.tables, out = [];
  if (!t) return out;
  // ① 파일 안 매장명: 가장 많은 이름과 다른 파일. 상품 파일의 '매장명'은 구역 이름으로 쓰는 POS가 있어, 매장 이름과 같은 적이 있을 때만 비교한다.
  const named = (d.fileInfo || []).filter((f) => f.store), isProd = (f) => /^(products|categories|hourlyProducts)$/.test(f.kind);
  const count = new Map();
  for (const f of named.filter((f) => !isProd(f))) count.set(f.store, (count.get(f.store) || 0) + 1);
  const main = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (main) {
    const prodToo = named.some((f) => isProd(f) && f.store === main);
    for (const f of named) if (f.store !== main && (!isProd(f) || prodToo)) out.push(`${f.name}: 파일 안 매장명이 '${f.store}'입니다. 다른 파일은 '${main}'입니다. 다른 매장 파일인지 확인해 주세요.`);
  }
  // ② 주문채널·전달방식 합계와 일별 합계 (그 기간의 일별 자료가 거의 다 있을 때만)
  const last = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
  for (const p of new Set((t.channels || []).map((c) => c.period).filter(Boolean))) {
    const ms = expandPeriod(p), days = (t.daily || []).filter((x) => ms.includes(x.date.slice(0, 7)));
    if (!ms.every((m) => days.filter((x) => x.date.startsWith(m)).length >= last(m) * 0.8)) continue;
    const a = t.channels.filter((c) => c.period === p).reduce((s, c) => s + c.sales, 0), b = days.reduce((s, x) => s + x.sales, 0);
    if (b > 0 && Math.abs(a / b - 1) > 0.01) out.push(`${p.replace(/-0?(\d+)/g, '년 $1월')} 주문채널(전달방식) 매출 합계 ${a.toLocaleString()}원이 일별 매출 합계 ${b.toLocaleString()}원과 다릅니다. 다른 매장이나 다른 달의 파일인지 확인해 주세요.`);
  }
  // ③ 상품(분류) 자료가 여러 달인데 숫자가 똑같다 — 같은 기간을 여러 번 내려받은 경우
  for (const [rows, what] of [[t.products, '상품별'], [t.categories, '상품분류별']]) {
    const sig = new Map();
    for (const x of rows || []) if (x.period && !x.period.includes('~')) sig.set(x.period, (sig.get(x.period) || []).concat(`${x.zone}|${x.product}|${x.qty}|${x.amount}`));
    const same = new Map();
    for (const [p, v] of sig) { const k = v.sort().join('\n'); same.set(k, (same.get(k) || []).concat(p)); }
    for (const ps of same.values()) if (ps.length > 1) {
      const ml = (m) => m.replace(/^(\d{4})-0?(\d+)$/, '$1년 $2월');
      out.push(`${ps.sort().map(ml).join(', ')} ${what} 자료의 숫자가 모두 같습니다. 같은 기간을 여러 번 내려받았는지, 조회 기간을 그 달로 맞췄는지 확인해 주세요.`);
    }
  }
  return out;
}

// 달마다 어떤 자료가 있는지 (화면 표시용)
export function monthCoverage(d) {
  const t = d?.tables;
  if (!t) return [];
  const map = new Map();
  const add = (m, kind) => { if (!/^\d{4}-\d{2}$/.test(m || '')) return; (map.get(m) || map.set(m, new Set()).get(m)).add(kind); };
  for (const x of t.daily) add(x.date.slice(0, 7), 'daily');
  for (const x of t.monthly || []) add(x.month, 'monthly');
  for (const x of t.products) for (const m of expandPeriod(x.period)) add(m, 'products');
  for (const x of t.categories || []) for (const m of expandPeriod(x.period)) add(m, 'products');
  for (const x of t.hourly) add(x.period, 'hourly');
  for (const x of t.channels) for (const m of expandPeriod(x.period)) add(m, 'channels');
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, kinds]) => ({
    month, kinds, days: t.daily.filter((x) => x.date.startsWith(month)).length,
  }));
}

// ── 자료 점검 ───────────────────────────────────────
// 다른 POS 파일도 받는다: 읽지 못한 파일은 빼고 나머지로 분석하고, 꼭 필요한데 빠진 자료는 콕 집어 다시 요청한다.
// 돌려주는 것: { skipped: [{ name, why }], need: [{ svc, what, ask }], more: [문장] }  (저장하지 않음)
export const FORMATS = [
  ['일자별 매출', '날짜(또는 영업일자) · 실매출(또는 매출액) · 주문건수(있으면)', '서비스 ① 리포트에 꼭 필요 (28일 이상)'],
  ['월별 매출', '영업월(또는 매출월) · 실매출(또는 매출액) · 할인금액(있으면)', '일자별이 없을 때 월 단위 리포트 (3개월 이상)'],
  ['상품별 판매', '상품명(또는 메뉴명) · 판매수량 · 판매금액(또는 실판매금액)', '상품별 예측·보충 기준'],
  ['상품분류별 매출', '분류명 · 실매출(또는 매출액)', '무인 매장 남는 돈 (서비스 ③)'],
  ['시간별 매출', '시간대 · 실매출(또는 매출액)', '바쁜 시간·홍보 시간대'],
  ['주문채널별 매출', '주문채널 · 전달방식 · 실매출', '외식 매장 남는 돈 (서비스 ③)'],
];
const md = (d) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;
export function dataGuide(d, storeType) {
  const t = d?.tables || {}, fi = d?.fileInfo || [];
  const skipped = fi.filter((f) => f.skipped).map((f) => ({ name: f.name, why: f.note }));
  const need = [], more = [];
  const daily = t.daily || [], monthly = (t.monthly || []).filter((m) => m.sales > 0);
  // ① 매출예측 리포트: 일자별 28일 이상 또는 월 합계 3개월 이상
  if (daily.length < 28 && monthly.length < 3) {
    need.push({ svc: 1, what: '일자별 매출', ask: daily.length
      ? `일자별 매출이 ${daily.length}일치뿐입니다. 조회 기간을 최근 3개월로 잡아 일자별 매출 파일을 다시 내려받아 올려 주세요(28일 이상 필요).`
      : "일자별 매출 파일이 없습니다. 리포트에 꼭 필요한 자료입니다. POS에서 조회 기간을 최근 3개월로 잡아 '일자별 매출'(예: 일자별매출요약, 일별현황)을 내려받아 올려 주세요. 일자별 자료를 내려받을 수 없으면 월별 매출(3개월 이상)로 월 단위 리포트를 만듭니다." });
  }
  // 일자별 자료 중간에 3일 이상 이어서 빈 날 (하루·이틀은 쉬는 날일 수 있어 묻지 않는다)
  if (daily.length >= 2) {
    const have = new Set(daily.map((x) => x.date));
    let run = [];
    const flush = () => {
      if (run.length >= 3) need.push({ svc: 1, what: '빠진 날짜', ask: `${md(run[0])}~${md(run.at(-1))}(${run.length}일) 일자별 매출이 비어 있습니다. 쉬는 날이 아니었다면 이 기간을 조회해 일자별 매출을 다시 내려받아 올려 주세요.` });
      run = [];
    };
    for (let x = daily[0].date; x <= daily.at(-1).date; x = addDays(x, 1)) { if (have.has(x)) flush(); else run.push(x); }
    flush();
  }
  // ③ 남는 돈
  if (storeType === 'retail') {
    if (!(t.categories || []).length && !(t.products || []).length) need.push({ svc: 3, what: '상품분류별 매출', ask: '남는 돈 리포트(서비스 ③)를 보려면 상품분류별 매출(예: 상품분류별현황) 또는 상품별 판매 파일이 필요합니다. 마지막으로 끝난 달 한 달을 조회해 내려받아 올려 주세요.' });
  } else if (!(t.channels || []).length) {
    need.push({ svc: 3, what: '주문채널별 매출', ask: '남는 돈 리포트(서비스 ③)를 보려면 주문채널별 또는 전달방식별 매출(예: 주문채널별매출상세, 전달방식매출) 파일이 필요합니다. 마지막으로 끝난 달 한 달을 조회해 내려받아 올려 주세요.' });
  }
  if (!(t.hourly || []).length) more.push('시간별 매출을 올리면 바쁜 시간과 홍보하기 좋은 시간을 함께 봅니다.');
  if (!(t.products || []).length) more.push('상품별 판매를 올리면 상품별 예측과 보충 기준을 함께 봅니다.');
  return { skipped, need, more };
}
