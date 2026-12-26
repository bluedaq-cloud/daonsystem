// 날씨 — 최고기온과 많은 비(하루 10mm 이상)가 지난 하루 매출을 얼마나 움직였는지 계산한다. 앞날 예측에는 넣지 않는다.
// tables.weather = { past: [{date, tmax, rain}], name: 관측지점, to: 자료 마지막 날, virtual }
// 날씨 자료가 없는 매장은 null을 돌려주고, 리포트는 예전과 같다.

import { toDate, daysInMonth } from './calendar.js?v=20261210d';

export const HEAVY = 10;                       // '많은 비' 기준(mm). 이보다 약한 비는 매출 차이가 뚜렷하지 않았다
// 출발값: 무인 아이스크림 매장 한 곳의 2년(723일) 시험에서 나온 로그 계수. 아이스크림 비중이 큰 매장은 이 값에서, 다른 매장은 0(영향 없음)에서 시작한다.
export const PRIOR = { temp: 0.0178, heavy: -0.128 };

const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
// 평년 최고기온: 달 가운데 값을 날짜로 이어 부드럽게
export const normalMax = (normal, date) => {
  const m = +date.slice(5, 7) - 1, x = (+date.slice(8, 10) - 0.5) / daysInMonth(date.slice(0, 7)) - 0.5;
  const other = normal[(m + (x < 0 ? 11 : 1)) % 12];
  return normal[m] + (other - normal[m]) * Math.abs(x);
};

// days: [{date, sales, dow, pub, weekend}] · ice: 아이스크림 비중이 큰 매장인지 · light: 약한 비(1~10mm)도 표에 한 줄로 보일지(외식)
export function analyzeWeather(weather, days, { ice, light = false }) {
  if (!weather?.past?.length) return null;
  const W = Object.fromEntries(weather.past.map((w) => [w.date, w]));
  const rows = days.filter((d) => W[d.date] && Number.isFinite(W[d.date].tmax)).map((d) => ({
    date: d.date, sales: d.sales, ly: Math.log(d.sales), t: W[d.date].tmax, rain: W[d.date].rain || 0, h: (W[d.date].rain || 0) >= HEAVY ? 1 : 0,
    ty: d.pub && !d.weekend ? 0 : d.dow >= 1 && d.dow <= 4 ? 1 : d.dow,   // 월~목은 하나로, 평일 공휴일은 일요일로
  }));
  if (rows.length < 42) return null;

  // 앞뒤 2주 평균을 빼 계절·추세를 거르고, 요일 평균을 빼 요일 차이를 거른다. 두 번 되풀이해 서로 섞이지 않게 한다.
  const at = rows.map((r) => toDate(r.date) / 864e5);
  const clean = (v) => {
    let e = [...v];
    for (let k = 0; k < 2; k++) {
      e = e.map((x, i) => x - avg(e.filter((_, j) => Math.abs(at[j] - at[i]) <= 14)));
      const by = {}; rows.forEach((r, i) => (by[r.ty] ||= []).push(e[i]));
      e = e.map((x, i) => x - avg(by[rows[i].ty]));
    }
    return e;
  };
  const y = clean(rows.map((r) => r.ly)), t = clean(rows.map((r) => r.t)), h = clean(rows.map((r) => r.h));
  // 하루 크게 튄 날(고장 등)이 계수를 끌고 가지 않게 표준편차의 2.5배에서 자른다
  const sd = Math.sqrt(avg(y.map((v) => v * v))), yc = y.map((v) => Math.max(-2.5 * sd, Math.min(2.5 * sd, v)));
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  // 출발값 쪽으로 당기는 회귀. 출발값의 표준편차는 아이스크림 매장이면 값의 절반, 다른 매장이면 값만큼 넓게
  const w = ice ? 0.5 : 1, p0 = ice ? PRIOR : { temp: 0, heavy: 0 };
  const lt = sd * sd / (PRIOR.temp * w) ** 2, lh = sd * sd / (PRIOR.heavy * w) ** 2;
  const a = dot(t, t) + lt, b = dot(t, h), c = dot(h, h) + lh, p = dot(t, yc) + lt * p0.temp, q = dot(h, yc) + lh * p0.heavy;
  const det = a * c - b * b, bT = (p * c - q * b) / det, bH = (a * q - b * p) / det;
  // 95% 범위가 0을 넘지 않을 때만 '뚜렷하다'고 말한다. 많은 비는 이 매장 자료에서 3일 이상 봤을 때만
  const nHeavy = rows.filter((r) => r.h).length;
  const clearT = Math.abs(bT) > 1.96 * sd * Math.sqrt(c / det), clearH = nHeavy >= 3 && Math.abs(bH) > 1.96 * sd * Math.sqrt(a / det);

  // 지난 매출을 날씨별로 묶어 본 실제 차이 (요일·계절 흐름을 뺀 값)
  const wet = (i) => rows[i].h || (light && rows[i].rain >= 1);
  const g = [['비 10mm 이상', (i) => rows[i].h], ...(light ? [['비 1~10mm', (i) => wet(i) && !rows[i].h]] : []), ['평소보다 3℃ 이상 따뜻', (i) => !wet(i) && t[i] >= 3], ['평소와 비슷', (i) => !wet(i) && Math.abs(t[i]) < 3], ['평소보다 3℃ 이상 쌀쌀', (i) => !wet(i) && t[i] <= -3]];
  const groups = g.map(([label, f]) => { const ix = rows.map((_, i) => i).filter(f); return { label, n: ix.length, change: Math.exp(avg(ix.map((i) => yc[i]))) - 1 }; }).filter((x) => x.n >= 3);

  return { virtual: !!weather.virtual, station: weather.name || '', to: weather.to || '', from: rows[0].date, last: rows.at(-1).date, ice, light, n: rows.length, nHeavy, per5: Math.exp(5 * bT) - 1, heavy: Math.exp(bH) - 1, clearT, clearH, groups };
}
