// Live sync: one shared ledger per Google account, in Firebase Realtime Database.
const SDK='https://www.gstatic.com/firebasejs/13.5.1/';
const config={
  apiKey:'AIzaSyAzxFXquz1s7Ym9BHhmXD4vcddcX9dZ-yM',
  authDomain:'shop-ledger-519118.firebaseapp.com',
  databaseURL:'https://shop-ledger-519118-default-rtdb.europe-west1.firebasedatabase.app',
  projectId:'shop-ledger-519118',
  appId:'1:95612135234:web:42e0e35e55db285e414adb'
};
let A, D, auth, db, ref=null, stop=null, ready=false, online=false, local;

export async function start({getLocal,onUser,onData,onError}){
  local=getLocal;
  const [app,a,d]=await Promise.all(['app','auth','database'].map(n=>import(`${SDK}firebase-${n}.js`)));
  A=a; D=d;
  const fb=app.initializeApp(config);
  auth=A.getAuth(fb); db=D.getDatabase(fb);
  D.onValue(D.ref(db,'.info/connected'),s=>{ online=s.val()===true; });
  A.onAuthStateChanged(auth,user=>{
    stop?.(); stop=null; ref=null; ready=false;
    onUser(user);
    if(!user) return;
    ref=D.ref(db,`users/${user.uid}/ledger`);
    stop=D.onValue(ref,s=>{
      const first=!ready; ready=true;
      onData(s.val()?JSON.parse(s.val()):null,first,user.uid);
    },onError);
  });
}
export const signIn=()=>A?A.signInWithPopup(auth,new A.GoogleAuthProvider()):Promise.reject(Error('offline'));
export const signOut=()=>A?.signOut(auth);

// Runs one change against the newest shared copy, so two phones cannot overwrite each other.
export async function change(fn){
  if(!ready||!online) throw Error('offline');
  let next, puts, err;
  const res=await D.runTransaction(ref,cur=>{
    err=null; puts=[];
    try{
      const old=cur?JSON.parse(cur):local();
      next=structuredClone(old);
      fn(next,{put:(v,k)=>puts.push([structuredClone(v),k])},old);
      if(cur===null && !next.items.length) return; // an empty phone never creates the shared copy
      return JSON.stringify(next);
    }catch(e){ err=e; }
  },{applyLocally:false});
  if(err) throw err;
  if(!res.committed && next.items.length) throw Error('offline');
  return {next,puts};
}
