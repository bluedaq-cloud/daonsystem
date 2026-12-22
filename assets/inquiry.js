// 문의 폼 (메인과 광고 페이지가 함께 쓴다). <form id="inquiry" class="inq" novalidate></form> 자리에 그린다.
// 폼이나 #inquiry 링크에 data-topic(제목), data-biz(업종), data-interest(관심 분야), data-message(미리 적을 항목)를 달면 그 값이 미리 들어간다.
(function(){
  var HTML=`
      <h3>문의하기</h3>
      <p class="inq-lead">프랜차이즈 본사도, 매장 한 곳도 좋습니다. 남겨 주시면 담당자가 확인하고 연락드립니다.</p>
      <div class="inq-row">
        <label>브랜드명·매장명 <em>필수</em><input name="brand" type="text" maxlength="60" required autocomplete="organization" placeholder="예: 다온치킨"></label>
        <label>담당자·직책 <small>선택</small><input name="who" type="text" maxlength="40" autocomplete="name" placeholder="예: 홍길동 팀장"></label>
        <label>업종 <small>선택</small><select name="biz"><option value="">골라 주세요</option><option>외식(음식점·카페)</option><option>무인 매장</option><option>소매·편의점</option><option>기타</option></select></label>
        <label>매장 수 <small>선택</small><select name="stores"><option value="">골라 주세요</option><option>창업 준비 중</option><option>1개</option><option>2~9개</option><option>10~49개</option><option>50~99개</option><option>100개 이상</option></select></label>
      </div>
      <fieldset class="inq-pick"><legend>관심 분야 <small>선택 · 여러 개 고를 수 있습니다</small></legend>
        <label><input type="checkbox" name="interest" value="브랜드앱"><span>브랜드앱</span></label>
        <label><input type="checkbox" name="interest" value="키오스크"><span>키오스크</span></label>
        <label><input type="checkbox" name="interest" value="테이블오더"><span>테이블오더</span></label>
        <label><input type="checkbox" name="interest" value="포스(POS)"><span>포스(POS)</span></label>
        <label><input type="checkbox" name="interest" value="무인 매장"><span>무인 매장</span></label>
        <label><input type="checkbox" name="interest" value="AI 매장비서 클과장"><span>AI 매장비서</span></label>
      </fieldset>
      <label>문의 내용 <em>필수</em><textarea name="message" rows="5" maxlength="2000" required placeholder="매장 위치, 필요한 제품과 대수, 원하는 시기를 적어 주시면 더 빨리 답해 드릴 수 있습니다."></textarea></label>
      <div class="inq-row">
        <label>메일 주소 <em>필수</em><input name="email" type="email" maxlength="120" required autocomplete="email" inputmode="email" placeholder="name@example.com"></label>
        <label>연락처 <em>필수</em><input name="phone" type="tel" maxlength="20" required autocomplete="tel" inputmode="tel" placeholder="010-0000-0000"></label>
      </div>
      <div class="inq-hp" aria-hidden="true"><label>비워 두세요<input name="website" type="text" tabindex="-1" autocomplete="off"></label></div>
      <label class="inq-agree"><input name="agree" type="checkbox" required><span>개인정보 수집·이용에 동의합니다. <em>필수</em></span></label>
      <details class="inq-priv"><summary>수집·이용 내용 보기</summary>
        <ul>
          <li>꼭 받는 정보: 브랜드명·매장명, 문의 내용, 메일 주소, 연락처</li>
          <li>적어 주시면 받는 정보: 담당자·직책, 업종, 매장 수, 관심 분야</li>
          <li>함께 전달되는 정보: 들어오신 길(광고·검색 등)과 처음 본 화면</li>
          <li>쓰는 곳: 문의 답변과 상담, 어떤 안내가 도움이 됐는지 확인</li>
          <li>보관 기간: 상담이 끝난 날부터 1년, 그 뒤 삭제 (요청하시면 바로 삭제)</li>
          <li>전달 방법: 문의를 보낼 때 AWS 서버(호주)를 거쳐 담당자 메일(Gmail, 미국 구글)로 전달됩니다. AWS 서버에는 문의 내용을 저장하지 않습니다.</li>
          <li>동의하지 않으셔도 됩니다. 그때는 이 폼 대신 전화로 문의해 주세요.</li>
          <li>자세한 내용: <a href="privacy.html" target="_blank" rel="noopener">개인정보처리방침</a></li>
        </ul>
      </details>
      <p class="inq-msg" role="status" aria-live="polite"></p>
      <button class="btn btn-o" type="submit">문의 보내기</button>
  `;
  var URL_='https://s79079uek5.execute-api.ap-southeast-2.amazonaws.com/inquiry';
  var f=document.getElementById('inquiry'); if(!f) return;
  f.innerHTML=HTML;
  var btn=document.querySelector('[aria-controls="inquiry"]'), msg=f.querySelector('.inq-msg'), send=f.querySelector('button[type=submit]'), busy=false;
  function open(jump){
    f.hidden=false; if(btn) btn.setAttribute('aria-expanded','true');
    f.scrollIntoView({block:'start',behavior:jump||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    f.elements.brand.focus({preventScroll:true});
    hold();
  }
  // 가는 길의 그림이 늦게 뜨면 폼 자리가 밀린다. 손님이 움직이기 전까지 5초만 폼 자리를 다시 맞춘다.
  function hold(){
    if(!('ResizeObserver' in window)) return;
    var h=document.body.offsetHeight, ro=new ResizeObserver(function(){ if(document.body.offsetHeight!==h){ h=document.body.offsetHeight; f.scrollIntoView({block:'start',behavior:'instant'}); } }), stop=function(){ ro.disconnect(); };
    ro.observe(document.body); setTimeout(stop,5000);
    ['wheel','touchstart','pointerdown','keydown'].forEach(function(t){ addEventListener(t,stop,{once:true,passive:true}); });
  }
  document.querySelectorAll('a[href="#inquiry"]').forEach(function(a){ a.addEventListener('click',function(e){
    e.preventDefault();
    if(a===btn&&!f.hidden){ f.hidden=true; btn.setAttribute('aria-expanded','false'); return; }
    fill(a.dataset);
    open();
  }); });
  // ROI 계산기·클과장 소개에서 넘어오면 내용·매장 수·관심 분야를 미리 채운다. 이미 적은 글은 덮어쓰지 않는다.
  var topic='', put='';
  function bucket(n){ return n>=100?'100개 이상':n>=50?'50~99개':n>=10?'10~49개':n>=2?'2~9개':n===1?'1개':''; }
  function picked(){ return [].filter.call(f.querySelectorAll('[name=interest]'),function(x){return x.checked;}).map(function(x){return x.value;}); }
  function fill(d){
    var m=f.elements.message, b=f.elements.biz;
    if(typeof d.topic==='string') topic=d.topic;
    if(typeof d.message==='string'&&(!m.value||m.value===put)) m.value=put=d.message.replace(/\\n/g,'\n').slice(0,2000);
    if(d.biz&&!b.value) b.value=d.biz;
    if(d.interest) f.querySelectorAll('[name=interest]').forEach(function(x){ if(x.value===d.interest) x.checked=true; });
  }
  fill(f.dataset);
  try{
    var pre=JSON.parse(sessionStorage.getItem('daon-inquiry')||'null'); sessionStorage.removeItem('daon-inquiry');
    if(pre){
      fill({topic:pre.title,message:pre.message,interest:pre.interest});
      if(!f.elements.stores.value) f.elements.stores.value=bucket(Number(pre.stores)||0);
    }
  }catch(e){}
  function byHash(){ if(location.hash==='#inquiry') open(true); }
  addEventListener('hashchange',byHash); byHash();
  function say(t,ok){ msg.textContent=t; msg.className='inq-msg'+(ok?' ok':''); }
  function bad(name,t){ var el=f.elements[name]; el.setAttribute('aria-invalid','true'); el.focus(); say(t); }
  f.addEventListener('input',function(e){ e.target.removeAttribute('aria-invalid'); if(!busy) say(''); });
  var CALL=' 급하시면 010-3350-2125로 전화해 주세요.';
  var WHY={brand:'브랜드명이나 매장명을 적어 주세요.',who:'담당자·직책은 40자까지 적을 수 있습니다.',message:'문의 내용을 적어 주세요.',email:'메일 주소를 확인해 주세요. 예: name@example.com',phone:'연락처를 확인해 주세요. 예: 010-0000-0000',agree:'개인정보 수집·이용에 동의해 주셔야 보낼 수 있습니다.'};
  f.addEventListener('submit',function(e){
    e.preventDefault(); if(busy) return;
    var d={}; ['brand','who','biz','stores','message','email','phone','website'].forEach(function(k){ d[k]=f.elements[k].value.trim(); }); d.agree=f.elements.agree.checked;
    d.interest=picked(); d.title=(d.brand+' - '+(topic||(d.interest.length?d.interest.join(', ')+' 문의':'홈페이지 문의'))).slice(0,100);
    d.src=window.daonSource?window.daonSource():'';
    if(!d.brand) return bad('brand',WHY.brand);
    if(!d.message) return bad('message',WHY.message);
    if(!/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/.test(d.email)) return bad('email',WHY.email);
    if(!/^[0-9+() -]{8,20}$/.test(d.phone)||d.phone.replace(/[^0-9]/g,'').length<8) return bad('phone',WHY.phone);
    if(!d.agree) return bad('agree',WHY.agree);
    busy=true; send.disabled=true; send.textContent='보내는 중…'; say('');
    var ctl=new AbortController(), timer=setTimeout(function(){ctl.abort();},15000);
    fetch(URL_,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(d),signal:ctl.signal})
      .then(function(r){ return r.json().catch(function(){return {};}).then(function(j){ return {ok:r.ok&&j.ok===true,err:j.error}; }); })
      .then(function(r){
        if(r.ok){ if(window.daonTrack) daonTrack('generate_lead',{interest:d.interest.join(', ')||'선택 안 함',biz:d.biz||'선택 안 함'}); f.reset(); topic=f.dataset.topic||''; put=''; say('문의가 접수되었습니다. 확인하고 연락드리겠습니다.',true); }
        else if(WHY[r.err]) bad(r.err,WHY[r.err]);
        else say('문의를 보내지 못했습니다. 적으신 내용은 그대로 있습니다.'+CALL);
      })
      .catch(function(){ say('문의를 보내지 못했습니다. 적으신 내용은 그대로 있으니 잠시 뒤 다시 눌러 주세요.'+CALL); })
      .then(function(){ clearTimeout(timer); busy=false; send.disabled=false; send.textContent='문의 보내기'; });
  });
})();
