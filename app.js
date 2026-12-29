import {empty,day,ops,rows,rollover,validate,csv,round} from './core.js';
import {tx} from './db.js';
import {t,errText} from './i18n.js';
let S=empty(), view='inv', lang='en', notice=false;
try{ lang=localStorage.lang||'en'; }catch{}
const $=q=>document.querySelector(q), T=k=>t(lang,k);
const h=v=>String(v).replace(/[&<>"]/g,c=>`&#${c.charCodeAt(0)};`);
const digits=v=>v.replace(/[٠-٩۰-۹]/g,c=>c.charCodeAt(0)&15).replace(/[٫,]/g,'.');
const say=m=>{ $('#msg').textContent=m; setTimeout(()=>$('#msg').textContent='',3000); };

// Prices (IQD per unit)
const P={log:['In and sales','هاتی و فرۆتی'],item:['Item','کەلوپەل'],kind:['Type','جۆر'],amt:['Total','کۆم'],buy:['Buy price per unit (IQD)','نرخێ کڕینێ (IQD)'],price:['Sell price per unit (IQD)','نرخێ فرۆتنێ (IQD)'],uprice:['Price per unit (empty = saved price)','نرخێ ئێک دانە'],total:['Total cost','کۆما کڕینێ'],value:['Stock value at buy price','بهایێ کۆگەهێ'],sales:['Sales money','پارێ فرۆتنێ'],bought:['Restock spending','پارێ کڕینێ'],profit:['Profit','قازانج'],missing:['Entries without a price are not fully counted.','تۆمارێن بێ نرخ ب تەمامی ناهێنە هژمارتن.'],badprice:['Enter a valid price.','نرخەکێ دروست بنڤیسە.']};
const L=k=>P[k][lang==='ku'?1:0];
const fmt=v=>v==null?'—':Number(v).toLocaleString('en-US')+' IQD';
const amount=v=>{ if(v==null||v==='') return null; const n=Number(v.replace(/[٠-٩۰-۹]/g,c=>c.charCodeAt(0)&15).replace(/[,٬\s]/g,'').replace('٫','.')); if(!(n>=0&&n<1e12)) throw Error('badprice'); return round(n); };
const priceField=(k,name)=>`<label>${L(k)}<input name="${name}" inputmode="decimal"></label>`;
const sum=list=>round(list.reduce((a,b)=>a+b,0));
function savePrices(s,op,a){
  if(op==='saveItem'){
    const i=a.id?s.items.find(x=>x.id===+a.id):s.items.at(-1);
    i.buy=amount(a.buy); i.price=amount(a.price);
  }
  if(op==='record'){
    const i=s.items.find(x=>x.id===+a.item_id), r=s[a.type].at(-1), u=amount(a.unit_price);
    if(a.type==='sales'){ r.unit_price=u??i.price??null; r.unit_cost=i.buy??null; }
    else { r.unit_cost=u??i.buy??null; if(u!=null) i.buy=u; }
  }
}

// Every change goes through here.
async function commit(fn){
  if(!node||!ready||!online){ say(g('net')); return false; }
  let err, next, puts=[];
  try{
    const res=await fb.runTransaction(node,cur=>{
      const old=cur?JSON.parse(cur.json):empty(), n=structuredClone(old);
      puts=[]; err=null; next=n;
      try{ fn(n,{put:(v,k)=>puts.push([structuredClone(v),k])},old); }catch(e){ err=e; return; }
      const json=JSON.stringify(n);
      return cur&&json===cur.json?undefined:{json};
    },{applyLocally:false});
    if(err) throw err;
    S=res.committed?JSON.parse(res.snapshot.val().json):next;
    await tx((x,kv)=>{ puts.forEach(([v,k])=>kv.put(v,k)); kv.put(S,'state'); });
    render(); return true;
  }catch(e){ say(P[e.message]?L(e.message):errText(lang,e.message)); return false; }
}
const run=(op,args)=>commit(s=>{ const d=day(); if(d<s.lastSeen) throw Error('clock'); rollover(s,d); ops[op](s,args,d); savePrices(s,op,args); });
const boot=()=>ready&&online&&commit((s,kv)=>{ const done=rollover(s,day()); done.forEach(m=>kv.put(structuredClone(s),'snap:'+m)); if(done.length) notice=true; });

const field=(label,name,attr='')=>`<label>${T(label)}<input name="${name}" ${attr}></label>`;
const qty=(name='qty')=>field('qty',name,'inputmode="decimal" required');
const picker=()=>`${field('search','find','type="search" autocomplete="off"')}<label><select name="item_id" size="5">${S.items.map(i=>`<option value="${i.id}">${h(i.name)}: ${i.quantity} ${i.unit}, ${fmt(i.price)}</option>`).join('')}</select></label>`;
const form=body=>`<form>${body}<button>${T('save')}</button></form>`;
const line=r=>{ const i=S.items.find(x=>x.id===r.item_id), open=r.type!=='adjustments'&&S.monthly_locks[r.date.slice(0,7)]?.status!=='LOCKED';
  return `<div class="row"><span>${h(i.name)}<br><small>${r.date}, ${T(r.type==='sales'?'sold':r.type==='stock_in'?'in':'adj')} ${h(r.reason||r.note||'')}</small></span><span class="tag">${r.qty} ${i.unit}</span>${r.type==='adjustments'?'':`<small>× ${fmt(r.type==='sales'?r.unit_price:r.unit_cost)}</small>`}${open?`<span><button data-edit="${r.type}:${r.id}">${T('edit')}</button> <button data-void="${r.type}:${r.id}">${T('void')}</button></span>`:''}</div>`; };
const total=(id,type,p)=>round(rows(S,p).filter(r=>r.item_id===id&&r.type===type).reduce((a,r)=>a+r.qty,0));

function logTable(m){
  const list=rows(S,m).filter(r=>r.type!=='adjustments').sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);
  const price=r=>r.type==='sales'?r.unit_price:r.unit_cost;
  const body=list.map(r=>{ const i=S.items.find(x=>x.id===r.item_id), sold=r.type==='sales', c=sold?'#2e9e5b':'#2f7fd6', open=S.monthly_locks[r.date.slice(0,7)]?.status!=='LOCKED';
    return `<tr style="background:${c}22"><td>${r.date}</td><td>${h(i.name)}</td><td><b style="background:${c};color:#fff;border-radius:4px;padding:2px 8px">${T(sold?'sold':'in')}</b></td><td>${r.qty} ${i.unit}</td><td>${fmt(price(r))}</td><td>${fmt(price(r)==null?null:round(r.qty*price(r)))}</td><td>${open?`<button data-edit="${r.type}:${r.id}">${T('edit')}</button> <button data-void="${r.type}:${r.id}">${T('void')}</button>`:''}</td></tr>`; }).join('');
  const totals=['stock_in','sales'].map(k=>`${T(k==='sales'?'sold':'in')}: ${fmt(sum(list.filter(r=>r.type===k).map(r=>r.qty*(price(r)||0))))}`).join('<br>');
  return `<p><b>${totals}</b></p><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;white-space:nowrap;text-align:start" border="1" cellpadding="6"><tr>${[T('date'),L('item'),L('kind'),T('qty'),L('price'),L('amt'),''].map(x=>`<th>${x}</th>`).join('')}</tr>${body}</table></div>`;
}
const views={
  log:()=>`${field('date','logmonth',`type="month" value="${day().slice(0,7)}"`)}<div id="log">${logTable(day().slice(0,7))}</div>`,
  inv:()=>`<p><b>${L('value')}: ${fmt(sum(S.items.map(i=>i.quantity*(i.buy||0))))}</b></p>${field('search','find','type="search"')}${S.items.map(i=>`<div class="row" data-name="${h(i.name.toLowerCase())}"><span>${h(i.name)}<br><small>${L('buy')}: ${fmt(i.buy)}<br>${L('price')}: ${fmt(i.price)}</small></span><span class="tag">${i.quantity} ${i.unit}</span><button data-item="${i.id}">${T('edit')}</button></div>`).join('')}
    <form><h3>${T('add')}</h3><input type="hidden" name="id">${field('name','name','required')}<label>${T('unit')}<select name="unit">${['piece','pack','kg','m','L'].map(u=>`<option>${u}</option>`).join('')}</select></label>${field('opening','opening','inputmode="decimal"')}${priceField('buy','buy')}${priceField('price','price')}<p id="total"></p><button>${T('save')}</button></form>`,
  sale:()=>form(picker()+qty()+priceField('uprice','unit_price')+field('note','note')),
  restock:()=>form(picker()+qty()+priceField('uprice','unit_price')+field('date','date',`type="date" value="${day()}" max="${day()}"`)+field('note','note')),
  adj:()=>form(picker()+qty('delta').replace('inputmode="decimal"','inputmode="text" placeholder="-2 / 5"')+field('reason','reason','required')+field('month','target_month','type="month"'))+rows(S,'').filter(r=>r.type==='adjustments').reverse().map(line).join(''),
  history:()=>`${field('date','month',`type="month" value="${day().slice(0,7)}"`)}${field('date','day','type="date"')}<div id="out"></div>`,
  backup:()=>`<p>${T('stored')}: ${S.items.length+rows(S,'').length}<br>${T('last')}: ${S.lastExport.slice(0,10)||T('never')}</p>
    <p><button data-do="json">${T('share')}</button> <button data-do="csv">${T('csv')}</button></p>${field('restore','file','type="file" accept=".json"')}<button data-do="undo">${T('undo')}</button>
    <h3>${T('records')}</h3>${Object.values(S.backup_logs).reverse().map(l=>`<div class="row"><span>${l.file_name} (${l.tx_count}) ${l.status}</span><button data-snap="${l.year_month}">⤓</button></div>`).join('')}`
};
function history(){
  const p=$('[name=day]').value||$('[name=month]').value, m=p.slice(0,7);
  const list=rows(S,p), sold=list.filter(r=>r.type==='sales'), got=list.filter(r=>r.type==='stock_in');
  const gap=sold.some(r=>r.unit_price==null||r.unit_cost==null)||got.some(r=>r.unit_cost==null);
  const summary=`<p><b>${L('sales')}: ${fmt(sum(sold.map(r=>r.qty*(r.unit_price||0))))}<br>${L('profit')}: ${fmt(sum(sold.filter(r=>r.unit_price!=null&&r.unit_cost!=null).map(r=>r.qty*(r.unit_price-r.unit_cost))))}<br>${L('bought')}: ${fmt(sum(got.map(r=>r.qty*(r.unit_cost||0))))}</b>${gap?`<br><small>${L('missing')}</small>`:''}</p>`;
  $('#out').innerHTML=summary+S.items.map(i=>`<div class="row"><span>${h(i.name)}</span><small>${T('stock')} ${i.quantity}, ${T('sold')} ${total(i.id,'sales',m)}, ${T('in')} ${total(i.id,'stock_in',m)}</small></div>`).join('')+'<hr>'+rows(S,p).reverse().map(line).join('');
}
function render(){
  document.documentElement.lang=lang==='ku'?'ku-Arab':'en';
  document.documentElement.dir=lang==='ku'?'rtl':'ltr';
  $('#title').textContent=T('title'); $('#lang').textContent=lang==='ku'?'English':'کوردی';
  const stale=Date.now()-Date.parse(S.lastExport||0)>7*864e5;
  $('#banner').innerHTML=(day()<S.lastSeen?`<p class="tag">${T('clock')}</p>`:'')+(notice||stale?`<p class="row"><span>${notice?T('banner')+' ':''}${T('last')}: ${S.lastExport.slice(0,10)||T('never')}, ${T('stored')}: ${S.items.length+rows(S,'').length}</span><button data-do="json">⤴</button></p>`:'');
  $('nav').innerHTML=Object.keys(views).map(k=>`<button data-view="${k}" class="${k===view?'on':''}">${k==='log'?L('log'):T(k)}</button>`).join('');
  $('nav').style.gridTemplateColumns='repeat(4,1fr)';
  $('main').innerHTML=views[view]();
  if(view==='history') history();
}
async function send(name,text,type){
  const file=new File([text],name,{type});
  try{
    if(navigator.canShare?.({files:[file]})) await navigator.share({files:[file]});
    else { const a=document.createElement('a'); a.href=URL.createObjectURL(file); a.download=name; a.click(); }
    return true;
  }catch{ return false; }
}
document.addEventListener('input',e=>{
  const {name,value}=e.target, q=value.toLowerCase();
  if(name==='find'){
    const sel=$('[name=item_id]');
    if(sel) [...sel.options].forEach(o=>o.hidden=!o.text.toLowerCase().includes(q)), sel.value='';
    else document.querySelectorAll('[data-name]').forEach(r=>r.hidden=!r.dataset.name.includes(q));
  }
  if(name==='buy'||name==='opening'){
    const f=e.target.form;
    try{ const b=amount(f.buy.value), n=amount(f.opening.value); $('#total').textContent=b!=null&&n!=null?`${L('total')}: ${fmt(round(b*n))}`:''; }catch{ $('#total').textContent=''; }
  }
  if(name==='logmonth') $('#log').innerHTML=logTable(value);
  if(name==='month') $('[name=day]').value='';
  if(name==='month'||name==='day') history();
});
document.addEventListener('submit',async e=>{
  e.preventDefault();
  const d=Object.fromEntries(new FormData(e.target));
  for(const k of ['qty','delta','opening']) if(d[k]) d[k]=digits(d[k]);
  const btn=e.target.querySelector('button'); btn.disabled=true;
  const ok=view==='inv'?await run('saveItem',d):view==='adj'?await run('adjust',d):
    await run('record',{...d,type:view==='sale'?'sales':'stock_in',date:d.date||day()});
  btn.disabled=false; if(ok) say(T('done'));
});
document.addEventListener('click',async e=>{
  const b=e.target.closest('button'); if(!b) return; const d=b.dataset;
  if(b.id==='lang'){ lang=lang==='en'?'ku':'en'; try{localStorage.lang=lang}catch{} render(); }
  if(d.view){ view=d.view; render(); }
  if(d.item){ const i=S.items.find(x=>x.id===+d.item), f=$('form'); f.id.value=i.id; f.elements.name.value=i.name; f.unit.value=i.unit; f.buy.value=i.buy??''; f.price.value=i.price??''; f.scrollIntoView(); }
  if(d.edit||d.void){
    const [type,id]=(d.edit||d.void).split(':');
    const v=d.edit?prompt(T('qty')):confirm(T('void')+'?')||undefined;
    if(v) run('amend',{type,id:+id,qty:d.edit?digits(v):null});
  }
  if(d.do==='json'||d.do==='csv'){
    const json=d.do==='json';
    if(await send(`shop_ledger_${day()}.${d.do}`,json?JSON.stringify(S):csv(S),json?'application/json':'text/csv') && json)
      commit(s=>{ s.lastExport=new Date().toISOString(); Object.values(s.backup_logs).forEach(l=>l.status='SHARED'); notice=false; });
  }
  if(d.snap) tx((s,kv)=>{ const r=kv.get('snap:'+d.snap); r.onsuccess=()=>b.snap=r.result; }).then(()=>b.snap&&send(`shop_ledger_${d.snap}.json`,JSON.stringify(b.snap),'application/json'));
  if(d.do==='undo' && confirm(T('undo')+'?')) tx((x,kv)=>{ const q=kv.get('safety'); q.onsuccess=()=>{ const old=q.result; if(old) setTimeout(()=>commit(c=>Object.assign(c,old,{lastSeen:c.lastSeen}))); }; });
});
document.addEventListener('change',async e=>{
  if(e.target.name!=='file') return;
  try{
    const data=validate(JSON.parse(await e.target.files[0].text()));
    if(confirm(T('confirm'))) await commit((s,kv,old)=>{
      kv.put(old,'safety');
      const seen=s.lastSeen;
      Object.assign(s,data,{lastSeen:seen});
      rollover(s,day());
    }) && say(T('done'));
  }catch{ say(T('file')); }
});
document.addEventListener('visibilitychange',()=>{ if(!document.hidden && day()!==S.lastSeen) boot(); });
navigator.storage?.persist?.();
navigator.serviceWorker?.register('./sw.js');
tx(x=>x).then(x=>{ if(x&&!ready) S=x; render(); });

// Live sync (Firebase) and Drive backup
var fb, node, ready=false, online=false, who='';
const FIREBASE={apiKey:'AIzaSyAzxFXquz1s7Ym9BHhmXD4vcddcX9dZ-yM',authDomain:'shop-ledger-519118.firebaseapp.com',databaseURL:'https://shop-ledger-519118-default-rtdb.europe-west1.firebasedatabase.app',projectId:'shop-ledger-519118',appId:'1:95612135234:web:42e0e35e55db285e414adb'};
const CLIENT_ID='95612135234-hqr1mobqq76m7bnd6qb76gc5qoackv34.apps.googleusercontent.com';
const SCOPE='https://www.googleapis.com/auth/drive.file';
const G={signin:['Sign in with Google','ب گووگل بچە ژوور'],out:['Sign out','دەرکەفتن'],up:['Back up to Google Drive','پاشەکەفت ل Google Drive'],down:['Restore latest from Drive','زڤراندن ژ Drive'],net:['Connect to the internet and try again.','ئینتەرنێتێ ڤەکە و دووبارە تاقی بکە.'],fail:['Google sign-in or Drive failed. Try again.','سەرنەکەفت. دووبارە تاقی بکە.'],denied:['This Gmail is not allowed.','ئەڤ Gmail ە نەهێتە قەبوولکرن.'],none:['No backup found in Drive.','چو پاشەکەفت ل Drive نینە.']};
const g=k=>G[k][lang==='ku'?1:0];
let token='', expires=0, client;
function loadGoogle(){
  if(window.google?.accounts) return;
  const el=document.createElement('script'); el.src='https://accounts.google.com/gsi/client'; el.onerror=()=>el.remove(); document.head.append(el);
}
function getToken(then){
  if(token&&Date.now()<expires) return then().catch(()=>say(g('fail')));
  if(!window.google?.accounts){ loadGoogle(); return alert(g('net')); }
  client=google.accounts.oauth2.initTokenClient({client_id:CLIENT_ID,scope:'email '+SCOPE,
    error_callback:()=>alert(g('fail')),
    callback:r=>{
      if(!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,SCOPE)) return alert(g('fail'));
      token=r.access_token; expires=Date.now()+(r.expires_in-60)*1000;
      then().catch(()=>alert(g('fail')));
    }});
  client.requestAccessToken();
}
async function api(url,opts={}){
  const r=await fetch('https://www.googleapis.com/'+url,{...opts,headers:{Authorization:'Bearer '+token,...opts.headers}});
  if(!r.ok){ if(r.status===401) token=''; throw Error('api'); }
  return r.json();
}
async function upload(){
  const form=new FormData();
  const name=`shop_ledger_${new Date().toISOString().replace(/[:.]/g,'-')}.json`;
  form.append('metadata',new Blob([JSON.stringify({name,mimeType:'application/json'})],{type:'application/json'}));
  form.append('file',new Blob([JSON.stringify(S)],{type:'application/json'}));
  await api('upload/drive/v3/files?uploadType=multipart',{method:'POST',body:form});
  await commit(s=>{ s.lastExport=new Date().toISOString(); Object.values(s.backup_logs).forEach(l=>l.status='SHARED'); notice=false; });
  say(T('done'));
}
async function download(){
  const q=encodeURIComponent("name contains 'shop_ledger_' and trashed=false");
  const {files}=await api(`drive/v3/files?q=${q}&orderBy=createdTime%20desc&pageSize=1`);
  if(!files.length) return say(g('none'));
  let data;
  try{ data=validate(await api(`drive/v3/files/${files[0].id}?alt=media`)); }catch{ return say(T('file')); }
  if(!confirm(`${T('confirm')}\n${files[0].name}`)) return;
  if(await commit((s,kv,old)=>{ kv.put(old,'safety'); const seen=s.lastSeen; Object.assign(s,data,{lastSeen:seen}); rollover(s,day()); })) say(T('done'));
}
const oldBackup=views.backup;
views.backup=()=>`<p>${h(who)} <button data-g="out">${g('out')}</button></p><p><button data-g="up">${g('up')}</button> <button data-g="down">${g('down')}</button></p>${oldBackup()}`;
function gate(){
  if($('#gate')) return;
  const el=document.createElement('div'); el.id='gate';
  el.style.cssText='position:fixed;inset:0;z-index:20;background:var(--bg);display:flex;align-items:center;justify-content:center';
  el.innerHTML=`<button data-g="signin">${g('signin')}</button>`;
  document.body.append(el);
}
// redraw without losing what is being typed
function refresh(){
  const kept=[...document.querySelectorAll('main [name]')].filter(e=>e.type!=='file').map(e=>[e.name,e.value]);
  const focus=document.activeElement?.name;
  render();
  kept.forEach(([n,v])=>{ const e=$(`main [name="${n}"]`); if(e) e.value=v; });
  if(view==='history') history();
  if(view==='log') $('#log').innerHTML=logTable($('[name=logmonth]').value);
  if(focus) $(`main [name="${focus}"]`)?.focus();
}
async function received(snap){
  const val=snap.val(), first=!ready;
  ready=true;
  const local=await tx(x=>x);
  if(!val){
    if(first&&local?.items.length) await fb.runTransaction(node,cur=>cur?undefined:{json:JSON.stringify(local)});
    else { S=empty(); refresh(); }
    return;
  }
  const next=JSON.parse(val.json), changed=val.json!==JSON.stringify(S);
  await tx((x,kv)=>{ if(first&&x?.items.length&&JSON.stringify(x)!==val.json) kv.put(x,'safety'); kv.put(next,'state'); });
  S=next;
  if(changed) refresh();
  if(first) boot();
}
async function start(){
  const V='https://www.gstatic.com/firebasejs/10.14.1/';
  const [app,auth,db]=await Promise.all(['app','auth','database'].map(n=>import(`${V}firebase-${n}.js`)));
  const core=app.initializeApp(FIREBASE), data=db.getDatabase(core);
  fb={...auth,...db,auth:auth.getAuth(core)};
  db.onValue(db.ref(data,'.info/connected'),c=>{ online=c.val()===true; if(online) boot(); });
  let stop;
  auth.onAuthStateChanged(fb.auth,u=>{
    stop?.(); stop=null; ready=false; node=null; who=u?.email||'';
    if(!u) return gate();
    $('#gate')?.remove();
    node=db.ref(data,'ledgers/'+u.uid);
    stop=db.onValue(node,received,()=>{ alert(g('denied')); auth.signOut(fb.auth); });
    render();
  });
}
document.addEventListener('click',e=>{
  const k=e.target.closest('button')?.dataset.g; if(!k) return;
  if(k==='signin'){
    if(!fb) return alert(g('net'));
    fb.signInWithPopup(fb.auth,new fb.GoogleAuthProvider()).catch(err=>alert(g('fail')+' '+(err.code||'')));
  }
  if(k==='up') getToken(upload);
  if(k==='down') getToken(download);
  if(k==='out') fb?.signOut(fb.auth);
});
gate();
loadGoogle();
start().catch(()=>{ $('#gate')?.remove(); say(g('net')); });
