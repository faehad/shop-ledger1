// Pure ledger rules. Each op changes a copy of the state; a thrown code means nothing is saved.
export const empty = () => ({app:'shop-ledger',v:1,seq:0,items:[],stock_in:[],sales:[],adjustments:[],monthly_locks:{},backup_logs:{},lastSeen:'',lastExport:''});
export const day = (d=new Date()) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export const round = n => Math.round(n*1000)/1000; // 3 decimals everywhere
const must = (ok,code) => { if(!ok) throw new Error(code); };
const WHOLE = ['piece','pack'];
function num(v,unit){
  const n = round(Number(v));
  must(Number.isFinite(n) && n!==0 && Math.abs(n)<1e9,'bad');
  must(!WHOLE.includes(unit) || Number.isInteger(n),'whole');
  return n;
}
const item = (s,id) => { const i=s.items.find(x=>x.id===+id); must(i,'noitem'); return i; };
function move(i,delta){
  const q=round(i.quantity+delta); must(q>=0,'neg');
  i.quantity=q; i.updated_at=new Date().toISOString();
}
const locked = (s,date,today) => date.slice(0,7)<today.slice(0,7) || s.monthly_locks[date.slice(0,7)]?.status==='LOCKED';

export const ops = {
  saveItem(s,{id,name,unit,opening},today){
    name=String(name).trim(); must(name,'name');
    must(['piece','pack','kg','m','L'].includes(unit),'bad');
    must(!s.items.some(x=>x.id!==+id && x.name.toLowerCase()===name.toLowerCase()),'dup');
    if(id){
      const i=item(s,id);
      must(i.unit===unit || !['stock_in','sales','adjustments'].some(t=>s[t].some(r=>r.item_id===i.id)),'unit');
      Object.assign(i,{name,unit,updated_at:new Date().toISOString()});
    } else {
      const i={id:++s.seq,name,unit,quantity:0,updated_at:new Date().toISOString()};
      s.items.push(i);
      if(Number(opening)) ops.adjust(s,{item_id:i.id,delta:opening,reason:'Opening stock'},today);
    }
  },
  record(s,{type,item_id,qty,date,note},today){
    must(type==='sales'||type==='stock_in','bad');
    const i=item(s,item_id), n=num(qty,i.unit); must(n>0,'bad');
    must(/^\d{4}-\d\d-\d\d$/.test(date) && date<=today,'date'); must(!locked(s,date,today),'locked');
    move(i, type==='sales'?-n:n);
    s[type].push({id:++s.seq,item_id:i.id,[type==='sales'?'sold_qty':'added_qty']:n,[type==='sales'?'sold_at':'received_at']:date,note:note||''});
  },
  // qty null voids the row
  amend(s,{type,id,qty},today){
    const r=s[type].find(x=>x.id===id); must(r,'bad');
    const k=type==='sales'?'sold_qty':'added_qty';
    must(!locked(s,r.sold_at||r.received_at,today),'locked');
    const i=item(s,r.item_id), n=qty===null?0:num(qty,i.unit); must(n>=0,'bad');
    move(i,(type==='sales'?-1:1)*(n-r[k]));
    if(qty===null) s[type].splice(s[type].indexOf(r),1); else r[k]=n;
  },
  adjust(s,{item_id,delta,reason,target_month},today){
    const i=item(s,item_id), n=num(delta,i.unit);
    must(String(reason||'').trim(),'reason');
    move(i,n);
    s.adjustments.push({id:++s.seq,item_id:i.id,delta_qty:n,reason:reason.trim(),target_month:target_month||null,date:today,created_at:new Date().toISOString()});
  }
};

export const rows = (s,prefix) => ['stock_in','sales','adjustments'].flatMap(type =>
  s[type].map(r=>({...r,type,date:r.sold_at||r.received_at||r.date,qty:r.sold_qty??r.added_qty??r.delta_qty}))
).filter(r=>r.date.startsWith(prefix));

// Locks every past month once, including empty ones. Returns the newly locked months.
export function rollover(s,today){
  const now=today.slice(0,7), done=[];
  if(today<s.lastSeen) return done; // clock went back: change nothing
  let m=Object.keys(s.monthly_locks).sort()[0] || (s.lastSeen||today).slice(0,7);
  for(;m<now;){
    if(s.monthly_locks[m]?.status!=='LOCKED'){
      const at=new Date().toISOString();
      s.monthly_locks[m]={year_month:m,status:'LOCKED',locked_at:at};
      s.backup_logs[m]={year_month:m,file_name:`shop_ledger_${m}.json`,tx_count:rows(s,m).length,exported_at:at,status:'LOCAL_READY'};
      done.push(m);
    }
    const [y,mm]=m.split('-').map(Number);
    m=day(new Date(y,mm,1)).slice(0,7);
  }
  s.monthly_locks[now] ||= {year_month:now,status:'OPEN',locked_at:null};
  s.lastSeen=today;
  return done;
}

// Full replace, never merge. Rejects files whose stock does not match their history.
export function validate(b){
  must(b?.app==='shop-ledger' && b.v===1 && ['items','stock_in','sales','adjustments'].every(k=>Array.isArray(b[k])),'file');
  must(b.monthly_locks && b.backup_logs && Number.isInteger(b.seq),'file');
  const ids=new Set(b.items.map(i=>i.id)), names=new Set(b.items.map(i=>String(i.name).toLowerCase()));
  must(ids.size===b.items.length && names.size===b.items.length,'file');
  const all=rows(b,'');
  must(all.every(r=>ids.has(r.item_id)),'file');
  for(const i of b.items){
    const sum=all.filter(r=>r.item_id===i.id).reduce((a,r)=>a+(r.type==='sales'?-r.qty:r.qty),0);
    must(i.quantity>=0 && round(sum)===i.quantity,'file');
  }
  return b;
}

export function csv(s){
  const cell=v=>{ let t=String(v??''); if(/^[=+@]/.test(t)) t="'"+t; return `"${t.replaceAll('"','""')}"`; };
  const names=new Map(s.items.map(i=>[i.id,i]));
  const all=rows(s,'').sort((a,b)=>a.date.localeCompare(b.date));
  const months=[...new Set([...Object.keys(s.monthly_locks),...all.map(r=>r.date.slice(0,7))])].sort();
  const out=months.flatMap(m=>[[`Month ${m}`],['date','type','item','unit','qty','note'],
    ...all.filter(r=>r.date.startsWith(m)).map(r=>[r.date,r.type,names.get(r.item_id).name,names.get(r.item_id).unit,r.qty,r.note||r.reason]),[]]);
  out.push(['Current stock'],...s.items.map(i=>[i.name,i.unit,i.quantity]));
  return '\ufeff'+out.map(r=>r.map(cell).join(',')).join('\r\n');
}
