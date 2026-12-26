// 날씨 — 최고기온과 많은 비(하루 10mm 이상)가 하루 매출을 얼마나 움직이는지 계산하고, 앞으로 10일 예측에 반영한다.
// tables.weather = { past: [{date, tmax, rain}], ahead: [{date, tmax, rain}], normal: [1~12월 평년 최고기온], virtual }
// 날씨 자료가 없는 매장은 null을 돌려주고, 리포트는 예전과 같다.

import { toDate, daysInMonth } from './calendar.js?v=20261210d';

export const HEAVY = 10;                       // '많은 비' 기준(mm). 이보다 약한 비는 매출 차이가 뚜렷하지 않았다
export const FC_DAYS = 10;                     // 예보를 쓸 수 있는 날 수
// 출발값: 무인 아이스크림 매장 한 곳의 2년(723일) 시험에서 나온 로그 계수. 자료가 짧은 매장은 이 값에서 크게 벗어나지 않게 한다.
export const PRIOR = { temp: 0.0178, heavy: -0.128 };

const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
// 평년 최고기온: 달 가운데 값을 날짜로 이어 부드럽게
export const normalMax = (normal, date) => {
  const m = +date.slice(5, 7) - 1, x = (+date.slice(8, 10) - 0.5) / daysInMonth(date.slice(0, 7)) - 0.5;
  const other = normal[(m + (x < 0 ? 11 : 1)) % 12];
  return normal[m] + (other - normal[m]) * Math.abs(x);
};

// days: [{date, sales, dow, pub, weekend}] · normalInModel: 월 총액에 평년 기온이 들어 있는지 · patternMonth: 요일 비율을 가져온 달
export function analyzeWeather(weather, days, { normalInModel, patternMonth }) {
  if (!weather?.past?.length || !weather.ahead?.length) return null;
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
  // 출발값 쪽으로 당기는 회귀 (출발값의 표준편차 = 값의 절반)
  const lt = sd * sd / (PRIOR.temp / 2) ** 2, lh = sd * sd / (PRIOR.heavy / 2) ** 2;
  const a = dot(t, t) + lt, b = dot(t, h), c = dot(h, h) + lh, p = dot(t, yc) + lt * PRIOR.temp, q = dot(h, yc) + lh * PRIOR.heavy;
  const det = a * c - b * b, bT = (p * c - q * b) / det, bH = (a * q - b * p) / det;

  // 지난 매출을 날씨별로 묶어 본 실제 차이 (요일·계절 흐름을 뺀 값)
  const g = [['비 10mm 이상', (i) => rows[i].h], ['평소보다 3℃ 이상 따뜻', (i) => !rows[i].h && t[i] >= 3], ['평소와 비슷', (i) => !rows[i].h && Math.abs(t[i]) < 3], ['평소보다 3℃ 이상 쌀쌀', (i) => !rows[i].h && t[i] <= -3]];
  const groups = g.map(([label, f]) => { const ix = rows.map((_, i) => i).filter(f); return { label, n: ix.length, change: Math.exp(avg(ix.map((i) => yc[i]))) - 1 }; }).filter((x) => x.n >= 3);

  // 앞으로 10일: 월 총액이 이미 담고 있는 날씨(평년 또는 요일 비율을 가져온 달의 평균)와 다른 만큼만 더한다
  const pm = rows.filter((r) => r.date.startsWith(patternMonth || ''));
  const baseT = avg((pm.length ? pm : rows).map((r) => r.t)), usualRain = avg(rows.map((r) => r.h));
  const ahead = {};
  for (const w of weather.ahead.slice(0, FC_DAYS)) {
    const usual = normalInModel ? normalMax(weather.normal, w.date) : baseT;
    const heavy = (w.rain || 0) >= HEAVY;
    ahead[w.date] = { ...w, usual, heavy, dt: w.tmax - usual, effect: Math.exp(bT * (w.tmax - usual) + bH * ((heavy ? 1 : 0) - usualRain)) - 1 };
  }
  return { virtual: !!weather.virtual, n: rows.length, nHeavy: rows.filter((r) => r.h).length, bT, bH, per5: Math.exp(5 * bT) - 1, heavy: Math.exp(bH) - 1, usualRain, groups, ahead };
}
