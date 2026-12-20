(()=>{'use strict';

const $=s=>document.getElementById(s),app=$('app'),modal=$('modal'),esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const iso=d=>d.toISOString().slice(0,10),now=new Date(Date.now()+32400000),today=iso(now),shift=(s,n)=>iso(new Date(+new Date(s)+86400000*n))
let day=shift(today,-now.getUTCDay()),tab=0,filter='진행 중',query='',D,admin,isSuper=false,owner="",role="",email,token='',timer
function notify(m){$('msg').textContent=m;clearTimeout(timer);timer=setTimeout(()=>$('msg').textContent='',3200)}
async function post(body){
 const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),40000)
 let data
 try{
  const res=await fetch(CONFIG.api,{method:'POST',headers:{'Content-Type':'text/plain;charset=UTF-8'},
   body:JSON.stringify(body),credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',
   redirect:'follow',signal:controller.signal})
  if(!res.ok)throw Error()
  data=await res.json()
 }catch{throw Error('서버 응답을 확인할 수 없습니다. 저장 중이었다면 새로고침 후 기록을 확인하세요.')}
 finally{clearTimeout(timeout)}
 if(!data.ok)throw Error(data.error||'요청을 처리하지 못했습니다.')
 return data.data
}
let generation=0,expiry,interval,remembered=false
function configured(){
 return location.protocol==='https:'&&/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(CONFIG.api)&&!CONFIG.api.includes('YOUR_')
}
function storage(mode='get',value){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('sunday-v3:'+location.pathname.replace(/index\.html$/,''),1)
  request.onupgradeneeded=()=>request.result.createObjectStore('private')
  request.onerror=()=>reject(request.error)
  request.onsuccess=()=>{
   const db=request.result,tx=db.transaction('private',mode==='get'?'readonly':'readwrite')
   tx.onabort=()=>{db.close();reject(tx.error)}
   const store=tx.objectStore('private')
   try{
    const result=mode==='get'?store.get('device'):mode==='set'?store.put(value,'device'):store.delete('device')
    tx.oncomplete=()=>{db.close();resolve(result.result)}
   }catch(e){db.close();reject(e)}
  }
 })
}
const bytes=s=>new TextEncoder().encode(s)
async function saveDevice(d){
 const key=await crypto.subtle.importKey('raw',bytes(d.secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 await storage('set',{email:d.email,id:d.id,key,until:d.until})
}
async function resume(){
 const d=await storage()
 if(!d)return null
 if(d.until<=Date.now()){await storage('clear');return null}
 const account={email:d.email,id:d.id}
 const {nonce}=await post({op:'challenge',...account})
 const sig=await crypto.subtle.sign('HMAC',d.key,bytes('sunday-v3:'+d.id+':'+nonce))
 const proof=btoa(String.fromCharCode(...new Uint8Array(sig))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
 return post({op:'resume',...account,nonce,proof})
}
function start(message=''){
 clearInterval(interval)
 app.innerHTML=`<div class="box login"><div class="logo" aria-hidden="true">🌿</div>
 <small>새가족 섬김이팀</small><h1>새가족 보고서</h1><p>팀에 등록한 이메일로 인증번호를 받아 주세요.</p>
 <form id="auth"><label class="wide">이메일<input type="email" id="mail" placeholder="name@example.com" autocomplete="email" required maxlength="150"></label>
 <button class="wide" id="send" type="button">인증번호 받기</button>
 <label class="wide">인증번호<input id="pin" type="text" maxlength="8" inputmode="numeric" autocomplete="one-time-code" placeholder="숫자 8자리" required pattern="[0-9]{8}"></label>
 <label class="wide keep"><input type="checkbox" id="keep"> 개인 기기에서 30일간 로그인 유지</label>
 <p class="wide">공용 PC에서는 선택하지 마세요.</p>
 <button class="wide save" id="submit" type="submit">로그인</button>
 </form><p id="status" role="status"></p></div>`
 const send=$('send'),mail=$('mail'),pin=$('pin'),status=$('status'),submit=$('submit')
 status.textContent=message
 send.onclick=async()=>{
  if(!mail.reportValidity())return
  send.disabled=true;status.textContent='발송 요청 중…'
  try{
   await post({op:'send',email:mail.value.trim()})
   status.textContent='허용된 주소로만 발송됩니다. 5분 안에 입력하세요. 메일이 없다면 스팸함과 발송 한도를 확인하세요.'
   pin.focus()
   const end=Date.now()+60000
   const update=()=>{const n=Math.ceil((end-Date.now())/1000);send.textContent=n>0?'다시 받기 · '+n+'초':'다시 받기';if(n<=0){clearInterval(interval);send.disabled=false}}
   clearInterval(interval);interval=setInterval(update,1000);update()
  }catch(e){status.textContent=e.message;send.disabled=false}
 }
 $('auth').onsubmit=async ev=>{
  ev.preventDefault()
  const gen=generation
  submit.disabled=true;status.textContent='인증 중…'
  try{
   const result=await post({op:'login',email:mail.value.trim(),pin:pin.value.trim(),remember:$('keep').checked})
   if(gen!==generation)return
   clearInterval(interval);pin.value=''
   let warn=false
   if(result.device){try{await saveDevice(result.device)}catch{warn=true}}
   else await storage('clear').catch(()=>{})
   if(gen!==generation)return
   await useSession(result,!!result.device&&!warn)
   if(warn)notify('기기 저장 실패 · 이번 접속에서만 로그인됩니다.')
  }catch(e){status.textContent=e.message;submit.disabled=false}
 }
}
async function useSession(r,keep){
 remembered=keep;token=r.token
 clearTimeout(expiry)
 expiry=setTimeout(()=>{reset();if(keep)boot();else start('다시 로그인하세요')},Math.min(3600000,Math.max(1000,r.until-Date.now())))
 app.innerHTML='<div class="box">보고서를 불러오고 있습니다…</div>'
 await reload()
}
async function boot(){
 if(self!==top){app.textContent='새 창에서 열어 주세요.';return}
 if(!configured()){app.textContent='config.js에 Apps Script 배포 주소를 입력하고 HTTPS에서 열어 주세요.';return}
 const gen=generation
 app.innerHTML='<div class="box">로그인 상태 확인 중…</div>'
 try{
  const r=await resume()
  if(gen!==generation)return
  if(r)return useSession(r,true)
 }catch(e){
  if(gen!==generation)return
  if(e.message.includes('로그인'))await storage('clear').catch(()=>{})
  return start('개인 기기 인증을 확인하지 못했습니다. 이메일로 로그인하세요.')
 }
 start()
}
function reset(){
 generation++;clearTimeout(expiry);clearInterval(interval);clearTimeout(timer);$('msg').textContent=''
 token='';remembered=false;D=null;current=null;tab=0;query='';filter='진행 중';admin=isSuper=false;owner=email=role=''
 modal.close();modal.replaceChildren();app.replaceChildren()
}
async function exitApp(message='',all=false){
 if(all&&!confirm('다른 기기의 로그인 유지 설정까지 모두 해제할까요?'))return
 const last=token
 reset()
 app.textContent='로그아웃 중…'
 let local=true
 await storage('clear').catch(()=>{local=false})
 try{
  if(last)await post({op:all?'logoutAll':'logout',token:last})
  start(message||(local?'로그아웃했습니다.':'브라우저 사이트 데이터도 삭제해 주세요.'))
 }catch{start('서버에서 로그아웃을 확인하지 못했습니다. 사이트 데이터를 지우고 다시 로그인해 모든 기기에서 로그아웃하세요.')}
}
window.addEventListener('pagehide',()=>reset())
window.addEventListener('pageshow',e=>{if(e.persisted)boot()})
async function reload(){
 const gen=generation
 try{
  notify('불러오는 중…')
  const r=await post({op:'load',token})
  if(gen!==generation)return
  D=r.d;admin=r.admin;isSuper=r.isSuper;owner=r.owner;role=r.role
  if(!admin&&tab===3)tab=0
  email=r.email;render();notify('새로고침 완료')
 }catch(e){if(gen===generation){reset();start(e.message)}}
}
const weekly=(k,id)=>D[3].find(r=>r[0]===day+'|'+k+'|'+id),names=r=>r[3].split(',').map(id=>D[1].find(t=>t[0]===id)?.[1]).filter(Boolean).join(', ')||r[17]||'미배정'
function progress(r){let dates=r.slice(10,14);for(let w of D[3])if(w[2]==='M'&&w[3]===r[0]&&w[5]&&(!dates[w[5]-1]||dates[w[5]-1]>w[1]))dates[w[5]-1]=w[1];return dates}
function opts(a,x){return a.map(v=>'<option '+(x===v?'selected':'')+' value="'+esc(v)+'">'+esc(v||'선택 안 함')+'</option>').join('')}
const states=['진행 중','장결자','파송','보관']
function render(){
let active=D[0].filter(r=>r[2]==='진행 중'),w=D[3].filter(r=>r[1]===day),att=w.filter(r=>r[2]==='M'&&r[4]==='참석').length
app.innerHTML='<header><h1>🌿 새가족 보고서</h1><span class="chip yes">'+esc(role)+'</span><div class="row">'+('<button data-action="reload">새로고침</button><button data-action="logout">로그아웃</button>')+'</div></header><details class="user"><summary>'+esc(email)+' · '+(remembered?'개인 기기':'이번 접속만')+'</summary><button data-action="all">모든 기기 로그아웃</button><p>다른 기기의 로그인 유지를 해제하고 모든 세션을 종료합니다.</p></details><section style="margin-bottom:14px"><b>주일</b><button data-action="prev">‹</button><input type="date" value="'+day+'" data-date><button data-action="next">›</button><button data-action="today">이번 주</button></section><section class="hero"><svg width="215" height="125" viewBox="0 0 215 125"><circle cx="157" cy="49" r="33" fill="#fde9a8"/><path d="M0 125Q60 10 170 101L215 125" fill="#76cc96"/><path d="M60 125Q160 41 230 75V125" fill="#b9e8bd"/></svg>'+[['진행 중',active.length],['예배 참석',att],['교육 참석',w.filter(r=>r[2]==='M'&&r[5]).length],['주일 보고',w.filter(r=>r[2]==='T').length]].map(([l,n])=>'<div><small>'+l+'</small><strong>'+n+'</strong></div>').join('')+'</section><nav>'+['새가족','섬김이 보고','통계',...(admin?['관리']:[])].map((t,i)=>'<button class="'+(i===tab?'on':'')+'" data-action="tab:'+i+'">'+t+'</button>').join('')+'</nav><div id="tools"></div><div id="list"></div>'
if(!tab)$('tools').innerHTML='<section><input class="grow" placeholder="이름 · 섬김이 검색" value="'+esc(query)+'" data-search><select data-filter>'+opts([...states,'전체','확인 필요'],filter)+'</select><button class="save" data-action="profile:-1">＋ 등록</button></section>'
list()
}
function pick(s){if(s)day=shift(s,-new Date(s).getUTCDay());render()}
function move(n){day=shift(day,n);render()}
function list(){
let html=''
if(tab===0)D[0].forEach((r,i)=>{
if(!(filter==='전체'||filter===r[2]||filter==='확인 필요'&&(r[17]||!r[1]))||!(r[1]+' '+names(r)).includes(query.trim()))return
let w=weekly('M',r[0]),p=progress(r)
html+='<article><div class="grow"><b>'+esc(r[1]||'이름 확인')+'</b> <small>'+esc(r[8])+'</small><p>'+esc(names(r))+' · '+esc(r[2])+'</p></div><div class="progress">'+p.map((v,j)=>'<span class="chip '+(v?'yes':'')+'" title="'+esc(v)+'">'+(j+1)+'과 '+(v?'✓':'')+'</span>').join('')+' <small>'+(p.every(Boolean)?'수료':p.filter(Boolean).length*25+'%')+'</small></div><button data-action="profile:'+i+'">상세</button><button class="'+(w?'yes':'on')+'" data-action="report:0:'+i+'">'+(w?esc(w[4])+(w[5]?' · '+w[5]+'과':''):'출석 체크')+'</button>'+(w?.[9]?'<p style="width:100%">'+esc(w[9])+'</p>':'')+'</article>'})
if(tab===1)D[1].forEach((r,i)=>{let w=weekly('T',r[0]);if(r[2]!=='활동'&&!w)return
html+='<article><div class="grow"><b>'+esc(r[1])+'</b><p>'+(w?esc(w[4])+' · 성경 '+esc(w[6]||'–')+' · QT '+esc(w[7]||'–')+'\n기도제목 '+esc(w[8])+'\n동정 '+esc(w[9]):'미작성')+'</p></div><button data-action="report:1:'+i+'">'+(w?'수정':'보고서 작성')+'</button></article>'})
if(tab===2){let month=day.slice(0,7),a=D[0].filter(r=>r[2]!=='보관')
html='<h2>'+month+' 월간 현황</h2>'+[['등록',a.filter(r=>r[4].startsWith(month)).length],['수료',a.filter(r=>progress(r).every(Boolean)&&progress(r).sort().pop().startsWith(month)).length],['파송',a.filter(r=>r[9].startsWith(month)).length]].map(([l,n])=>'<article>'+l+' <b>'+n+'명</b></article>').join('')+'<h2>주일별 기록</h2>'+[...new Set(D[3].map(r=>r[1]))].sort().reverse().map(d=>'<article><b>'+esc(d)+'</b> 예배 '+D[3].filter(r=>r[1]===d&&r[2]==='M'&&r[4]==='참석').length+'명 · 보고 '+D[3].filter(r=>r[1]===d&&r[2]==='T').length+'건</article>').join('')}
if(tab===3&&admin){
 html='<h2>접근 계정 <button data-action="manage:4:-1">＋ 계정 추가</button></h2>'+
 '<article><div class="grow"><b>슈퍼 관리자</b><p>'+esc(owner)+'</p></div><span class="chip yes">고정 · 1명</span></article>'+
 '<p>'+(isSuper?'계정에서 역할을 변경하세요. 관리자를 섬김이로 변경하면 일반 접근은 유지됩니다.':'섬김이 계정을 추가하거나 차단할 수 있습니다. 관리자 지정은 슈퍼 관리자만 가능합니다.')+'</p>'
 for(const kind of ['관리자','섬김이']){
  const group=D[4].map((r,n)=>({r,n})).filter(x=>x.r[3]===kind)
  html+='<h2>'+kind+' · '+group.length+'명</h2>'
  for(const {r,n} of group){
   html+='<article><div class="grow" style="overflow-wrap:anywhere"><b>'+esc(r[1]||r[0])+'</b><p>'+esc(r[0])+'</p></div><span class="chip '+(r[2]==='허용'?'yes':'warn')+'">'+esc(r[2])+'</span>'+
   (isSuper||kind==='섬김이'?'<button data-action="manage:4:'+n+'">변경</button>':'')+'</article>'
  }
 }
 html+='<h2>섬김이 명단 <button data-action="manage:1:-1">＋ 추가</button></h2><p>활동 중지 후에도 기존 보고서는 유지됩니다. 접근 차단은 계정에서 따로 설정하세요.</p>'+
 D[1].map((r,n)=>'<article><div class="grow">'+esc(r[1])+'</div><button data-action="manage:1:'+n+'">'+esc(r[2])+' · 변경</button></article>').join('')
}
$('list').innerHTML=html||'<article>표시할 기록이 없습니다.</article>'
}
function field(i,l,type='text',wide=false){let v=current[i]||'',attr=' name="f'+i+'"'
return '<label class="'+(wide?'wide':'')+'">'+l+(Array.isArray(type)?'<select'+attr+'>'+opts(type,v)+'</select>':type==='memo'?'<textarea'+attr+'>'+esc(v)+'</textarea>':'<input'+attr+' type="'+type+'" value="'+esc(v)+'" '+(type==='number'?'min="0"':'')+'>')+'</label>'}
let current
function edit(i,n,r,title,build){
current=r.slice();let old=n<0?null:r.slice()
modal.innerHTML='<h2>'+esc(title)+'</h2><form id="editor">'+build()+'<div class="wide row actions"><button type="button" data-action="close">취소</button><button class="grow save">저장</button></div><p class="wide" id="err"></p></form>'
$('editor').onsubmit=async ev=>{
ev.preventDefault();let f=new FormData(ev.target),row=current.slice()
for(let [k,v] of f)if(k.startsWith('f'))row[+k.slice(1)]=v.trim()
if(i===0){row[3]=f.getAll('team').join(',');if(row[3])row[17]='';if(row[2]==='파송'&&!row[9])row[9]=day}
if(i<2&&!row[1])return $('err').textContent='이름을 입력하세요.'
if(i===4){
 row[0]=row[0].trim().toLowerCase()
 if(row[3]==='관리자' && row[2]==='허용' && (old?.[3]!=='관리자'||old?.[2]!=='허용')&&!confirm(row[0]+' 계정에 관리자 권한을 부여할까요?'))return
}
let btn=ev.target.querySelector('.save');btn.disabled=true
try{
const gen=generation
row=await post({op:'save',token,i,row,old})
if(gen!==generation)return
if(n<0)D[i].push(row);else D[i][n]=row
modal.close();render();notify('저장했습니다')
}catch(e){if(!token)return;if(e.message.includes('로그인')){reset();return start(e.message)}if($('err'))$('err').textContent=e.message;btn.disabled=false}
}
modal.showModal()
}
function profile(n){
let r=D[0][n]||[crypto.randomUUID(),'','진행 중','',day,day,...Array(12).fill('')]
edit(0,n,r,'새가족 '+(n<0?'등록':'상세'),()=>field(1,'이름')+field(2,'상태',admin?states:states.slice(0,3))+field(4,'등록일','date')+field(5,'첫 방문','date')+field(6,'전화번호','tel')+field(7,'생년월일','date')+field(8,'캠',['','기도캠','찬양캠','말씀캠'])+field(9,'파송일','date')+
'<div class="wide"><b>담당 섬김이</b><p>'+esc(r[17])+'</p>'+D[1].filter(t=>t[2]==='활동'||r[3].includes(t[0])).map(t=>'<label class="chip"><input type="checkbox" name="team" value="'+esc(t[0])+'" '+(r[3].includes(t[0])?'checked':'')+'>'+esc(t[1])+'</label>').join('')+'</div><div class="wide">교육 이수일<p>주일 출석은 해당 주일에서 수정하세요.</p>'+progress(r).map((v,j)=>'<span class="chip">'+(j+1)+'과 '+esc(v||'–')+'</span>').join('')+'</div><details class="wide"><summary>이전 교육일 수정</summary>'+[10,11,12,13].map(j=>field(j,(j-9)+'과','date')).join('')+'</details>'+field(14,'특이사항 및 동정','memo',true)+field(15,'비고','memo',true)+(r[16].startsWith('https://app.notion.com/p/')?'<a target="_blank" rel="noopener" href="'+esc(r[16])+'">노션 원문</a>':''))
}
function report(i,n){
let r=D[i][n],k=i?'T':'M',w=weekly(k,r[0]),p=i?[]:progress(r),last=D[3].filter(v=>v[3]===r[0]&&v[1]<day&&v[5]).sort((a,b)=>b[1].localeCompare(a[1]))[0]
let v=w||[[day,k,r[0]].join('|'),day,k,r[0],'참석','','','','','',email]
edit(3,D[3].indexOf(w),v,r[1]+' · '+day,()=>field(4,'예배',['참석','결석','미확인'])+(i?field(6,'성경','number')+field(7,'QT','number')+field(8,'기도제목','memo',true):field(5,'교육 참석 과목',['','1','2','3','4'])+'<p class="wide">과목을 비우면 교육 불참으로 기록합니다. '+(p.every(Boolean)?'이미 수료했습니다.':last?'직전 '+esc(last[5])+'과 → 다음 '+(+last[5]%4+1)+'과':'처음 참여하는 과목부터 선택하세요.')+'</p>')+field(9,'동정 · 특이사항','memo',true))
}
function manage(i,n){let r=D[i][n]||(i===1?[crypto.randomUUID(),'','활동']:['','','허용','섬김이'])
edit(i,n,r,i===1?'섬김이 관리':'접근 계정 관리',()=>(i===4?(n<0?field(0,'이메일','email',true):'<p class="wide">'+esc(r[0])+'</p>'):'')+field(1,'이름')+field(2,'상태',i===1?['활동','중지']:['허용','차단'])+
(i===4&&isSuper?field(3,'역할',['섬김이','관리자'],true)+'<p class="wide">관리자는 섬김이 접근 허용·차단, 명단 관리, 새가족 보관을 할 수 있습니다.</p>':''))}

document.addEventListener('click',ev=>{
 const b=ev.target.closest('button[data-action]')
 if(!b||!D)return
 const [key,...args]=b.dataset.action.split(':')
 const actions={reload,logout:()=>exitApp(),all:()=>exitApp("",true),prev:()=>move(-7),next:()=>move(7),today:()=>pick(today),
 tab:i=>{tab=i;query='';render()},close:()=>modal.close(),manage,report,profile}
 if(Object.hasOwn(actions,key))actions[key](...args.map(Number))
})
document.addEventListener('input',e=>{if(e.target.matches('[data-search]')){query=e.target.value;list()}})
document.addEventListener('change',e=>{
 if(e.target.matches('[data-filter]')){filter=e.target.value;list()}
 if(e.target.matches('[data-date]'))pick(e.target.value)
})
boot()

})()
