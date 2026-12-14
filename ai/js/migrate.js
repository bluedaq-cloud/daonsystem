// 예전 시범 사이트(bluedaq-cloud.github.io/AIstorebiseo)에서 넘어온 계정·자료 가져오기.
// 예전 사이트가 그 브라우저의 aisb.* 값을 주소의 #import= 뒤에 담아 이리로 보낸다(# 뒤는 서버로 가지 않는다).
// 규칙: 이 사이트에 없는 아이디만 가져오고, 그 아이디의 자료도 함께 가져온다. 이미 있는 아이디는 건드리지 않는다.

const PREFIX = '#import=';

function banner(html, bad = false) {
  const el = document.createElement('div');
  el.setAttribute('role', 'status');
  el.style.cssText = `position:fixed;left:50%;top:72px;transform:translateX(-50%);z-index:50;max-width:min(640px,92vw);padding:14px 18px;border-radius:12px;font-size:14px;line-height:1.55;box-shadow:0 10px 30px rgba(0,0,0,.18);background:${bad ? '#fdecea' : '#e8f5ee'};color:${bad ? '#8a1c12' : '#0b4636'};border:1px solid ${bad ? '#f5c2bd' : '#b7e0c9'}`;
  el.innerHTML = `${html} <button type="button" style="margin-left:8px;border:0;background:none;font-weight:700;cursor:pointer;color:inherit">닫기</button>`;
  el.querySelector('button').addEventListener('click', () => el.remove());
  const put = () => document.body.appendChild(el);
  document.body ? put() : document.addEventListener('DOMContentLoaded', put);
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function decode(raw) {
  const mode = raw[0], b64 = raw.slice(2).replace(/-/g, '+').replace(/_/g, '/');
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (mode === 'g') {
    const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'));
    return JSON.parse(await new Response(stream).text());
  }
  return JSON.parse(new TextDecoder().decode(bin));
}

async function run() {
  if (!location.hash.startsWith(PREFIX)) return;
  const raw = location.hash.slice(PREFIX.length);
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const pack = await decode(raw);
    const items = pack?.items || {};
    const oldUsers = JSON.parse(items['aisb.users'] || '[]');
    const mine = JSON.parse(localStorage.getItem('aisb.users') || '[]');
    const have = new Map(mine.map((u) => [u.id, u]));
    const added = [], same = [], clash = [];
    for (const u of oldUsers) {
      if (!u?.id) continue;
      const cur = have.get(u.id);
      if (!cur) { mine.push(u); have.set(u.id, u); added.push(u.id); }
      else if (cur.pw?.hash && cur.pw.hash === u.pw?.hash) same.push(u.id);
      else clash.push(u.id);
    }
    const addedSet = new Set(added);
    for (const [k, v] of Object.entries(items)) {
      if (k === 'aisb.users' || k === 'aisb.devServer' || typeof v !== 'string') continue;
      const id = k.split('.').slice(2).join('.');
      if (addedSet.has(id) && localStorage.getItem(k) === null) localStorage.setItem(k, v);
    }
    if (added.length) localStorage.setItem('aisb.users', JSON.stringify(mine));

    if (added.length) {
      banner(`예전 시범 사이트의 계정 <b>${added.map(esc).join(', ')}</b>${added.length > 1 ? ' 등' : ''}과 매출 자료를 가져왔습니다. <b>쓰시던 아이디·비밀번호로 로그인</b>하세요.${clash.length ? `<br>아이디 ${clash.map(esc).join(', ')}는 이 사이트에 같은 아이디가 이미 있어 가져오지 않았습니다.` : ''}`);
    } else if (same.length) {
      banner('예전 시범 사이트의 계정은 이미 옮겨져 있습니다. 쓰시던 아이디·비밀번호로 로그인하세요.');
    } else if (clash.length) {
      banner(`아이디 ${clash.map(esc).join(', ')}는 이 사이트에 같은 아이디가 이미 있어 가져오지 않았습니다. 다온시스템(010-3350-2125)에 문의해 주세요.`, true);
    }
  } catch (e) {
    console.warn('가져오기 실패', e);
    banner('예전 시범 사이트의 자료를 가져오지 못했습니다. 잠시 뒤 예전 주소로 다시 들어오시거나, 다온시스템(010-3350-2125)에 문의해 주세요.', true);
  }
}

await run();
