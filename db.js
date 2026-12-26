// The ledger is one IndexedDB record; one readwrite transaction per change makes it atomic.
const open = () => new Promise((ok,no)=>{
  const r=indexedDB.open('shop-ledger',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('kv');
  r.onsuccess=()=>ok(r.result); r.onerror=()=>no(r.error);
});
let dbp;
export async function tx(fn){
  const db=await (dbp ||= open());
  return new Promise((ok,no)=>{
    const t=db.transaction('kv','readwrite'), kv=t.objectStore('kv'); let out,err;
    const g=kv.get('state');
    g.onsuccess=()=>{ try{ out=fn(g.result,kv); }catch(e){ err=e; t.abort(); } };
    t.oncomplete=()=>ok(out);
    t.onabort=()=>no(err||t.error);
  });
}
