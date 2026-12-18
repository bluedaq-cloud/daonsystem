// 여러 POS의 내려받기 파일을 표(행 배열)로 읽는다.
// - .xlsx: 엑셀 통합 문서
// - CSV·탭 구분 텍스트: UTF-8이 아니면 한글 완성형(EUC-KR/CP949)으로 다시 읽는다 (예전 POS가 많이 쓰는 방식)
// - 이름만 .xls이고 속은 웹 표(HTML)나 텍스트인 파일: 그대로 표로 읽는다 (국내 POS 관리 화면에서 흔함)
// - 진짜 예전 엑셀(.xls, 97-2003 형식)은 읽지 못하므로, .xlsx로 다시 저장하는 방법을 알려 준다.
import { readXlsx, readCsv } from './xlsx.js?v=20261210d';

export function decodeText(bytes) {
  if (typeof bytes === 'string') return bytes;
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); }
  catch { try { return new TextDecoder('euc-kr').decode(u8); } catch { return new TextDecoder('utf-8').decode(u8); } }
}

const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const cellText = (h) => h.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
  .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m))
  .replace(/\s+/g, ' ').trim();
// 웹 표(HTML) → 행 배열. 여러 표가 있으면 행이 가장 많은 표를 쓴다. colspan은 빈 칸으로 채운다.
export function readHtmlTable(text) {
  const tables = text.match(/<table[\s\S]*?<\/table>/gi) || [text];
  let best = [];
  for (const t of tables) {
    const rows = (t.match(/<tr[\s\S]*?<\/tr>/gi) || []).map((tr) => {
      const out = [];
      for (const c of tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || []) {
        out.push(cellText(c.replace(/^<t[dh][^>]*>|<\/t[dh]>$/gi, '')));
        const span = +(c.match(/colspan\s*=\s*["']?(\d+)/i)?.[1] || 1);
        for (let i = 1; i < span; i++) out.push('');
      }
      return out;
    }).filter((r) => r.length);
    if (rows.length > best.length) best = rows;
  }
  return best;
}

const isZip = (u8) => u8[0] === 0x50 && u8[1] === 0x4b;
const isOle = (u8) => u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0;

// 파일 하나 → 행 배열. 읽지 못하면 점주가 할 일을 적은 오류를 던진다.
export async function readAny(name, data) {
  if (typeof data === 'string') return /<t[dr][\s>]/i.test(data) ? readHtmlTable(data) : readText(data);
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (isZip(u8)) return readXlsx(u8);
  if (isOle(u8)) throw new Error("예전 엑셀(.xls, 97-2003) 형식이라 읽지 못했습니다. 엑셀에서 열어 '다른 이름으로 저장' → 'Excel 통합 문서(.xlsx)'로 저장한 뒤 다시 올려 주세요.");
  const text = decodeText(u8);
  if (/<t[dr][\s>]/i.test(text.slice(0, 200000))) return readHtmlTable(text);
  if (/\.(xlsx|xlsm)$/i.test(name)) throw new Error('엑셀 파일이 손상되었거나 다 내려받아지지 않았습니다. POS에서 다시 내려받아 올려 주세요.');
  if (/[\u0000-\u0008]/.test(text.slice(0, 2000))) throw new Error('엑셀(.xlsx)이나 CSV 파일이 아닙니다. POS에서 엑셀 또는 CSV로 내려받아 올려 주세요.');
  return readText(text);
}
// 쉼표 구분(CSV) 또는 탭 구분 텍스트
function readText(text) {
  const first = text.replace(/^\uFEFF/, '').split(/\r?\n/).find((l) => l.trim()) || '';
  if (first.includes('\t') && first.split('\t').length > first.split(',').length) {
    return text.replace(/^\uFEFF/, '').split(/\r?\n/).map((l) => l.split('\t').map((c) => c.replace(/^"(.*)"$/, '$1').trim())).filter((r) => r.some((c) => c !== ''));
  }
  return readCsv(text);
}
