// 계절 변수 — 아이스크림 비중이 큰 무인 매장은 매출이 기온을 따라 움직이므로, 월 회귀식에 '평년 기온'을 넣는다.
// 값은 서울 월평균기온 평년값(기상청, 1991~2020)을 정수로 반올림한 것. 지역마다 1~2℃ 다르지만 계절의 모양은 같다.
export const NORMAL_TEMP = [-2, 1, 6, 13, 18, 23, 25, 26, 22, 15, 8, 0];
export const normalTemp = (ym) => NORMAL_TEMP[+ym.slice(5, 7) - 1];
export const TEMP_VAR = '평년 기온';
export const TEMP_DEF = '그 달 평년 기온(℃, 서울 1991~2020 평년값)';

const ICE = /아이스|빙과|빙수/;
// 상품(분류)별 자료에서 아이스크림 매출 비중 (자료가 없으면 0)
export function iceShare(products = []) {
  let all = 0, ice = 0;
  for (const p of products) { const a = p.amount || 0; all += a; if (ICE.test(p.category || '') || ICE.test(p.product || '')) ice += a; }
  return all > 0 ? ice / all : 0;
}
// 소매 매장이고 아이스크림이 매출의 30% 이상이면 평년 기온을 쓴다
export const useTemp = (tables, storeType) => storeType === 'retail' && iceShare(tables?.categories?.length ? tables.categories : tables?.products) >= 0.3;
