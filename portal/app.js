/* =====================================================================
   PRIME LIFE DIAGNOSTICS – PATIENT PORTAL
   Live version: data is stored in Supabase (UK, London region).
   ===================================================================== */
const CFG = window.PORTAL_CONFIG || {};
const BUCKET = "patient-files";
const SITE_URL = CFG.siteUrl || (location.origin + location.pathname);   // where email links (confirm, reset) should open
const NB = (window.NativeBridge && window.NativeBridge.isNative) ? window.NativeBridge : null;   // set only inside the phone app
const CLINIC_EMAIL = "info@primelifediagnostics.co.uk";
const CLINIC_PHONE = "01302 203565";
const IDLE_MINUTES = 30;               // automatic sign-out after inactivity
const pendingPatient = new URLSearchParams(location.search).get("patient");   // "Patient record" button in the Bookings manager
const pendingBookings = new URLSearchParams(location.search).get("tab")==="bookings";   // /portal/?tab=bookings opens straight on Bookings
const LINK_HASH = location.hash;       // read now: Supabase clears the email-link details from the address as it starts
let sb = null;
if (CFG.supabaseUrl && CFG.supabaseKey && window.supabase) {
  sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
}

/* ---------- app state ---------- */
let role = null;            // 'patient' | 'clinic'
let me = null;              // patient object (patient) or {name, role, user_id} (staff)
let staffList = [];         // for the doctor dropdown
let page = "dashboard", ctx = {};
const db = { patients: [] };

/* ---------- small helpers ---------- */
function $(id){return document.getElementById(id)}
function toast(t){const el=$("toast");el.textContent=t;el.classList.add("show");clearTimeout(el._t);el._t=setTimeout(()=>el.classList.remove("show"),3200)}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function dt(d){if(!d)return"–";return new Date(d).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"})}
function initials(n){return (n||"").replace(/^Dr\.?\s*/,"").split(/\s+/).filter(Boolean).map(w=>w[0]).join("").slice(0,2).toUpperCase()}
function ukDate(iso){if(!iso)return"–";const [y,m,d]=iso.slice(0,10).split("-");return `${d}/${m}/${y}`}
function isoFromUk(d){const m=(d||"").match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);if(!m)return null;let y=m[3];if(y.length===2)y=(+y>40?"19":"20")+y;return `${y}-${m[2].padStart(2,"0")}-${m[1].padStart(2,"0")}`}
function today(){return new Date().toISOString().slice(0,10)}
function safeName(n){return (n||"file").replace(/[^A-Za-z0-9._-]+/g,"_").slice(-80)}
function uid(){return (crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random().toString(16).slice(2))}
function must(res,what){if(res.error){console.error(what,res.error);throw new Error((what?what+": ":"")+res.error.message)}return res.data}
function busy(on,msg){const b=$("busy");if(!b)return;b.classList.toggle("hidden",!on);if(msg)$("busyMsg").textContent=msg}
async function guard(fn,msg){try{busy(true,msg||"Saving…");return await fn()}catch(e){toast(e.message||"Something went wrong");console.error(e)}finally{busy(false)}}
async function audit(action,o={}){try{if(sb)await sb.from("audit_log").insert({action,patient_id:o.patient_id||null,report_id:o.report_id||null,details:o.details||null,user_id:(await sb.auth.getUser()).data.user?.id})}catch(e){}}

/* =====================================================================
   SIGN-IN SCREENS
   ===================================================================== */
function showScreen(id){["scrSignin","scrSignup","scrForgot","scrReset","scrSetup","scrMfa","scrMsg"].forEach(s=>$(s).classList.toggle("hidden",s!==id))}
function showLogin(){$("app").classList.add("hidden");$("login").classList.remove("hidden");const li=$("loginInstall");if(li)li.innerHTML=installBanner()}
function resetZoom(){  // undo any zoom iPhone applied while typing
  try{ if(document.activeElement&&document.activeElement.blur) document.activeElement.blur();
    const m=document.querySelector('meta[name="viewport"]'); if(!m) return; const orig=m.getAttribute("content");
    m.setAttribute("content","width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover");
    setTimeout(()=>{m.setAttribute("content",orig);window.scrollTo(0,0)},80);
  }catch(e){}
}
function showApp(){$("login").classList.add("hidden");$("app").classList.remove("hidden");resetZoom()}
function loginMsg(title,body,back=true){$("msgTitle").textContent=title;$("msgBody").innerHTML=body;$("msgBack").classList.toggle("hidden",!back);showScreen("scrMsg")}
function setTab(t){$("tabIn").classList.toggle("on",t==="in");$("tabUp").classList.toggle("on",t==="up");showScreen(t==="in"?"scrSignin":"scrSignup")}

async function doSignIn(e){
  e.preventDefault();
  const email=$("inEmail").value.trim(), pw=$("inPw").value;
  await guard(async()=>{
    must(await sb.auth.signInWithPassword({email,password:pw}),"Sign-in failed");
    $("inPw").value="";
    await afterSignIn();
  },"Signing in…");
}
async function doSignUp(e){
  e.preventDefault();
  const email=$("upEmail").value.trim(), pw=$("upPw").value, pw2=$("upPw2").value;
  if(pw.length<10) return toast("Please choose a password of at least 10 characters.");
  if(pw!==pw2) return toast("The two passwords don't match.");
  await guard(async()=>{
    must(await sb.auth.signUp({email,password:pw,options:{emailRedirectTo:SITE_URL}}),"Couldn't create account");
    loginMsg("Check your email",`We've sent a confirmation link to <b>${esc(email)}</b>. Click it to activate your account, then come back here to sign in.<br><br><span class="small muted">Please use the same email address you gave the clinic, so your results can be linked to your account.</span>`);
  },"Creating account…");
}
async function doForgot(e){
  e.preventDefault();
  const email=$("fgEmail").value.trim();
  await guard(async()=>{
    must(await sb.auth.resetPasswordForEmail(email,{redirectTo:SITE_URL}),"Couldn't send reset email");
    loginMsg("Check your email",`If an account exists for <b>${esc(email)}</b>, we've sent a link to reset your password.`);
  },"Sending…");
}
async function doReset(e){
  e.preventDefault();
  const pw=$("rsPw").value; if(pw.length<10) return toast("Please choose a password of at least 10 characters.");
  await guard(async()=>{must(await sb.auth.updateUser({password:pw}),"Couldn't update password");toast("Password updated.");await afterSignIn()},"Updating…");
}

function showReset(){$("rsPw").value="";showLogin();showScreen("scrReset")}
// Supabase refuses a password change until the code has been entered, so ask for it first.
async function startReset(){if(await needsMfaCode()) return startMfa(showReset);showReset()}

/* ---------- "Set up your results portal" link from the booking email (?setup=<token>) ---------- */
let setupToken=null;
async function setupCall(body){
  const r=await fetch(`${CFG.supabaseUrl}/functions/v1/portal-setup`,{method:"POST",headers:{"Content-Type":"application/json",apikey:CFG.supabaseKey},body:JSON.stringify(body)});
  const d=await r.json().catch(()=>({}));
  if(!r.ok&&!d.state) throw new Error(d.error||"Something went wrong – please try again.");
  return d;
}
function setupHasAccount(email){
  setTab("in"); if(email) $("inEmail").value=email;
  loginMsg("You already have a portal account",`An account already exists for <b>${esc(email||"your email")}</b>. Please sign in – if you've forgotten your password, use <b>Forgotten your password?</b> on the sign-in screen.`);
}
async function startSetup(token){
  setupToken=token; showLogin();
  try{
    busy(true,"Checking your link…");
    const d=await setupCall({action:"check",token});
    if(d.state==="ready"){
      try{await sb.auth.signOut()}catch(e){}
      $("suEmail").value=d.email; $("setupTitle").textContent=d.first_name?`Hi ${d.first_name}, set up your results portal`:"Set up your results portal";
      showScreen("scrSetup"); setTimeout(()=>$("suPw").focus(),50);
    } else if(d.state==="has_account") setupHasAccount(d.email);
    else { setTab("up"); loginMsg("This link has expired or been used",`No problem – you can still create your account. Choose <b>Create account</b> and use the same email address you booked with.<br><br>Any questions, call us on <b>${CLINIC_PHONE}</b>.`); }
  }catch(e){loginMsg("Something went wrong",esc(e.message))}
  finally{busy(false)}
}
async function doSetup(e){
  e.preventDefault();
  const pw=$("suPw").value, pw2=$("suPw2").value, email=$("suEmail").value;
  if(pw.length<10) return toast("Please choose a password of at least 10 characters.");
  if(pw!==pw2) return toast("The two passwords don't match.");
  await guard(async()=>{
    const d=await setupCall({action:"create",token:setupToken,password:pw});
    if(d.state==="has_account") return setupHasAccount(d.email||email);
    if(!d.ok) throw new Error(d.error||"Couldn't create your account");
    must(await sb.auth.signInWithPassword({email:d.email||email,password:pw}),"Sign-in failed");
    $("suPw").value="";$("suPw2").value="";setupToken=null;
    toast("Your portal account is ready.");
    await afterSignIn();
  },"Creating your account…");
}

/* ---------- two-factor (required for staff, and for any login that has it set up) ---------- */
let mfaFactorId=null;
let mfaNext=null;          // what to open once the code is accepted (default: the portal)
async function needsMfaCode(){const a=must(await sb.auth.mfa.getAuthenticatorAssuranceLevel(),"2FA");return a.nextLevel==="aal2"&&a.currentLevel!=="aal2"}
async function startMfa(next){
  mfaNext=next||null;
  const f=must(await sb.auth.mfa.listFactors(),"2FA");
  const verified=(f.totp||[]).filter(x=>x.status==="verified");
  if(verified.length){
    mfaFactorId=verified[0].id;
    $("mfaTitle").textContent="Enter your security code";
    $("mfaBody").innerHTML="Open your authenticator app (e.g. Google Authenticator or Microsoft Authenticator) and enter the 6-digit code for <b>Prime Life portal</b>.";
    $("mfaQr").innerHTML="";
  } else {
    for(const x of (f.all||[])) if(x.status!=="verified") await sb.auth.mfa.unenroll({factorId:x.id});
    const en=must(await sb.auth.mfa.enroll({factorType:"totp",friendlyName:"Prime Life portal"}),"2FA setup");
    mfaFactorId=en.id;
    $("mfaTitle").textContent="Set up two-factor login";
    $("mfaBody").innerHTML="Staff accounts need a second step to protect patient data. Install an authenticator app on your phone (Google Authenticator or Microsoft Authenticator), scan this code, then enter the 6-digit code it shows.";
    $("mfaQr").innerHTML=`<img src="${en.totp.qr_code}" alt="QR code" style="width:180px;height:180px;display:block;margin:6px auto"><div class="small muted" style="text-align:center;word-break:break-all">Can't scan? Enter this key: <b>${esc(en.totp.secret)}</b></div>`;
  }
  $("mfaCode").value="";showLogin();showScreen("scrMfa");setTimeout(()=>$("mfaCode").focus(),50);
}
async function doMfa(e){
  e.preventDefault();
  const code=$("mfaCode").value.replace(/\s/g,"");
  await guard(async()=>{must(await sb.auth.mfa.challengeAndVerify({factorId:mfaFactorId,code}),"That code didn't work");const next=mfaNext||afterSignIn;mfaNext=null;await next()},"Checking…");
}

/* ---------- after sign-in: work out who this is ---------- */
async function afterSignIn(){
  const user=(await sb.auth.getUser()).data.user; if(!user){showLogin();setTab("in");return}
  const staff=must(await sb.from("staff").select("*").eq("user_id",user.id).maybeSingle(),"Loading account");
  if(staff){
    if(!staff.active){await sb.auth.signOut();return loginMsg("Account disabled","This staff account has been switched off. Please speak to the practice manager.")}
    const aal=must(await sb.auth.mfa.getAuthenticatorAssuranceLevel(),"2FA");
    if(aal.currentLevel!=="aal2") return startMfa();
    role="clinic"; me={name:staff.full_name,role:staff.role,user_id:user.id};
    busy(true,"Loading patients…");
    try{await loadClinicData()}finally{busy(false)}
    showApp(); if(pendingPatient&&db.patients.some(p=>p.id===pendingPatient)) go("patient",{pid:pendingPatient,navParent:"patients"}); else go(pendingBookings?"bookings":"clinic-home");
  } else {
    if(await needsMfaCode()) return startMfa();
    role="patient";
    busy(true,"Loading your results…");
    try{
      const rows=must(await sb.from("patients").select(PATIENT_SELECT),"Loading results");
      // No patient record linked to this login yet (e.g. signed up before booking, or booked with another
      // email): still open the portal, empty, so they can see how it works.
      me = rows.length ? toPatient(rows[0])
        : {id:null,no:"Not linked yet",name:user.email,first:"",dob:"–",dobIso:null,sex:"",email:user.email,phone:"",user_id:user.id,reports:[],docs:[],pending:true};
    }finally{busy(false)}
    showApp(); audit("signed_in",{patient_id:me.id}); go("dashboard");
    if(NB) nativeAfterPatientSignIn();
    if(pendingReport&&me.reports.find(r=>r.id===pendingReport)) go("report",{id:pendingReport,navParent:"reports"});
  }
}
function addSignOutToMsg(){$("msgBody").insertAdjacentHTML("beforeend",`<div style="margin-top:18px"><button class="btn block" onclick="logout()">Sign out</button></div>`)}
async function logout(){closeBookings();if(NB){try{await nativeBeforeSignOut()}catch(e){}}else{try{await disableWebPush(true)}catch(e){}}try{await sb.auth.signOut()}catch(e){}role=null;me=null;db.patients=[];FILES={};ctx={};showLogin();setTab("in")}

/* ---------- automatic sign-out when idle ---------- */
let idleT=null;
function resetIdle(){clearTimeout(idleT);if(role)idleT=setTimeout(()=>{logout();toast("You were signed out after "+IDLE_MINUTES+" minutes of inactivity.")},IDLE_MINUTES*60000)}
["click","keydown","mousemove","touchstart","scroll"].forEach(ev=>addEventListener(ev,resetIdle,{passive:true}));

/* =====================================================================
   DATA: load from Supabase and convert to the shape the screens use
   ===================================================================== */
const PATIENT_SELECT="*, reports(*, results(*)), documents(*)";
const CLINIC_SELECT=PATIENT_SELECT+", lab_samples(*), clinical_notes(*, clinical_note_versions(*)), patient_alerts(*), patient_contacts(*), patient_histories(*), patient_consents(*)";   // samples, clinical notes and alerts are staff-only
async function loadClinicData(){
  const rows=must(await sb.from("patients").select(CLINIC_SELECT).order("created_at",{ascending:false}),"Loading patients");
  FILES={};db.patients=rows.map(toPatient);
  await loadTasks();
  staffList=must(await sb.from("staff").select("*").eq("active",true).order("full_name"),"Loading staff");
}
async function reloadPatient(pid){
  const row=must(await sb.from("patients").select(CLINIC_SELECT).eq("id",pid).single(),"Refreshing");
  const p=toPatient(row), i=db.patients.findIndex(x=>x.id===pid);
  if(i>=0)db.patients[i]=p; else db.patients.unshift(p);
  return p;
}
const docFileIds={};
function fileFor(d){if(docFileIds[d.id]&&FILES[docFileIds[d.id]])return docFileIds[d.id];const id=regFile({name:d.name,size:d.size_bytes||0,path:d.storage_path,docId:d.id,patientId:d.patient_id});docFileIds[d.id]=id;return id}
function toPatient(row){
  const docs=(row.documents||[]).slice().sort((a,b)=>b.created_at.localeCompare(a.created_at));
  const p={id:row.id,no:row.patient_no,name:row.full_name,dob:row.dob?ukDate(row.dob):"–",dobIso:row.dob,sex:row.sex||"",email:row.email||"",phone:row.phone||"",user_id:row.user_id,addr1:row.address_line1||"",addr2:row.address_line2||"",town:row.town||"",postcode:row.postcode||"",unchecked:!!row.registration_unchecked,noReminders:!!row.no_reminders,registeredOnline:row.registered_online_at,
    reports:(row.reports||[]).map(r=>{
      const letterDocs=docs.filter(d=>d.report_id===r.id&&d.kind==="letter").reverse(), letterDoc=letterDocs[0], labDoc=docs.find(d=>d.report_id===r.id&&d.kind==="lab_report");
      return {id:r.id,title:r.title,date:r.collected_on||r.created_at.slice(0,10),received:r.reported_on||r.created_at.slice(0,10),ref:r.specimen_no||"",status:r.status,doctor:r.doctor_name||"",note:r.note||"",releasedAt:r.released_at,
        letter:letterDoc?fileFor(letterDoc):null,letterDocId:letterDoc?.id,letters:letterDocs.map(d=>({file:fileFor(d),docId:d.id})),labFile:labDoc?fileFor(labDoc):null,
        markers:(r.results||[]).slice().sort((a,b)=>a.position-b.position).map(x=>({name:x.name,value:x.value==null?null:Number(x.value),text:x.text_value||undefined,qual:x.result_status||undefined,flag:x.flag||"",unit:x.unit||"",min:x.ref_min==null?null:Number(x.ref_min),max:x.ref_max==null?null:Number(x.ref_max),section:x.section||"Other",labNote:x.lab_note?x.lab_note.split("\n"):undefined}))};
    }),
    samples:(row.lab_samples||[]).map(x=>({id:x.id,tests:x.tests,tracking:x.tracking_no||"",lab:x.lab,sent:x.sent_on,status:x.status,reportId:x.report_id,created:x.created_at})).sort(bySent),
    docs:docs.map(d=>({name:d.name,date:d.created_at.slice(0,10),size:sizeTxt(d.size_bytes||0),by:d.uploaded_by_name||"Clinic",file:fileFor(d),kind:d.kind,docId:d.id,staffOnly:d.visible_to_patient===false})),
    notes:(row.clinical_notes||[]).map(toNote).sort(byNoteDate),
    alerts:(row.patient_alerts||[]).filter(a=>!a.removed_at).sort((a,b)=>a.created_at.localeCompare(b.created_at)).map(a=>({id:a.id,body:a.body,at:a.created_at})),
    emName:row.emergency_name||"",emPhone:row.emergency_phone||"",heard:row.heard_from||"",okRepeat:!!row.ok_repeat_invites,okOffers:!!row.ok_offers,
    contacts:(row.patient_contacts||[]).slice().sort(newest),history:(row.patient_histories||[]).slice().sort(newest),consents:(row.patient_consents||[]).slice().sort(newest)};
  return p;
}
function resultRows(rid,markers){
  return markers.filter(m=>m.name).map((m,i)=>({report_id:rid,position:i,section:m.section||"Other",name:m.name,value:(m.value===""||m.value==null||isNaN(+m.value))?null:+m.value,text_value:(m.value===""||m.value==null||isNaN(+m.value))?(m.text||null):null,result_status:m.qual||null,unit:m.unit||null,ref_min:m.min==null||m.min===""?null:+m.min,ref_max:m.max==null||m.max===""?null:+m.max,flag:m.flag||null,lab_note:m.labNote?m.labNote.join("\n"):null}));
}
async function saveResults(rid,markers){
  must(await sb.from("results").delete().eq("report_id",rid),"Saving results");
  const rows=resultRows(rid,markers); if(rows.length) must(await sb.from("results").insert(rows),"Saving results");
}
async function uploadFile(pid,folder,file,buf,kind,reportId,visible=true){
  const path=`${pid}/${folder}/${uid()}-${safeName(file.name)}`;
  const body=buf?new Blob([buf],{type:file.type||"application/octet-stream"}):file;
  must(await sb.storage.from(BUCKET).upload(path,body,{contentType:file.type||undefined,upsert:false}),"Uploading "+file.name);
  return must(await sb.from("documents").insert({patient_id:pid,report_id:reportId||null,kind,name:file.name,storage_path:path,size_bytes:file.size||null,visible_to_patient:visible,uploaded_by_name:me?.name||"Clinic"}).select().single(),"Saving document");
}
async function deleteDocument(docId){
  const d=must(await sb.from("documents").select("*").eq("id",docId).single(),"Removing file");
  await sb.storage.from(BUCKET).remove([d.storage_path]);
  must(await sb.from("documents").delete().eq("id",docId),"Removing file");
}
async function downloadFile(id){
  const f=FILES[id]; if(!f) return;
  try{
    if(!f.buf){const {data,error}=await sb.storage.from(BUCKET).download(f.path);if(error)throw error;f.buf=await data.arrayBuffer()}
    const url=URL.createObjectURL(new Blob([f.buf])); const a=document.createElement("a"); a.href=url; a.download=f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),4000);
  }catch(e){toast("Couldn't download: "+e.message)}
}

/* =====================================================================
   ROUTING + LAYOUT
   ===================================================================== */
function go(p,c={}){page=p;ctx=c;render();window.scrollTo(0,0)}
function render(){
  if(!me) return;
  $("whoName").textContent=me.name;
  $("whoAv").textContent=initials(me.name);
  $("whoRole").textContent= role==="patient"?"Patient · "+me.no:({manager:"Manager",reception:"Reception",doctor:"Doctor",admin:"Manager"}[me.role]||"Manager");
  const nav = role==="patient"
   ? [["dashboard","Overview",ICON.home],["reports","My results",ICON.rep],["documents","Documents",ICON.doc],["profile","My details",ICON.user]]
   : [["clinic-home","Review queue",ICON.inbox,awaiting().length],["upload","Upload lab report",ICON.up],["samples","Samples",ICON.tube],["patients","Patients",ICON.users],["follow","Follow-ups",ICON.check,dueTasks().length],["bookings","Bookings",ICON.cal]];
  $("navItems").innerHTML = nav.map(n=>`<button class="nav ${page===n[0]||(ctx.navParent===n[0])?'on':''}" onclick="go('${n[0]}')">${n[2]}${n[1]}${n[3]?`<span class="count">${n[3]}</span>`:""}</button>`).join("");
  const V=$("view");
  if(showBookings(page==="bookings"&&role!=="patient")) return;
  const views=role==="patient"?{dashboard:pDash,reports:pReports,report:pReport,documents:pDocs,profile:pProfile}:{"clinic-home":cHome,upload:cUpload,samples:cSamples,patients:cPatients,patient:cPatient,review:cReview,halaxy:cHalaxy,follow:cFollow};
  (views[page]||Object.values(views)[0])(V);
}
function closeModal(){$("modalRoot").innerHTML="";resetZoom()}
function modal(html){$("modalRoot").innerHTML=`<div class="modal-bg" onclick="if(event.target===this)closeModal()"><div class="modal">${html}</div></div>`}

/* =====================================================================
   BOOKINGS (staff only): the bookings manager opens inside the portal.
   It stays loaded while staff look at other pages, so a half-finished
   booking isn't lost, and it is removed completely on sign-out.
   ===================================================================== */
const BOOKINGS_URL="/bookings/";
function showBookings(on){
  document.body.classList.toggle("bk-on",on);
  $("bkHost").classList.toggle("hidden",!on); $("view").classList.toggle("hidden",on);
  if(on){ $("view").innerHTML=""; if(!$("bkFrame")){ const f=document.createElement("iframe"); f.id="bkFrame"; f.name="pldPortalBookings"; f.title="Bookings"; f.src=BOOKINGS_URL; $("bkHost").append(f); } }
  return on;
}
function closeBookings(){ document.body.classList.remove("bk-on"); $("bkHost").innerHTML=""; $("bkHost").classList.add("hidden"); $("view").classList.remove("hidden"); $("view").innerHTML=""; }
// "Patient record" button on a booking: refresh the record first, as it may be new or changed
async function openPatientFromBooking(pid){ await guard(async()=>{ await reloadPatient(pid); go("patient",{pid,navParent:"patients"}); },"Opening record…"); }
// "Book appointment" button on a patient record: opens Bookings with their details filled in
function bookPatient(pid){
  const p=db.patients.find(x=>x.id===pid); if(!p) return; go("bookings");
  const parts=p.name.trim().split(/\s+/), who={first_name:parts.shift()||"",last_name:parts.join(" "),dob:p.dobIso||"",sex:p.sex==="M"?"male":p.sex==="F"?"female":"",email:p.email,phone:p.phone,address_line1:p.addr1,address_line2:p.addr2,town:p.town,postcode:p.postcode};
  let n=0; const t=setInterval(()=>{ const f=$("bkFrame"), w=f&&f.contentWindow; if(!f||++n>80){ clearInterval(t); if(f) toast("Bookings is taking a while to load. Please try again."); return; }
    if(w.bookingsReady){ clearInterval(t); w.newBookingFor(who); } },250);
}

/* =====================================================================
   START-UP
   ===================================================================== */
async function boot(){
  if(!sb){showLogin();return loginMsg("Portal not configured yet","Add the Supabase Project URL and publishable key to <b>config.js</b>.",false)}
  const setup=new URLSearchParams(location.search).get("setup");
  if(setup){ history.replaceState(null,"",location.pathname); return startSetup(setup.trim()); }
  const {data}=await sb.auth.getSession();
  if(data.session && /type=recovery/.test(LINK_HASH)){ history.replaceState(null,"",location.pathname); await guard(startReset,"Loading…"); return }
  const badLink=/error_code=|error=/.test(LINK_HASH);
  if(data.session){ if(NB && !(await nativeUnlockGate())){ await logout(); return } await guard(afterSignIn,"Loading…") } else { showLogin(); setTab("in");
    if(badLink) loginMsg("This link has expired or been used","Links in our emails only work once. If you were resetting your password, go back to sign in, choose <b>Forgotten your password?</b> and use the newest email.") }
  history.replaceState(null,"",location.pathname);
}
/* ============================================================
   PLAIN-ENGLISH LIBRARY (matched to Inuvi test names)
   ============================================================ */
const LIB=[
 {re:/rubella.*\bigm\b|\bigm\b.*rubella/i,name:"Rubella recent infection test (IgM)",what:"Looks for a recent rubella (German measles) infection. A negative result means no sign of recent infection."},
 {re:/toxoplasma.*\bigm\b/i,name:"Toxoplasma recent infection test (IgM)",what:"Looks for a recent infection with Toxoplasma, a parasite caught from undercooked meat, soil or cat litter. A negative result means no sign of recent infection."},
 {re:/toxoplasma/i,name:"Toxoplasma past infection test (IgG)",what:"Looks for antibodies showing a past infection with Toxoplasma, a parasite caught from undercooked meat, soil or cat litter. A negative result means you have not had it before."},
 {re:/(cytomegalo|\bcmv\b).*\bigm\b/i,name:"Cytomegalovirus (CMV) recent infection test (IgM)",what:"Looks for a recent infection with cytomegalovirus (CMV), a common virus. A negative result means no sign of recent infection."},
 {re:/cytomegalo|\bcmv\b/i,name:"Cytomegalovirus (CMV) past infection test (IgG)",what:"Looks for antibodies showing a past infection with cytomegalovirus (CMV), a common virus that most people catch at some point. A negative result means you have not had it before."},
 {re:/rubella/i,name:"Rubella (German measles) immunity",what:"Checks for antibodies to rubella, which show whether you are protected (immune) from past vaccination or infection."},
 {re:/varicella|\bvzv\b|chicken ?pox/i,name:"Chickenpox (varicella) immunity",what:"Checks for antibodies to the chickenpox virus, which show whether you are protected from past infection or vaccination."},
 {re:/measles/i,name:"Measles immunity",what:"Checks for antibodies to measles, which show whether you are protected from past vaccination or infection."},
 {re:/mumps/i,name:"Mumps immunity",what:"Checks for antibodies to mumps, which show whether you are protected from past vaccination or infection."},
 {re:/anti-?hbs|hbsab|hep(?:atitis)? ?b (?:surface )?antibod/i,name:"Hepatitis B immunity",what:"Checks for antibodies that protect you against hepatitis B, usually from vaccination."},
 {re:/hep(?:atitis)? ?b (?:surface )?antigen|hbsag/i,name:"Hepatitis B infection test",what:"Looks for a current hepatitis B infection."},
 {re:/hep(?:atitis)? ?c/i,name:"Hepatitis C test",what:"Looks for signs of hepatitis C infection."},
 {re:/\bhiv\b/i,name:"HIV test",what:"Looks for signs of HIV infection."},
 {re:/syphilis|treponem/i,name:"Syphilis test",what:"Looks for antibodies that show a current or past syphilis infection."},
 {re:/^hb ?a1c/i,name:"HbA1c (average blood sugar)",what:"Your average blood sugar level over the last 2–3 months.",high:"A raised HbA1c can mean your blood sugar has been running high. 42–47 is the 'prediabetes' range and 48 or above may mean diabetes. Your doctor will advise you on next steps."},
 {re:/^calcium/i,name:"Calcium",what:"A mineral needed for strong bones, muscles and nerves.",low:"A low calcium can be linked to low vitamin D.",high:"A raised calcium is worth discussing with your doctor, who may repeat the test."},
 {re:/^uric acid/i,name:"Uric Acid",what:"A waste product from breaking down certain foods. High levels can cause gout.",high:"Raised uric acid can be linked to diet, alcohol, dehydration or gout."},
 {re:/^c reactive protein|^crp/i,name:"CRP (inflammation)",what:"C-reactive protein rises when there is inflammation or infection somewhere in the body. The high-sensitivity test is also used as a marker of heart risk.",high:"A raised CRP often follows a recent cold, infection or injury. Your doctor may suggest repeating it once you're well."},
 {re:/^urea$/i,name:"Urea",what:"A waste product filtered out by your kidneys.",low:"A low urea is usually linked to diet and is rarely a concern.",high:"A raised urea can be caused by dehydration, a high-protein diet or reduced kidney function."},
 {re:/^creatinine/i,name:"Creatinine",what:"A waste product from your muscles that your kidneys filter out.",low:"A low level is usually linked to lower muscle mass and is rarely a concern.",high:"A raised level can mean the kidneys are filtering less well. It can also follow dehydration, heavy exercise or a high-protein diet."},
 {re:/^sodium/i,name:"Sodium",what:"A salt that helps control your body's fluid balance.",low:"Low sodium can be linked to drinking a lot of water or to some medicines.",high:"High sodium is usually a sign of dehydration."},
 {re:/^chloride/i,name:"Chloride",what:"A salt that works with sodium to keep fluids balanced."},
 {re:/^potassium/i,name:"Potassium",what:"A salt important for your heart and muscles."},
 {re:/gfr/i,name:"eGFR (kidney filtration)",what:"An estimate of how well your kidneys filter your blood, worked out from your creatinine, age and sex.",low:"A lower eGFR can mean reduced kidney function, but it is often affected by muscle mass, hydration and exercise. Values of 60–89 with no other signs are common, and your doctor may simply repeat the test."},
 {re:/^cholesterol$|^total cholesterol/i,name:"Total Cholesterol",what:"The total amount of cholesterol (a type of fat) in your blood.",high:"Raised cholesterol increases long-term heart and circulation risk. Diet, exercise and sometimes medication can help bring it down."},
 {re:/^triglycerides/i,name:"Triglycerides",what:"Another type of blood fat, affected by diet, alcohol and whether you fasted before the test.",high:"A raised level can be affected by not fasting, alcohol or sugary foods."},
 {re:/^hdl cholesterol/i,name:"HDL Cholesterol ('good')",what:"'Good' cholesterol, because it helps carry cholesterol away from the arteries.",low:"A low HDL is linked with higher heart risk. Regular exercise can help raise it.",high:"A high HDL is generally seen as protective."},
 {re:/^ldl cholesterol/i,name:"LDL Cholesterol ('bad')",what:"'Bad' cholesterol, because it can build up in the walls of your arteries.",high:"A raised LDL is worth discussing with your doctor alongside your other heart risk factors."},
 {re:/^non hdl/i,name:"Non-HDL Cholesterol",what:"All the 'bad' types of cholesterol added together. It's one of the best single measures of heart risk from cholesterol.",high:"A raised non-HDL cholesterol increases long-term heart risk. Your doctor may discuss lifestyle changes or treatment."},
 {re:/^hdl %/i,name:"HDL % of Total",what:"How much of your total cholesterol is the 'good' HDL type. Higher is better.",low:"A low percentage means less of your cholesterol is the protective type."},
 {re:/^thyroid stim|^tsh/i,name:"TSH (Thyroid Stimulating Hormone)",what:"The hormone your brain uses to tell the thyroid gland how hard to work.",low:"A low TSH can suggest an overactive thyroid.",high:"A high TSH can suggest an underactive thyroid, which can cause tiredness, feeling cold and weight gain."},
 {re:/^free t3/i,name:"Free T3",what:"The active thyroid hormone that controls how fast your body uses energy.",low:"A low level can suggest an underactive thyroid.",high:"A high level can suggest an overactive thyroid."},
 {re:/^free thyroxine|^free t4/i,name:"Free T4 (Thyroxine)",what:"The main hormone made by your thyroid gland.",low:"A low level can suggest an underactive thyroid.",high:"A high level can suggest an overactive thyroid."},
 {re:/^active b12/i,name:"Active Vitamin B12",what:"The form of vitamin B12 your body can actually use. It helps make red blood cells and keeps nerves healthy.",low:"Low B12 can cause tiredness, pins and needles or low mood."},
 {re:/^folate/i,name:"Folate",what:"Folate (vitamin B9) works with B12 to make healthy red blood cells.",low:"Low folate is often diet-related and can cause tiredness."},
 {re:/vitamin d/i,name:"Vitamin D",what:"Keeps your bones, teeth and muscles healthy. In the UK we make most of it from sunlight in the summer.",low:"Low vitamin D is very common in the UK, especially in autumn and winter. A daily supplement usually helps.",high:"Very high levels usually come from taking too much of a supplement."},
 {re:/^total protein/i,name:"Total Protein",what:"The total amount of protein in your blood, made up mainly of albumin and globulin."},
 {re:/^albumin/i,name:"Albumin",what:"The main protein made by your liver. It reflects your liver health and nutrition.",low:"A low albumin can be linked to liver problems, inflammation or poor nutrition.",high:"A high albumin usually means mild dehydration."},
 {re:/^globulin/i,name:"Globulin",what:"A group of proteins that includes antibodies, which help fight infection."},
 {re:/^alanine/i,name:"ALT (liver enzyme)",what:"An enzyme found mainly in the liver. It leaks into the blood when liver cells are irritated.",high:"A raised ALT can be linked to alcohol, fatty liver, some medicines or supplements, or recent hard exercise. Your doctor may suggest repeating it."},
 {re:/^alkaline/i,name:"ALP (Alkaline Phosphatase)",what:"An enzyme found in the liver and bones.",high:"A raised ALP can come from the liver or the bones (for example during growth or healing)."},
 {re:/^aspartate/i,name:"AST (liver/muscle enzyme)",what:"An enzyme found in the liver and muscles.",high:"A raised AST can be linked to the liver, but it is also commonly raised after intense exercise or muscle strain."},
 {re:/^gamma/i,name:"Gamma GT",what:"A liver enzyme that is sensitive to alcohol and some medicines.",high:"A raised Gamma GT is often linked to alcohol or fatty liver."},
 {re:/^bilirubin/i,name:"Bilirubin",what:"A yellow substance made when old red blood cells break down. The liver clears it.",high:"A mildly raised bilirubin is often due to Gilbert's syndrome, which is common and harmless."},
 {re:/^iron$/i,name:"Iron",what:"The amount of iron in your blood right now. It changes through the day and after meals."},
 {re:/^uibc/i,name:"UIBC",what:"Unsaturated iron-binding capacity: how much more iron your blood could carry.",high:"A raised UIBC can be an early sign of low iron stores, so it's best read alongside your ferritin."},
 {re:/^tibc/i,name:"TIBC",what:"Total iron-binding capacity: how much iron your blood is able to carry."},
 {re:/^transferrin sat/i,name:"Transferrin Saturation",what:"How much of your iron-carrying protein is actually carrying iron.",low:"A low saturation can mean low iron.",high:"A high saturation can mean too much iron."},
 {re:/^ferritin/i,name:"Ferritin (iron stores)",what:"Shows how much iron your body has stored.",low:"Low ferritin means your iron stores are low, a common cause of tiredness.",high:"High ferritin can be linked to inflammation, alcohol or iron overload."},
 {re:/oestradiol|estradiol/i,name:"Oestradiol",what:"The main form of oestrogen. In women, levels change through the monthly cycle.",low:"Low levels can be linked to menopause or low body weight.",high:"In men, raised levels can be linked to body fat or testosterone use."},
 {re:/^testosterone/i,name:"Testosterone",what:"The main male sex hormone, also present in women. It affects energy, mood, muscle and sex drive.",low:"A low testosterone can cause tiredness, low mood and low sex drive. Levels are highest in the morning, so your doctor may suggest a repeat test before 10am.",high:"A raised level is worth discussing with your doctor."},
 {re:/^haemoglobin/i,name:"Haemoglobin",what:"The protein in red blood cells that carries oxygen around your body.",low:"A low level can mean anaemia, which can cause tiredness and breathlessness.",high:"A high level can happen with dehydration, smoking or testosterone use."},
 {re:/^red cell count/i,name:"Red Cell Count",what:"The number of red blood cells, which carry oxygen."},
 {re:/^hct/i,name:"Haematocrit",what:"The proportion of your blood made up of red blood cells.",high:"A raised haematocrit can be linked to dehydration, smoking or testosterone use."},
 {re:/^mcv/i,name:"MCV (red cell size)",what:"The average size of your red blood cells.",low:"Small red cells can be a sign of low iron.",high:"Large red cells can be linked to low B12 or folate, or alcohol."},
 {re:/^mch$/i,name:"MCH",what:"The average amount of haemoglobin in each red blood cell."},
 {re:/^mchc/i,name:"MCHC",what:"How concentrated the haemoglobin is inside your red blood cells."},
 {re:/^rdw/i,name:"RDW",what:"How much your red blood cells vary in size."},
 {re:/^platelets/i,name:"Platelets",what:"Cells that help your blood to clot.",low:"Low platelets can make you bruise more easily.",high:"High platelets can follow infection, inflammation or low iron."},
 {re:/^mpv/i,name:"MPV (platelet size)",what:"The average size of your platelets."},
 {re:/^white cell count/i,name:"White Cell Count",what:"White blood cells fight infection.",low:"A low count can follow a recent viral infection and is often temporary.",high:"A raised count often means your body is fighting an infection or inflammation."},
 {re:/^neutrophils$/i,name:"Neutrophils",what:"The most common white blood cell, your first line of defence against bacteria.",low:"A mildly low neutrophil count is common after viral infections. It is also more common in people of African or Middle Eastern heritage, where it is usually harmless. Your doctor may repeat it.",high:"Raised neutrophils usually mean a bacterial infection or inflammation."},
 {re:/^lymphocytes$/i,name:"Lymphocytes",what:"White blood cells that fight viruses and make antibodies.",high:"Raised lymphocytes often follow a viral infection."},
 {re:/^monocytes$/i,name:"Monocytes",what:"White blood cells that clear up damaged cells and germs."},
 {re:/^eosinophils$/i,name:"Eosinophils",what:"White blood cells involved in allergies and fighting parasites.",high:"Raised eosinophils can be linked to allergies, asthma or eczema."},
 {re:/^basophils$/i,name:"Basophils",what:"A rare type of white blood cell involved in allergic reactions."},
 {re:/%$/,name:null,what:"The share of your white blood cells made up of this type. The actual count (above) is the more useful number."}
];
const SECTION_NAMES={"Biochemistry":"General Health","Urea & Electrolytes":"Kidney Health","Lipid Profile":"Heart Health (Cholesterol)","Thyroid Profile":"Thyroid","Vitamins":"Vitamins","Liver Function Test":"Liver Health","Iron Status Profile":"Iron Status","Sex Hormones":"Hormones","Haematology":"Full Blood Count","White Cell Differential":"White Blood Cells (Immunity)"};
function info(m){const L=LIB.find(l=>l.re.test(m.name))||{};return {name:L.name||m.name,what:L.what,low:L.low,high:L.high}}
function sectionName(s){return SECTION_NAMES[s]||s}

/* ============================================================
   INUVI PDF PARSER
   ============================================================ */
const SECTIONS=["Laboratory Information","Biochemistry","Urea & Electrolytes","Lipid Profile","Thyroid Profile","Vitamins","Liver Function Test","Iron Status Profile","Sex Hormones","Haematology","White Cell Differential","Bone Profile","Diabetes","Inflammation","Hormones","Kidney Function","Full Blood Count","Immunology","Serology","Prostate","Cardiac","Pancreas","Endocrinology","Tumour Markers","Virology","Toxoplasma","Microbiology","Infection Screen","Sexual Health","Antenatal Screen","Allergy"];
function looksLikeTest(n){return /(\bIg[GMAE]\b|\babs?\b|antibod|antigen|[#*]\s*$|[#*]\s+[#*])/i.test(n)&&!/considered|values|result|suggest|evidence|please/i.test(n)&&n.trim().split(/\s+/).length<=9}
function cleanName(n){return n.replace(/[#*]+/g,"").replace(/\s+/g," ").trim()}
const INFECT_RE=/\bIg[GMAE]\b|antibod|\babs?\b|antigen|toxoplasma|cytomegalo|\bcmv\b|rubella|measles|mumps|varicella|\bvzv\b|hepatitis|\bhbs|\bhcv\b|\bhiv\b|syphilis|treponem|herpes|\bhsv\b|epstein|\bebv\b|parvovirus|chlamydia|gonorr/i;
const INFECT_SECS=/virology|serology|toxoplasma|microbiology|infection|sexual|antenatal|immunology/i;
function infectSection(name,sec){return INFECT_RE.test(name)&&!INFECT_SECS.test(sec||"")?"Infection & Immunity":sec}
function inCommentLike(n){return /^(Please|Fasting|Male|Female|Follicular|Ovulation|Luteal|Post-meno)/i.test(n.trim())}
function parseInuvi(lines){
  const meta={},markers=[];let section="Other",inComment=false,last=null,started=false;
  const g=(re,s)=>{const m=s.match(re);return m?m[1].trim():null};
  const mrow=/^(.+?)\s+(?:([HL])\s+)?(\d+(?:\.\d+)?)\s*(?:([A-Za-zµ%\/\^0-9.]+(?:\/[0-9.a-z]+)?))?\s*(?:(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)|([<>])\s*(\d+(?:\.\d+)?)\s*-?)?\s*$/;
  const txtrow=/^(.+?)\s+([A-Z][A-Z ]{3,})$/;
  const crow=/^(.+?)\s+(?:([HL])\s+)?([<>]=?\s?\d+(?:\.\d+)?)\s*([A-Za-zµ%\/\^0-9.]+(?:\/[0-9.a-z]+)?)?\s*(?:(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)|([<>])\s*(\d+(?:\.\d+)?))?\s*$/;
  const QKW="(?:weak(?:ly)?\\s+|low\\s+)?positive|negative|not\\s+detected|none\\s+detected|detected|non[- ]?reactive|reactive|equivocal|borderline|indeterminate|inconclusive|non[- ]?immune|not\\s+immune|immune|absent|present|not\\s+seen|nil";
  const qrow=new RegExp("^(.+?)\\s+(?:([HL])\\s+)?("+QKW+")\\b(.*)$","i");
  const QREST=/^\s*(?:[<>]?=?\s*\d+(?:\.\d+)?\s*[A-Za-zµ%\/\^0-9.]*\s*(?:(?:\d+(?:\.\d+)?\s*-\s*\d+(?:\.\d+)?|[<>]\s*\d+(?:\.\d+)?))?)?\s*$/;
  const QKW_ONLY=new RegExp("^(?:"+QKW+")$","i");
  for(let raw of lines){
    const s=raw.replace(/\s+/g," ").trim(); if(!s||/^_+$/.test(s)) continue;
    let v;
    if(/Inuvi/i.test(s)) meta.lab="Inuvi Diagnostics";
    if((v=g(/Name:\s*(.+?)(?:\s+Specimen No:|$)/,s))&&!meta.name) meta.name=v;
    if((v=g(/Specimen No:\s*(\S+)/,s))&&!meta.specimen) meta.specimen=v;
    if((v=g(/DOB:\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/,s))&&!meta.dob) meta.dob=v;
    if((v=g(/Collected:\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/,s))&&!meta.collected) meta.collected=v;
    if((v=g(/Reported on:\s*(\d{1,2}\/\d{1,2}\/\d{2,4})/,s))&&!meta.reported) meta.reported=v;
    if((v=g(/Sex:\s*([MF])\b/,s))&&!meta.sex) meta.sex=v;
    if(/^Test\s+Result\s+Units/.test(s)){started=true;inComment=false;continue}
    if(!started) continue;
    if(/Authorised by|End of report/i.test(s)){started=false;inComment=false;continue}
    if(/^(FINAL REPORT|Page\(s\)|Key for report|#Referred|\*\*\*|Inuvi Diagnostics|AMENDED REPORT|AMENDED|ADDITIONAL REPORT)/i.test(s)||/^Sample Specimen Type/i.test(s)) continue;
    const sec=SECTIONS.find(x=>x.toLowerCase()===s.toLowerCase());
    if(sec){if(sec!=="Laboratory Information")section=sec;inComment=false;last=null;continue}
    if(/^Comments\b/.test(s)){inComment=true;const rest=s.replace(/^Comments\s*/,"");if(rest&&last)(last.labNote=last.labNote||[]).push(rest);continue}
    const q=s.match(qrow);
    if(q && (!inComment || looksLikeTest(q[1])) && /[A-Za-z]{2}/.test(q[1]) && q[1].trim().length>=3 && !inCommentLike(q[1]) && (QREST.test(q[4])||QKW_ONLY.test(q[4].trim()))){
      last={name:cleanName(q[1]),value:null,text:(q[3]+" "+(QKW_ONLY.test(q[4].trim())?q[4].trim():"")).trim(),flag:q[2]||"",unit:"",min:null,max:null,section:infectSection(cleanName(q[1]),section)};
      const extra=QKW_ONLY.test(q[4].trim())?"":q[4].trim(); if(extra)(last.labNote=last.labNote||[]).push("Lab value: "+extra);
      markers.push(last);inComment=false;continue;
    }
    const m=s.match(mrow);
    if(m && /[A-Za-z]{2}/.test(m[1]) && !/[<>]=?\s?\d/.test(m[1]) && !/^[<>]/.test(m[1]) && !/:$/.test(m[1].trim()) && !inCommentLike(m[1])){
      const name=cleanName(m[1]).replace(/\s*\((?:g\/L|mmol\/mol)\)\s*$/i,"").trim();
      let min=null,max=null;
      if(m[5]!=null){min=+m[5];max=+m[6]} else if(m[7]==="<"){max=+m[8]} else if(m[7]===">"){min=+m[8]}
      let flag=m[2]||"";
      if(m[7]==="<"&&isImmunityTest(name)){min=+m[8];max=null;flag=""} // e.g. Rubella IgG 122 IU/mL, "<10" = not immune, so above 10 is good
      last={name,value:+m[3],flag,unit:m[4]||"",min,max,section:infectSection(name,section)};markers.push(last);inComment=false;continue;
    }
    const c=s.match(crow);
    if(c && /[A-Za-z]{2}/.test(c[1]) && !/:$/.test(c[1].trim()) && !inCommentLike(c[1])){
      const name=cleanName(c[1]);
      let min=null,max=null;
      if(c[5]!=null){min=+c[5];max=+c[6]} else if(c[7]==="<"){max=+c[8]} else if(c[7]===">"){min=+c[8]}
      last={name,value:null,text:c[3].replace(/\s+/g,""),flag:c[2]||"",unit:c[4]||"",min,max,section:infectSection(name,section)};markers.push(last);inComment=false;continue;
    }
    const t=s.match(txtrow);
    if(t && !inComment && /^[A-Za-z]/.test(t[1])){last={name:cleanName(t[1]),value:null,text:t[2].trim(),unit:"",min:null,max:null,section:infectSection(cleanName(t[1]),section)};markers.push(last);continue}
    if(inComment&&last){(last.labNote=last.labNote||[]).push(s);continue}
    if(/^[A-Za-z][A-Za-z &\-\/]{2,40}$/.test(s)){section=s;last=null;continue}
  }
  return {meta,markers};
}
function itemsToLines(items){
  const its=items.filter(i=>i.s&&i.s.trim()).sort((a,b)=>b.y-a.y||a.x-b.x);
  const rows=[];
  for(const it of its){const r=rows.find(r=>Math.abs(r.y-it.y)<3);if(r)r.items.push(it);else rows.push({y:it.y,items:[it]})}
  rows.sort((a,b)=>b.y-a.y);
  return rows.map(r=>{const a=r.items.sort((p,q)=>p.x-q.x);let out="",end=null;
    for(const it of a){if(end!=null&&it.x-end>1)out+=" ";out+=it.s;end=it.x+(it.w||0)}return out.replace(/\s+/g," ").trim()});
}

/* ============================================================
   FILES: letters / PDFs and the in-portal viewer
   ============================================================ */
function b64ToBuf(b){const s=atob(b),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u.buffer}
function fileKind(name){return /\.pdf$/i.test(name)?"pdf":/\.docx$/i.test(name)?"docx":/\.doc$/i.test(name)?"doc":"other"}
function sizeTxt(n){return n>1048576?(n/1048576).toFixed(1)+" MB":Math.max(1,Math.round(n/1024))+" KB"}
function fileIcon(name){const k=fileKind(name);return `<div class="file-ic ${k==="docx"||k==="doc"?"w":""}">${k==="pdf"?"PDF":k==="other"?"FILE":"DOC"}</div>`}
let FILES={},fileSeq=0;
function regFile(f){const id="F"+(++fileSeq);FILES[id]=f;return id}
async function readFileObj(f){return {name:f.name,size:f.size,buf:await f.arrayBuffer()}}
async function openViewer(id){
  const f=FILES[id]; if(!f) return toast("File not found.");
  const root=document.getElementById("modalRoot");
  root.innerHTML=`<div class="viewer-bg" onclick="if(event.target===this)closeModal()"><div class="viewer">
    <div class="viewer-head">${fileIcon(f.name)}<div><b>${esc(f.name)}</b><div class="small muted">${sizeTxt(f.size)}</div></div><div class="right row"><button class="btn ghost" onclick="downloadFile('${id}')">Download</button><button class="btn ghost" onclick="closeModal()">Close ✕</button></div></div>
    <div class="viewer-body" id="vbody"><p class="muted" style="text-align:center">Opening…</p></div></div></div>`;
  const B=document.getElementById("vbody"), k=fileKind(f.name);
  try{
    if(!f.buf){const {data,error}=await sb.storage.from(BUCKET).download(f.path);if(error)throw error;f.buf=await data.arrayBuffer();audit("opened_document",{patient_id:f.patientId,details:{name:f.name}})}
    if(k==="pdf"){
      if(!window.pdfjsLib) throw new Error("PDF viewer didn't load");
      pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
      const pdf=await pdfjsLib.getDocument({data:f.buf.slice(0)}).promise; B.innerHTML="";
      for(let i=1;i<=pdf.numPages;i++){const pg=await pdf.getPage(i),vp=pg.getViewport({scale:1.6}),c=document.createElement("canvas");c.width=vp.width;c.height=vp.height;c.style.width=Math.min(vp.width/1.6*1.25,820)+"px";B.appendChild(c);await pg.render({canvasContext:c.getContext("2d"),viewport:vp}).promise}
    } else if(k==="docx"){
      if(!window.mammoth) throw new Error("Word viewer didn't load");
      const r=await mammoth.convertToHtml({arrayBuffer:f.buf.slice(0)});
      B.innerHTML=`<div class="docx-page">${r.value}</div>`;
    } else B.innerHTML=`<p class="muted" style="text-align:center">This file type can't be previewed here. Use the Download button above.</p>`;
  }catch(e){B.innerHTML=`<p class="muted" style="text-align:center">Sorry, this file couldn't be opened (${esc(e.message)}).</p>`}
}
function letterCard(r){const L=(r.letters&&r.letters.length)?r.letters:(r.letter?[{file:r.letter}]:[]);if(!L.length)return"";
  return L.map((x,i)=>{const f=FILES[x.file];return `<div class="letter-card" onclick="event.stopPropagation()">${fileIcon(f.name)}<div style="min-width:0"><b>${L.length>1?`Document ${i+1} from `:"Letter from "}${esc(r.doctor||"your doctor")}</b><div class="small muted" style="overflow-wrap:anywhere">${esc(f.name)} · ${sizeTxt(f.size)}</div></div><button class="btn right" onclick="openViewer('${x.file}')">Open</button></div>`}).join("")}

/* ============================================================
   STATUS + RANGE LOGIC
   ============================================================ */
/* Text results (Negative, Positive, Immune, Not detected, <0.6 …) */
const NOTREP_RE=/insufficient|haemoly|hemoly|not received|cancel|unable|no sample|not tested|not done|clotted|leaked|lipaem|see comment|not reported|test not|sample error|unsuitable/i;
const IMMUNITY_RE=/rubella|measles|mumps|varicella|\bvzv\b|chicken ?pox|anti-?hbs|hbsab|hep(?:atitis)? ?b (?:surface )?antibod|immunity/i;
function isImmunityTest(n){return IMMUNITY_RE.test(n||"")&&!/\bIgM\b/i.test(n||"")}
function isText(m){return m.text!=null&&m.text!==""&&(m.value==null||m.value===""||isNaN(+m.value))}
function niceText(t){t=String(t).trim();return t===t.toUpperCase()?t.charAt(0)+t.slice(1).toLowerCase():t}
function valTxt(m){return isText(m)?niceText(m.text):(m.value!=null&&m.value!==""?String(m.value):"–")}
function censored(m){const c=isText(m)&&String(m.text).trim().match(/^([<>])=?\s*(\d+(?:\.\d+)?)$/);return c?{op:c[1],n:+c[2]}:null}
function textStatus(m){
  const t=String(m.text).toLowerCase().trim(), imm=isImmunityTest(m.name);
  if(NOTREP_RE.test(t)) return {key:"grey",label:"Not reported",notrep:true,text:true};
  const QL={green:"As expected",amber:"Review",red:"Abnormal",grey:"No status"};
  const st=k=>({key:k,label:QL[k],text:true});
  if(m.qual) return st(m.qual);
  const c=censored(m);
  if(c){ // e.g. "<0.6" with a range: judge it against the limits
    if(m.max!=null&&c.op===">"&&c.n>=m.max) return {key:"red",label:"High",text:true};
    if(m.min!=null&&c.op==="<"&&c.n<=m.min) return {key:"red",label:"Low",text:true};
    if(m.max!=null&&c.op==="<"&&c.n<=m.max&&m.min==null) return st("green");
    if(m.min!=null&&c.op===">"&&c.n>=m.min&&m.max==null) return st("green");
    if(m.qual) return st(m.qual);
    return st("grey");
  }
  if(/equivocal|borderline|indeterminate|inconclusive|low positive|weak(ly)? positive|weak reactive/.test(t)) return st("amber");
  if(/non[- ]?immune|not immune/.test(t)) return st("amber");
  if(/immune/.test(t)) return st("green");
  if(/^(negative|neg\b|not detected|none detected|non[- ]?reactive|absent|normal|nil\b|not seen)/.test(t)) return st(imm?"amber":"green");
  if(/positive|\bdetected|reactive|present|abnormal/.test(t)) return st(imm?"green":"red");
  return st("grey");
}
function statusOf(m){
  if(isText(m)) return textStatus(m);
  if(m.value==null||m.value===""||isNaN(+m.value)) return {key:"grey",label:"No value"};
  const v=+m.value, mn=m.min, mx=m.max;
  if(mn==null&&mx==null) return {key:"grey",label:"No range given"};
  if(mn!=null&&mx==null&&isImmunityTest(m.name)) return v>=mn?{key:"green",label:"Immune"}:{key:"amber",label:"Not immune"};
  if(mn!=null && v<mn) return {key:"red",label:"Low"};
  if(mx!=null && v>mx) return {key:"red",label:"High"};
  if(mn!=null && mx!=null){ const b=(mx-mn)*0.08; if(v<mn+b) return {key:"amber",label:"Low-normal",dir:"low"}; if(v>mx-b) return {key:"amber",label:"High-normal",dir:"high"}; }
  else if(mx!=null){ if(v>mx*0.92) return {key:"amber",label:"Near upper limit",dir:"high"}; }
  else if(mn!=null){ if(v<mn*1.08) return {key:"amber",label:"Near lower limit",dir:"low"}; }
  return {key:"green",label:"In range"};
}
function scale(m){
  const v=+m.value, mn=m.min, mx=m.max, clamp=x=>Math.max(1.5,Math.min(98.5,x));
  if(mn!=null && mx!=null){ const w=mx-mn||1, b=0.08;
    const pos = v<mn ? 20*Math.max(0,1-(mn-v)/(w*0.6)) : v>mx ? 80+20*Math.min(1,(v-mx)/(w*0.6)) : 20+60*(v-mn)/w;
    return {pos:clamp(pos),zones:[["red",20],["amber",60*b],["green",60*(1-2*b)],["amber",60*b],["red",20]],ticks:[[20,fmt(mn)],[80,fmt(mx)]]}; }
  if(mx!=null){ const pos = v<=mx ? 70*v/mx : 70+30*Math.min(1,(v-mx)/(mx*0.6));
    return {pos:clamp(pos),zones:[["green",70*0.92],["amber",70*0.08],["red",30]],ticks:[[70,"< "+fmt(mx)]]}; }
  if(mn!=null){ const pos = v<mn ? 30*v/mn : 30+70*Math.min(1,(v-mn)/(mn*1.5));
    return {pos:clamp(pos),zones:[["red",30],["amber",70*0.08],["green",70*0.92]],ticks:[[30,"> "+fmt(mn)]]}; }
  return null;
}
function fmt(n){return n==null?"":(+n).toString()}
const ZC={red:"#f2a8a3",amber:"#f5cf86",green:"#8fd6b0",grey:"#dde3ea"};
function rangeText(m){ if(isText(m)&&!censored(m)) return "text result"; if(m.min!=null&&m.max!=null) return `${m.min} – ${m.max}`; if(m.max!=null) return `below ${m.max}`; if(m.min!=null) return `above ${m.min}`; return "no range given"; }
function unitTxt(u){return (u||"").replace(/10\^9\/L/,"×10⁹/L").replace(/10\^12\/L/,"×10¹²/L").replace(/^ug\/L/,"µg/L").replace(/^umol\/L/,"µmol/L").replace("1.73m2","1.73m²").replace("mMol/Mol","mmol/mol")}
function barHTML(m){
  const st=statusOf(m);
  if(st.text) return st.notrep?`<div class="small muted">Not reported (${esc(String(m.text).toLowerCase())})</div>`:`<div class="qual ${st.key}"><span>Result</span><b>${esc(niceText(m.text))}</b></div>`;
  if(st.key==="grey") return `<div class="small muted">No reference range on the lab report</div>`;
  const s=scale(m);
  return `<div class="bar-wrap"><div class="pin ${st.key==='red'?'out':''}" style="left:${s.pos}%"><b>${m.value}</b><i></i></div>
    <div class="bar">${s.zones.map(z=>`<span style="width:${z[1]}%;background:${ZC[z[0]]}"></span>`).join("")}</div>
    <div class="ticks">${s.ticks.map(t=>`<span style="left:${t[0]}%">${t[1]}</span>`).join("")}</div></div>`;
}
function counts(ms){const c={green:0,amber:0,red:0,grey:0};ms.forEach(m=>c[statusOf(m).key]++);return c}

const ICON={
  check:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/></svg>',
  cal:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
  tube:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8 3h8M9 3v14a3 3 0 0 0 6 0V3M9 12h6"/></svg>',
  home:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  rep:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 19V5M4 19h16M8 15l3-4 3 2 4-6"/></svg>',
  doc:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5"/></svg>',
  user:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg>',
  up:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 16V4M6 10l6-6 6 6M4 20h16"/></svg>',
  users:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2.5.5 4 2.3 4 5.5"/></svg>',
  inbox:'<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 13l3-8h12l3 8v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M3 13h5l1 3h6l1-3h5"/></svg>'
};
/* ============================================================
   PATIENT VIEWS
   ============================================================ */
function released(p){return p.reports.filter(r=>r.status==="released").sort((a,b)=>b.date.localeCompare(a.date))}
function pDash(V){
  const reps=released(me), latest=reps[0];
  if(!latest){V.innerHTML=installBanner()+pushCard()+emptyDash();return}
  const c=counts(latest.markers), flagged=latest.markers.filter(m=>["red","amber"].includes(statusOf(m).key)).sort((a,b)=>(statusOf(a).key==="red"?0:1)-(statusOf(b).key==="red"?0:1));
  V.innerHTML=`${installBanner()}${pushCard()}
  <div class="top"><div><h1>Hello, ${esc(me.name.split(" ")[0])}</h1><p class="sub">Your latest results are from <b>${dt(latest.date)}</b> and have been reviewed by ${esc(latest.doctor)}.</p></div>
    <button class="btn" onclick="go('report',{id:'${latest.id}',navParent:'reports'})">View full report</button></div>
  <div class="grid g4">
    <div class="card stat"><span class="k">Tests in latest report</span><span class="v">${latest.markers.length}</span></div>
    <div class="card stat green"><span class="k">In range</span><span class="v">${c.green}</span></div>
    <div class="card stat amber"><span class="k">Borderline</span><span class="v">${c.amber}</span></div>
    <div class="card stat red"><span class="k">Out of range</span><span class="v">${c.red}</span></div>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h3>Results to look at</h3>
      ${flagged.length?flagged.map(m=>{const s=statusOf(m);return `<div class="flag-row">
        <div><b>${esc(info(m).name)}</b><div class="small muted">${esc(valTxt(m))} ${unitTxt(m.unit)}</div></div>${barHTML(m)}<span class="chip ${s.key}">${s.label}</span></div>`}).join(""):`<p class="muted">Everything is within range.</p>`}
    </div>
    <div class="card"><h3>From your doctor</h3>
      <div class="doc-note"><div class="doc-av">${initials(latest.doctor)}</div><div style="flex:1"><b>${esc(latest.doctor)}</b><div class="small muted" style="margin-bottom:6px">${dt(latest.received)}</div>${latest.note?`<div style="font-size:14px">${esc(latest.note)}</div>`:""}${letterCard(latest)}</div></div>
    </div>
  </div>
  <div class="card" style="margin-top:16px"><div class="row" style="margin-bottom:6px"><h3 style="margin:0">Your reports</h3><button class="btn ghost right" onclick="go('reports')">See all</button></div>${reps.map(repRow).join("")}</div>`;
}

/* ---------- portal with no results yet: same layout, empty, plus a short "how it works" ---------- */
function firstName(){return me.pending?"":esc((me.name||"").split(" ")[0])}
function emptyDash(){
  const hi=firstName()?`Hello, ${firstName()}`:"Welcome to your patient portal";
  const steps=[["Book your blood test","Online or by phone – in clinic or at home."],["We take your sample","It goes to our UKAS-accredited partner laboratory."],["A doctor reviews your results","Every report is checked by one of our doctors."],["Your results appear here","We'll email you as soon as they're ready to view."]];
  return `<div class="top"><div><h1>${hi}</h1><p class="sub">${me.pending?"Your account is set up. Once your blood test results have been reviewed by a doctor, they'll appear here.":"Your results will appear here once your doctor has reviewed them."}</p></div>
    ${me.pending?`<a class="btn" href="/appointment.html">Book a blood test</a>`:""}</div>
  ${me.pending?`<div class="card" style="margin-bottom:16px;background:var(--sky-soft);border-color:#cfe6f5"><h3 style="margin-top:0">Already booked with us?</h3>
    <p class="small" style="margin:0 0 10px">Your results are linked to your account using your email address. We can't see a booking or patient record for <b>${esc(me.email)}</b> yet. If you booked using a different email address, please call us on <b>${CLINIC_PHONE}</b> or email <b>${CLINIC_EMAIL}</b> and we'll link it for you.</p>
    <button class="btn ghost" onclick="guard(afterSignIn,'Checking…')">Check again</button></div>`:""}
  <div class="grid g4">
    <div class="card stat"><span class="k">Tests in latest report</span><span class="v">–</span></div>
    <div class="card stat green"><span class="k">In range</span><span class="v">–</span></div>
    <div class="card stat amber"><span class="k">Borderline</span><span class="v">–</span></div>
    <div class="card stat red"><span class="k">Out of range</span><span class="v">–</span></div>
  </div>
  <div class="grid g2" style="margin-top:16px">
    <div class="card"><h3>Results to look at</h3><p class="muted">Once your results are in, any that are borderline or outside the normal range will be shown here, with a simple explanation of what each test means.</p></div>
    <div class="card"><h3>From your doctor</h3><p class="muted">Your doctor's review of your results, and any letter they write for you, will appear here.</p></div>
  </div>
  <div class="card" style="margin-top:16px"><h3>How it works</h3>
    <div class="grid g4" style="margin-top:6px">${steps.map((x,i)=>`<div><div class="doc-av" style="margin-bottom:8px">${i+1}</div><b>${x[0]}</b><div class="small muted" style="margin-top:4px">${x[1]}</div></div>`).join("")}</div></div>
  <div class="card" style="margin-top:16px"><h3 style="margin:0 0 6px">Your reports</h3><p class="muted" style="margin:0">No reports yet.</p></div>`;
}
function repRow(r){const c=counts(r.markers);return `<div class="rep-row" onclick="go('report',{id:'${r.id}',navParent:'reports'})">
  <div class="rep-ic">${ICON.rep}</div><div><div class="t">${esc(r.title)}</div><div class="small muted">${dt(r.date)} · ${r.markers.length} tests · Inuvi specimen ${esc(r.ref)}</div></div>
  <div class="chips"><span class="chip green">${c.green} in range</span>${c.amber?`<span class="chip amber">${c.amber} borderline</span>`:""}${c.red?`<span class="chip red">${c.red} out of range</span>`:""}</div></div>`}
function pReports(V){const reps=released(me);
  V.innerHTML=`<div class="top"><div><h1>My results</h1><p class="sub">All of your reports, newest first.</p></div></div><div class="card">${reps.length?reps.map(repRow).join(""):'<p class="muted">No reports yet. When a doctor has reviewed your blood test, your full report will appear here – every test explained in plain English, with your result shown against the normal range.</p>'}</div>`;}
let filter="all";
function pReport(V){
  const r=me.reports.find(x=>x.id===ctx.id); if(!r) return go("reports"); logView(r);
  const c=counts(r.markers), ms=r.markers.filter(m=>filter==="all"||statusOf(m).key===filter), cats=[...new Set(ms.map(m=>m.section))];
  V.innerHTML=`<button class="back" onclick="go('reports')">← All results</button>
  <div class="top"><div><h1>${esc(r.title)}</h1><p class="sub">Sample taken ${dt(r.date)} · Inuvi Diagnostics specimen ${esc(r.ref)}${r.doctor?" · Reviewed by "+esc(r.doctor):""}</p></div>
    <button class="btn ghost" onclick="${r.labFile?`openViewer('${r.labFile}')`:`toast('In the live portal this opens the original Inuvi PDF.')`}">${ICON.doc} Original lab PDF</button></div>
  ${r.note||r.letter?`<div class="doc-note" style="margin-bottom:18px"><div class="doc-av">${initials(r.doctor)}</div><div style="flex:1"><b>From ${esc(r.doctor)}</b>${r.note?`<div style="font-size:14px;margin-top:4px">${esc(r.note)}</div>`:""}${letterCard(r)}</div></div>`:""}
  <div class="row" style="flex-wrap:wrap;gap:14px">
    <div class="filters">
      <button class="${filter==='all'?'on':''}" onclick="filter='all';render()">All (${r.markers.length})</button>
      <button class="${filter==='green'?'on':''}" onclick="filter='green';render()">In range (${c.green})</button>
      <button class="${filter==='amber'?'on':''}" onclick="filter='amber';render()">Borderline (${c.amber})</button>
      <button class="${filter==='red'?'on':''}" onclick="filter='red';render()">Out of range (${c.red})</button>
    </div>
    <div class="legend right"><span><i style="background:${ZC.green}"></i>Normal range</span><span><i style="background:${ZC.amber}"></i>Near the edge</span><span><i style="background:${ZC.red}"></i>Outside the range</span></div>
  </div>
  ${cats.map(cat=>`<div class="cat"><h4>${esc(sectionName(cat))}</h4>${ms.filter(m=>m.section===cat).map(m=>markerCard(m,me)).join("")}</div>`).join("")}
  <p class="small muted" style="margin-top:24px">Reference ranges come from Inuvi Diagnostics and can depend on your age and sex. A result outside the range isn't always a problem. Your doctor's comments explain what your results mean for you. Tap any result to see more.</p>`;
}
function markerCard(m,patient){
  const s=statusOf(m), I=info(m);
  const dir = s.label==="Low"||s.dir==="low" ? "low" : s.label==="High"||s.dir==="high" ? "high" : null;
  const msg = dir ? I[dir] : null;
  const hist = patient.reports.filter(x=>x.status==="released").sort((a,b)=>a.date.localeCompare(b.date)).map(x=>({d:x.date,m:x.markers.find(y=>y.name===m.name)})).filter(x=>x.m&&x.m.value!=null);
  return `<div class="marker" onclick="this.classList.toggle('open')">
    <div class="m-head">
      <div class="m-name">${esc(I.name)}<small>${I.name!==m.name?esc(m.name)+" · ":""}${isText(m)&&!censored(m)?"Reported as a text result":"Range "+rangeText(m)+" "+unitTxt(m.unit)}</small></div>
      <div class="m-val">${isText(m)&&!censored(m)&&!s.notrep?"":esc(valTxt(m))}<small>${isText(m)&&!censored(m)?"":unitTxt(m.unit)}</small></div>
      <div class="bar-cell">${barHTML(m)}</div>
      <div class="status-cell"><span class="chip ${s.key}">${s.label}</span></div>
    </div>
    <div class="m-detail">
      <div class="explain"><p><b>What is it?</b> ${esc(I.what||"A blood marker measured by the laboratory.")}</p>
        ${s.text&&!s.notrep&&s.key==="green"?`<p><b>What does my result mean?</b> Your result is <b>${esc(valTxt(m).toLowerCase())}</b>, which is the expected result.</p>`:s.text&&!s.notrep?`<p><b>What does my result mean?</b> Your result is <b>${esc(valTxt(m).toLowerCase())}</b>. Please see your doctor's comments.</p>`:s.key==="green"?`<p><b>What does my result mean?</b> Your result is within the normal range.</p>`:msg?`<p><b>What does my result mean?</b> ${esc(msg)}</p>`:s.key==="grey"?"":`<p><b>What does my result mean?</b> Your result is ${s.label.toLowerCase()}. Please see your doctor's comments.</p>`}
        ${s.notrep?`<p><b>Lab note:</b> This test couldn't be reported (${esc(m.text.toLowerCase())}). Your clinic will let you know if it needs repeating.</p>`:""}
        ${m.labNote?`<p class="small"><b>Lab comment:</b> ${esc(m.labNote.join(" "))}</p>`:""}
        <p class="small muted">This is general information. Your doctor's comments are specific to you.</p></div>
      <div class="trend"><b class="small">Your trend</b>${trendSVG(hist,m)}</div>
    </div></div>`;
}
function trendSVG(hist,m){
  if(hist.length<2) return `<p class="small muted">A trend will show once you have more than one result for this test.</p>`;
  const vals=hist.map(h=>+h.m.value); const lo=Math.min(...vals,m.min??Infinity)*0.85, hi=Math.max(...vals,m.max??-Infinity)*1.1;
  const W=300,H=90,P=18, x=i=>P+i*(W-2*P)/(hist.length-1), y=v=>H-P-(v-lo)/((hi-lo)||1)*(H-2*P);
  const band=(m.min!=null||m.max!=null)?`<rect x="0" y="${y(m.max??hi)}" width="${W}" height="${Math.max(0,y(m.min??lo)-y(m.max??hi))}" fill="#e4f5ec"/>`:"";
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${band}
    <polyline fill="none" stroke="#0f2b46" stroke-width="2" points="${hist.map((h,i)=>x(i)+","+y(+h.m.value)).join(" ")}"/>
    ${hist.map((h,i)=>`<circle cx="${x(i)}" cy="${y(+h.m.value)}" r="4" fill="${{green:'#1f9d63',amber:'#d98a0b',red:'#d6453d'}[statusOf(h.m).key]||'#999'}"/><text x="${x(i)}" y="${y(+h.m.value)-8}" font-size="10" text-anchor="middle" fill="#334155">${h.m.value}</text><text x="${x(i)}" y="${H-3}" font-size="9" text-anchor="middle" fill="#64748b">${new Date(h.d).toLocaleDateString('en-GB',{month:'short',year:'2-digit'})}</text>`).join("")}
  </svg><div class="small muted">Green band = normal range</div>`;
}
function pDocs(V){
  V.innerHTML=`<div class="top"><div><h1>Documents</h1><p class="sub">Lab reports and letters from the clinic.</p></div></div>
  <div class="card">${me.docs.length?me.docs.map(d=>`<div class="doc-row">${fileIcon(d.name)}<div><b>${esc(d.name)}</b><div class="small muted">${dt(d.date)} · ${d.size} · Added by ${esc(d.by)}</div></div><button class="btn ghost right" onclick="openViewer('${d.file||""}')">Open</button></div>`).join(""):'<p class="muted">No documents yet. Your laboratory report and any letters from our doctors will appear here.</p>'}</div>`;}
/* ============================================================
   CLINIC VIEWS
   ============================================================ */
function awaiting(){const out=[];db.patients.forEach(p=>p.reports.forEach(r=>{if(r.status==="awaiting")out.push({p,r})}));return out}
function flagChips(c){return `${c.red?`<span class="chip red">${c.red} out of range</span> `:""}${c.amber?`<span class="chip amber">${c.amber} borderline</span>`:""}${!c.red&&!c.amber?'<span class="chip green">All normal</span>':""}`}
function cHome(V){
  const q=awaiting(), recent=[];db.patients.forEach(p=>p.reports.filter(r=>r.status==="released").forEach(r=>recent.push({p,r})));recent.sort((a,b)=>b.r.received.localeCompare(a.r.received));
  V.innerHTML=`<div class="top"><div><h1>Review queue</h1><p class="sub">Reports read from Inuvi PDFs that a doctor needs to check before the patient can see them.</p></div>
    <button class="btn" onclick="go('upload')">${ICON.up} Upload lab report</button></div>
  <div class="grid g3 stats-row">
    <div class="card stat amber"><span class="k">Awaiting doctor review</span><span class="v">${q.length}</span></div>
    <div class="card stat"><span class="k">Active patients</span><span class="v">${db.patients.length}</span></div>
    <div class="card stat green"><span class="k">Reports released</span><span class="v">${recent.length}</span></div></div>
  ${(()=>{const nr=db.patients.filter(p=>p.unchecked);return nr.length?`<div class="card" style="margin-top:16px;border-left:4px solid var(--sky)"><h3>New online registrations (${nr.length})</h3><table class="stack-tbl"><tr><th>Patient</th><th>Date of birth</th><th>Postcode</th><th>Registered</th></tr>${nr.map(p=>`<tr class="click" onclick="go('patient',{pid:'${p.id}',navParent:'patients'})"><td><b>${esc(p.name)}</b><div class="small muted">${p.no}</div></td><td data-l="Date of birth">${p.dob}</td><td data-l="Postcode">${esc(p.postcode||"–")}</td><td data-l="Registered">${p.registeredOnline?dt(p.registeredOnline.slice(0,10)):"–"}</td></tr>`).join("")}</table></div>`:""})()}
  <div class="card" style="margin-top:16px"><h3>Awaiting review</h3>
  ${q.length?`<table class="queue-tbl"><tr><th>Patient</th><th>Test</th><th>Received</th><th>Flags</th><th></th></tr>
   ${q.map(({p,r})=>`<tr class="click" onclick="go('review',{pid:'${p.id}',rid:'${r.id}',navParent:'clinic-home'})"><td><b>${esc(p.name)}</b><div class="small muted">${p.no} · DOB ${p.dob}</div></td><td>${esc(r.title)}<div class="small muted">Specimen ${esc(r.ref)}</div></td><td>${dt(r.received)}</td><td>${flagChips(counts(r.markers))}</td><td style="white-space:nowrap"><button class="btn navy">Review</button> <button class="btn ghost" style="color:var(--red);border-color:#f3c9c6" onclick="event.stopPropagation();deleteReport('${p.id}','${r.id}')">Delete</button></td></tr>`).join("")}</table>`:'<p class="muted">Nothing waiting. All caught up.</p>'}</div>
  <div class="card" style="margin-top:16px"><h3>Recently released</h3>${recent.length?`<table class="stack-tbl"><tr><th>Patient</th><th>Test</th><th>Released</th><th>Reviewed by</th></tr>
  ${recent.slice(0,6).map(({p,r})=>`<tr class="click" onclick="go('patient',{pid:'${p.id}',navParent:'patients'})"><td><b>${esc(p.name)}</b></td><td data-l="Test">${esc(r.title)}</td><td data-l="Released">${dt(r.received)}</td><td data-l="Reviewed by">${esc(r.doctor)}</td></tr>`).join("")}</table>`:'<p class="muted">Nothing released yet.</p>'}</div>`;}
const REGISTER_URL="https://www.primelifediagnostics.co.uk/register.html";
function regLinkModal(){
  const msg=`Hello, please fill in your details for Prime Life Diagnostics using this secure form – it only takes a minute:\n${REGISTER_URL}\n\nAny questions, call us on ${CLINIC_PHONE}.`;
  modal(`<h3>Patient registration form</h3>
   <p>Send this link to anyone you'd like to register. When they submit it, they're added to <b>Patients</b> automatically (marked <span class="chip teal">New online registration</span>), you get an email and a phone alert, and they get a confirmation email with their portal set-up link.</p>
   <div class="field"><label>Link</label><input class="inp" id="regUrl" readonly value="${REGISTER_URL}" onclick="this.select()"></div>
   <div class="field"><label>Message to send by text, WhatsApp or email</label><textarea class="inp" id="regMsg" rows="5" readonly>${esc(msg)}</textarea></div>
   <div class="row"><a class="btn ghost" href="${REGISTER_URL}" target="_blank" rel="noopener">Open the form</a><button class="btn ghost right" onclick="navigator.clipboard.writeText($('regUrl').value).then(()=>toast('Link copied.'),()=>toast('Select the link and copy it.'))">Copy link</button><button class="btn" onclick="navigator.clipboard.writeText($('regMsg').value).then(()=>toast('Message copied.'),()=>toast('Select the text and copy it.'))">Copy message</button></div>`)}
function regChip(p){return p.unchecked?' <span class="chip teal">New online registration</span>':""}
async function markChecked(pid){
  await guard(async()=>{must(await sb.from("patients").update({registration_unchecked:false}).eq("id",pid),"Couldn't save");await reloadPatient(pid);audit("checked_online_registration",{patient_id:pid});toast("Marked as checked.");render()})}
function cPatients(V){
  const list=db.patients.slice().sort((a,b)=>(b.unchecked-a.unchecked)), nNew=list.filter(p=>p.unchecked).length;
  V.innerHTML=`<div class="top"><div><h1>Patients</h1><p class="sub">${db.patients.length} patients${nNew?` · <b>${nNew} new online registration${nNew>1?"s":""} to check</b>`:""}</p></div><div class="row" style="flex-wrap:wrap"><button class="btn ghost" onclick="startHalaxy()">Import Halaxy notes</button><button class="btn ghost" onclick="regLinkModal()">Send registration form</button><button class="btn" onclick="newPatientModal()">+ New patient</button></div></div>
  <div class="card"><input class="inp" placeholder="Search by name, patient ID, email or date of birth…" style="margin-bottom:14px" oninput="const q=this.value.toLowerCase();document.querySelectorAll('.prow').forEach(r=>r.style.display=r.dataset.q.includes(q)?'':'none')"><table class="stack-tbl"><tr><th>Name</th><th>Patient ID</th><th>Date of birth</th><th>Email</th><th>Reports</th></tr>
  ${list.map(p=>`<tr class="click prow" data-q="${esc((p.name+" "+p.no+" "+p.email+" "+p.dob+" "+p.postcode).toLowerCase())}" onclick="go('patient',{pid:'${p.id}',navParent:'patients'})"><td><b>${esc(p.name)}</b>${regChip(p)}${alertLine(p)}</td><td data-l="Patient ID">${p.no}</td><td data-l="Date of birth">${p.dob}</td><td data-l="Email">${esc(p.email)}</td><td data-l="Reports">${p.reports.length}</td></tr>`).join("")}</table></div>`;}
let up={step:1,pid:null,file:null,markers:[],meta:{}};
function cUpload(V){
  const steps=["Upload Inuvi PDF","Read the report","Check & send to review"];
  V.innerHTML=`<div class="top"><div><h1>Upload lab report ${up.step>1?queueInfo():""}</h1><p class="sub">Drop in the PDF that Inuvi Diagnostics emailed you. The system reads every result, matches the patient and flags anything out of range, so nobody has to type results in.</p></div></div>
  <div class="steps">${steps.map((s,i)=>`<div class="step ${up.step===i+1?'on':up.step>i+1?'done':''}"><b>${up.step>i+1?'✓':i+1}</b>${s}</div>`).join("")}</div>
  <div class="card" id="upBody"></div>`;
  const B=document.getElementById("upBody");
  if(up.step===1){
    B.innerHTML=`<div class="drop" id="drop">
        <div style="font-size:34px">📄</div><p style="margin:6px 0 4px;font-weight:700">Drag the Inuvi PDFs here</p><p class="small muted" style="margin:0 0 14px">or</p>
        <label class="btn navy">Choose PDF files<input type="file" accept="application/pdf" multiple hidden onchange="pickFiles([...this.files]);this.value=''"></label>
        <p class="small muted" style="margin:18px auto 0;max-width:460px">You can choose several PDFs at once; you'll check them one after another. Nothing is saved until you check the results and click <b>Send to doctor for review</b>.</p></div>`;
    const d=document.getElementById("drop");
    d.ondragover=e=>{e.preventDefault();d.classList.add("over")};d.ondragleave=()=>d.classList.remove("over");
    d.ondrop=e=>{e.preventDefault();d.classList.remove("over");pickFiles([...e.dataTransfer.files])};
  } else if(up.step===2){
    B.innerHTML=`<h3>Reading ${esc(up.file.name)}…</h3><div class="progress"><div id="prog"></div></div><div class="log" id="log"></div>`;
  } else renderUploadReview(B);
}
function pickFile(f){if(!f)return;if(f.type!=="application/pdf"&&!/\.pdf$/i.test(f.name))return toast("Please choose a PDF file.");up.file=f;up.step=2;render();readPdf(f)}
function pickFiles(list){const pdfs=(list||[]).filter(f=>f&&(f.type==="application/pdf"||/\.pdf$/i.test(f.name)));
  if(!pdfs.length)return toast("Please choose PDF files.");
  if(pdfs.length<list.length)toast(`${list.length-pdfs.length} file(s) skipped: only PDFs can be read.`);
  up.fixedPid=up.pid||null; up.queue=pdfs.slice(1); up.total=pdfs.length; up.done=0; pickFile(pdfs[0])}
function queueInfo(){return up.total>1?`<span class="chip teal">PDF ${up.done+1} of ${up.total}</span> `:""}
function nextInQueue(){const f=up.queue&&up.queue.shift(); if(!f) return false;
  const keep={queue:up.queue,total:up.total,done:up.done+1,fixedPid:up.fixedPid};
  up={step:1,pid:keep.fixedPid,file:null,markers:[],meta:{},...keep}; go("upload",{navParent:"upload"}); pickFile(f); return true}
function logLine(t){const l=document.getElementById("log");if(l){l.textContent+=t+"\n";l.scrollTop=l.scrollHeight}}
function setProg(p){const e=document.getElementById("prog");if(e)e.style.width=p+"%"}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function readPdf(file){
  try{
    if(!window.pdfjsLib) throw new Error("the PDF reader didn't load");
    pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    logLine("Opening PDF…");setProg(8);
    up.buf=await file.arrayBuffer();
    const pdf=await pdfjsLib.getDocument({data:up.buf.slice(0)}).promise;
    logLine(`PDF has ${pdf.numPages} page(s)`);
    const lines=[];
    for(let i=1;i<=pdf.numPages;i++){
      const tc=await (await pdf.getPage(i)).getTextContent();
      lines.push(...itemsToLines(tc.items.map(it=>({s:it.str,x:it.transform[4],y:it.transform[5],w:it.width}))));
      setProg(8+40*i/pdf.numPages);
    }
    await runParse(lines,false);
  }catch(e){logLine("Sorry, this PDF couldn't be read ("+e.message+").");logLine("Please check it is the PDF Inuvi emailed you, then try again.");setProg(100);
    const B=document.getElementById("upBody");if(B)B.insertAdjacentHTML("beforeend",`<div class="row" style="margin-top:14px"><button class="btn ghost" onclick="up.step=1;render()">Back</button>${up.queue&&up.queue.length?`<button class="btn" onclick="skipThis()">Skip to next PDF →</button>`:""}</div>`)}
}
function nameKey(n){return (n||"").toLowerCase().replace(/[^a-z ]/g,"").split(/\s+/).filter(Boolean).sort().join(" ")}
function normDob(d){const m=(d||"").match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);return m?`${+m[1]}/${+m[2]}/${m[3].length===2?"19"+m[3]:m[3]}`:""}
async function runParse(lines,slow){
  const res=parseInuvi(lines); up.meta=res.meta; up.markers=res.markers;
  const say=async(t,p,ms)=>{logLine(t);if(p)setProg(p);if(slow)await wait(ms||300)};
  await say(res.meta.lab?"Recognised lab: Inuvi Diagnostics ✓":"Lab header not recognised. Reading results anyway…",55,400);
  if(res.meta.name) await say(`Patient on report: ${res.meta.name} · DOB ${res.meta.dob||"?"} · Sex ${res.meta.sex||"?"}`,60);
  if(res.meta.specimen) await say(`Specimen ${res.meta.specimen} · collected ${res.meta.collected||"?"} · reported ${res.meta.reported||"?"}`,65);
  const match=db.patients.find(p=>normDob(p.dob)===normDob(res.meta.dob)&&nameKey(p.name)===nameKey(res.meta.name));
  up.pid=match?match.id:(up.pid&&!res.meta.name?up.pid:null);
  await say(match?`Matched to existing patient ${match.name} (${match.id}) ✓`:"No existing patient with this name and date of birth. You can create one on the next screen.",70,450);
  await say("Reading results table…",72,250);
  for(const m of res.markers){logLine(`  ${statusOf(m).key==="red"?"⚑":"✓"} ${m.name}: ${m.value??m.text} ${m.unit}  (range ${rangeText(m)})`);if(slow)await wait(35)}
  const c=counts(res.markers);
  setProg(100);
  await say(res.markers.length?`Done: ${res.markers.length} results read. ${c.red} out of range, ${c.amber} borderline.`:"No results recognised in this PDF. Is it an Inuvi report?",100,900);
  if(!slow)await wait(900);
  if(res.markers.length){up.step=3;render()}
  else{const B=document.getElementById("upBody");if(B)B.insertAdjacentHTML("beforeend",`<div class="row" style="margin-top:14px"><button class="btn ghost" onclick="up.step=1;render()">Back</button>${up.queue&&up.queue.length?`<button class="btn" onclick="skipThis()">Skip to next PDF →</button>`:""}</div>`)}
}
function renderUploadReview(B){
  const p=db.patients.find(x=>x.id===up.pid), c=counts(up.markers);
  B.innerHTML=`<div class="grid up-grid" style="grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:20px;margin-bottom:18px">
   <div><h3 style="margin:0 0 4px">Read from the PDF</h3>
    <p class="small muted" style="margin:0">Name on report: <b>${esc(up.meta.name||"–")}</b> · DOB <b>${esc(up.meta.dob||"–")}</b> · Sex ${esc(up.meta.sex||"–")}<br>Specimen ${esc(up.meta.specimen||"–")} · Collected ${esc(up.meta.collected||"–")} · Reported ${esc(up.meta.reported||"–")}</p>
    <div style="margin-top:10px">${flagChips(c)} <span class="chip grey">${up.markers.length} results</span></div></div>
   <div><div class="field" style="margin:0"><label>Patient record</label>
    <select class="inp" onchange="if(this.value==='__new')newPatientModal({name:titleName(up.meta.name),dob:up.meta.dob,fromUpload:true});else{up.pid=this.value;up.sampleId=undefined;render()}">
     <option value="" ${!p?"selected":""} disabled>Choose patient…</option>
     ${db.patients.map(x=>`<option value="${x.id}" ${p&&p.id===x.id?"selected":""}>${esc(x.name)} · ${x.dob}</option>`).join("")}
     <option value="__new">+ Create new patient from this report</option></select></div>
    ${p?`<p class="small" style="color:var(--green);margin:6px 0 0">✓ Will be added to ${esc(p.name)}'s record</p>`:`<p class="small" style="color:#a86a05;margin:6px 0 0">No matching patient. Choose one or create a new one.</p>`}
    <div class="field" style="margin:12px 0 0"><label>Test / package name</label><input class="inp" id="upTitle" value="${esc(up.meta.title||guessTitle(up.markers))}" onchange="up.meta.title=this.value"></div>
    ${p?uploadSampleField(p):""}</div></div>
  ${reviewTable(up.markers,"up")}
  <div class="row" style="margin-top:12px"><button class="btn ghost" onclick="up.markers.push({name:'',value:'',unit:'',min:null,max:null,section:'Other'});render()">+ Add a result</button></div>
  <div class="row" style="margin-top:22px;border-top:1px solid var(--line);padding-top:18px"><button class="btn ghost" onclick="up={step:1,pid:null,file:null,markers:[],meta:{}};render()">Start again</button>${up.queue&&up.queue.length?`<button class="btn ghost" onclick="skipThis()">Skip this PDF</button>`:""}
  <button class="btn right" ${p?"":"disabled"} onclick="saveUpload()">${up.queue&&up.queue.length?"Send to review &amp; open next PDF →":"Send to doctor for review →"}</button></div>`;
}
function titleName(n){if(!n)return"";const parts=n.split(/\s+/);const sur=parts.shift();return [...parts,sur].map(w=>w.charAt(0).toUpperCase()+w.slice(1).toLowerCase()).join(" ")}
function guessTitle(ms){const secs=new Set(ms.map(m=>m.section));if(secs.size>=8)return"Advanced Health Check";if(secs.has("Sex Hormones"))return"Hormone Check";if(secs.has("Lipid Profile"))return"Cholesterol Check";return"Blood Test"}
function reviewTable(markers,src){
  let lastSec=null;
  return `<table class="rv-tbl"><tr><th>Test (as on Inuvi report)</th><th>Result</th><th>Unit</th><th>Min</th><th>Max</th><th style="width:26%">Where it falls</th><th>Status</th><th></th></tr>
  ${markers.map((m,i)=>{const s=statusOf(m);const head=m.section!==lastSec?`<tr class="rv-sec"><td colspan="8" style="background:#f6f9fb;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:var(--muted)">${esc(m.section)}</td></tr>`:"";lastSec=m.section;
   return head+`<tr class="rv-row"><td><input value="${esc(m.name)}" onchange="editM('${src}',${i},'name',this.value)">${m.labNote?`<div class="small muted" style="margin-top:3px">Lab comment attached</div>`:""}</td>
   <td data-l="Result"><input class="num" value="${esc(String(m.value??m.text??""))}" placeholder="e.g. 4.2 or Negative" title="Type a number, or text such as Negative, Positive, Not detected, <0.5" onchange="editM('${src}',${i},'value',this.value)">${m.flag?`<div class="small" style="color:var(--red);font-weight:700">Lab flag: ${m.flag}</div>`:""}</td>
   <td style="white-space:nowrap" class="small">${unitTxt(m.unit)}</td>
   <td data-l="Min"><input class="num" value="${m.min??''}" placeholder="–" onchange="editM('${src}',${i},'min',this.value)"></td>
   <td data-l="Max"><input class="num" value="${m.max??''}" placeholder="–" onchange="editM('${src}',${i},'max',this.value)"></td>
   <td>${barHTML(m)}</td><td><span class="chip ${s.key}">${esc(s.label)}</span>${s.text&&!s.notrep?`<select class="qual-sel" title="Change the colour for this text result" onchange="editM('${src}',${i},'qual',this.value)"><option value=""${m.qual?"":" selected"}>Auto</option><option value="green"${m.qual==="green"?" selected":""}>Normal (green)</option><option value="amber"${m.qual==="amber"?" selected":""}>Borderline (amber)</option><option value="red"${m.qual==="red"?" selected":""}>Abnormal (red)</option><option value="grey"${m.qual==="grey"?" selected":""}>No colour (grey)</option></select>`:""}</td>
   <td><button class="back" style="margin:0;color:var(--red)" title="Remove" onclick="delM('${src}',${i})">✕</button></td></tr>`}).join("")}</table>`;
}
function listFor(src){if(src==="up")return up.markers;const p=db.patients.find(x=>x.id===ctx.pid);return p.reports.find(r=>r.id===ctx.rid).markers}
function editM(src,i,k,v){const m=listFor(src)[i];
  if(src!=="up"){keepDraft()}
  if(src!=="up"&&ctx.draftOk){ctx.draftOk=false;toast("A result was changed. Please confirm the doctor's review again before releasing.")}   // the doctor must have seen the final values
  if(k==="name")m.name=v; else if(k==="value"){v=String(v).trim();if(v===""){m.value=null;delete m.text}else if(/^-?\d+(\.\d+)?$/.test(v)){m.value=parseFloat(v);delete m.text;delete m.qual}else{m.value=null;m.text=v}}
  else if(k==="qual"){if(v)m.qual=v;else delete m.qual} else m[k]=v===""?null:parseFloat(v);
  m.flag="";render();}
function delM(src,i){if(src!=="up"){keepDraft();ctx.draftOk=false}listFor(src).splice(i,1);render()}/* =====================================================================
   PATIENT: profile + view logging
   ===================================================================== */
const viewed=new Set();
function logView(r){if(viewed.has(r.id))return;viewed.add(r.id);audit("viewed_report",{patient_id:me.id,report_id:r.id})}
function pProfile(V){
  V.innerHTML=`<div class="top"><div><h1>My details</h1><p class="sub">To change your name, date of birth or contact details, please contact the clinic.</p></div></div>
  <div class="grid g2"><div class="card">
    <div class="field"><label>Full name</label><input class="inp" value="${esc(me.name)}" disabled></div>
    <div class="field"><label>Patient ID</label><input class="inp" value="${esc(me.no)}" disabled></div>
    <div class="field"><label>Date of birth</label><input class="inp" value="${esc(me.dob)}" disabled></div>
    <div class="field"><label>Email</label><input class="inp" value="${esc(me.email)}" disabled></div>
    <div class="field" style="margin:0"><label>Mobile</label><input class="inp" value="${esc(me.phone||"–")}" disabled></div>
    <p class="small muted" style="margin:14px 0 0">Need to update something? Call <b>${CLINIC_PHONE}</b> or email <b>${CLINIC_EMAIL}</b>.</p></div>
  <div class="card"><h3>Password</h3><p class="small muted">Use at least 10 characters. Don't reuse a password from another site.</p>
    <button class="btn ghost" onclick="changePwModal()">Change password</button>
    ${NB?`<h3 style="margin-top:24px">App settings</h3>${nativeSettingsHtml()}`:`<h3 style="margin-top:24px">Notifications</h3>${webNotificationSettingsHtml()}${isStandalone()?"":`<h3 style="margin-top:24px">Use the portal like an app</h3>${installHelp()}`}`}
    <h3 style="margin-top:24px">Your data</h3><p class="small muted">You can ask for a copy of your data at any time by emailing <b>${CLINIC_EMAIL}</b>.</p>
    <h3 style="margin-top:24px">Delete your portal account</h3><p class="small muted">This permanently deletes your login. Your clinical records are kept securely by the clinic for 8 years, as the law requires, and you can still get your results by contacting us.</p>
    <button class="btn ghost" style="color:var(--red);border-color:#f3c9c6" onclick="deleteAccountModal()">Delete my account</button></div></div>`;
}
function deleteAccountModal(){
  modal(`<h3>Delete your portal account?</h3><p class="small muted">You won't be able to sign in any more. Your results stay with the clinic, and you can create a new account later with the same email address.</p>
   <div class="field"><label>Type DELETE to confirm</label><input class="inp" id="delConfirm" autocomplete="off"></div>
   <div class="row"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right" style="background:var(--red)" onclick="deleteAccount()">Delete my account</button></div>`);
}
async function deleteAccount(){
  if($("delConfirm").value.trim().toUpperCase()!=="DELETE") return toast("Please type DELETE to confirm.");
  await guard(async()=>{
    must(await sb.rpc("delete_my_account"),"Couldn't delete your account");
    closeModal(); try{await sb.auth.signOut()}catch(e){}
    role=null;me=null;showLogin();loginMsg("Your account has been deleted","Your portal login has been removed. If you need your results in future, please contact us on <b>"+CLINIC_PHONE+"</b>.");
  },"Deleting…");
}
function changePwModal(){
  modal(`<h3>Change password</h3><form onsubmit="event.preventDefault();savePw()">
   <div class="field"><label>New password</label><input class="inp" type="password" id="np1" autocomplete="new-password" minlength="10" required></div>
   <div class="field"><label>Confirm new password</label><input class="inp" type="password" id="np2" autocomplete="new-password" minlength="10" required></div>
   <div class="row"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right">Save password</button></div></form>`);
}
async function savePw(){
  const a=$("np1").value,b=$("np2").value; if(a.length<10)return toast("Please use at least 10 characters."); if(a!==b)return toast("The two passwords don't match.");
  await guard(async()=>{if(await needsMfaCode()){closeModal();return startMfa(()=>{showApp();changePwModal()})}
    must(await sb.auth.updateUser({password:a}),"Couldn't change password");closeModal();toast("Password changed.")});
}

/* =====================================================================
   CLINIC: patient record
   ===================================================================== */
function cPatient(V){
  const p=db.patients.find(x=>x.id===ctx.pid); if(!p) return go("patients");
  const tab=PTABS.some(t=>t[0]===ctx.tab)?ctx.tab:"overview";
  V.innerHTML=`<button class="back" onclick="go('patients')">← Patients</button>
  <div class="top"><div><h1>${esc(p.name)}</h1><p class="sub">${p.no} · DOB ${p.dob}${p.sex?" · "+(p.sex==="F"?"Female":"Male"):""} · ${esc(p.email||"no email")} · ${esc(p.phone||"no mobile")}</p>
     <p class="sub" style="margin-top:2px">${p.postcode?esc([p.addr1,p.addr2,p.town,p.postcode].filter(Boolean).join(", ")):"No address on record"}</p>
     <div style="margin-top:8px">${p.user_id?'<span class="chip green">Portal account active</span>':'<span class="chip amber">Not signed up to the portal yet</span>'}</div></div>
   <div class="row"><button class="btn navy" onclick="bookPatient('${p.id}')">${ICON.cal} Book appointment</button><button class="btn ghost" onclick="editPatientModal('${p.id}')">Edit details</button><button class="btn ghost" style="color:var(--red);border-color:#f3c9c6" onclick="deletePatientModal('${p.id}')">Delete patient</button>${p.user_id?"":`<button class="btn ghost" onclick="inviteModal('${p.id}')">Invite to portal</button>`}<button class="btn" onclick="up={step:1,pid:'${p.id}',file:null,markers:[],meta:{}};go('upload',{navParent:'upload'})">${ICON.up} Upload report</button></div></div>
  ${p.unchecked?`<div class="card" style="margin-bottom:18px;border-left:4px solid var(--sky)"><div class="row" style="align-items:center"><div><b>New online registration</b><div class="small muted">Filled in by the patient on ${p.registeredOnline?dt(p.registeredOnline.slice(0,10)):"the registration form"}. Please check the details above, then mark as checked.</div></div><button class="btn right" onclick="markChecked('${p.id}')">Mark as checked</button></div></div>`:""}
  ${alertsCard(p)}
  <div class="filters" style="margin:0 0 18px;flex-wrap:wrap" role="group" aria-label="Sections">${PTABS.map(t=>`<button class="${tab===t[0]?"on":""}" onclick="ctx.tab='${t[0]}';render()">${t[1]}</button>`).join("")}</div>
  ${({overview:()=>overviewCards(p),results:()=>`  <div class="card"><h3>Reports</h3>${p.reports.length?`<table class="stack-tbl"><tr><th>Test</th><th>Sample date</th><th>Status</th><th>Flags</th></tr>${p.reports.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(r=>`<tr class="click" onclick="go('review',{pid:'${p.id}',rid:'${r.id}',navParent:'patients'})"><td><b>${esc(r.title)}</b><div class="small muted">Specimen ${esc(r.ref||"–")}</div></td><td data-l="Sample date">${dt(r.date)}</td><td>${r.status==="released"?'<span class="chip green">Released to patient</span>':'<span class="chip amber">Awaiting review</span>'}</td><td>${flagChips(counts(r.markers))}</td></tr>`).join("")}</table>`:'<p class="muted">No reports yet. Upload an Inuvi PDF to add one.</p>'}</div>
  <div class="card" style="margin-top:18px"><div class="row" style="margin-bottom:14px"><h3 style="margin:0">Samples sent to the lab</h3><button class="btn ghost right" onclick="sampleModal('${p.id}')">+ Add sample</button></div>
   ${p.samples.length?sampleTable(p.samples.map(x=>({p,x})),false):'<p class="muted" style="margin:0">No samples logged yet.</p>'}</div>
  ${trendCard(p)}`,clinical:()=>historyCard(p)+notesCard(p)+consentCard(p),docs:()=>`  <div class="card"><h3>Documents</h3>${p.docs.length?p.docs.map(d=>`<div class="doc-row">${fileIcon(d.name)}<div><b>${esc(d.name)}</b><div class="small muted">${dt(d.date)} · ${d.size} · ${esc(d.by)}${d.kind==="lab_report"?" · Lab report":d.kind==="letter"?" · Doctor's letter":""}${d.staffOnly?' <span class="chip grey">Staff only</span>':""}</div></div><div class="right row"><button class="btn ghost" onclick="openViewer('${d.file}')">Open</button>${d.kind==="other"?`<button class="btn ghost" style="color:var(--red)" onclick="removeDoc('${p.id}','${d.docId}')">Remove</button>`:""}</div></div>`).join(""):'<p class="muted">None.</p>'}
   <div style="margin-top:12px"><label class="btn ghost" style="display:inline-flex">+ Upload documents for patient<input type="file" accept=".pdf,.docx" multiple hidden onchange="addDoc('${p.id}',this)"></label>
   <span class="small muted" style="margin-left:8px">You can choose several files at once. The patient can see documents you add here.</span></div></div>`,contact:()=>contactCard(p)})[tab]()}`;
}
async function addDoc(pid,inp){const all=[...(inp.files||[])];inp.value="";if(!all.length)return;
  const ok=all.filter(f=>/\.(pdf|docx)$/i.test(f.name)), bad=all.length-ok.length;
  if(!ok.length) return toast("Please choose Word (.docx) or PDF files.");
  await guard(async()=>{let n=0;for(const f of ok){n++;setBusyText(`Uploading ${n} of ${ok.length}…`);await uploadFile(pid,"docs",f,null,"other",null,true);audit("uploaded_document",{patient_id:pid,details:{name:f.name}})}
    await reloadPatient(pid);toast(`${ok.length} document${ok.length>1?"s":""} added to the patient's record.${bad?` ${bad} skipped (only .docx and PDF).`:""}`);render()},"Uploading…")}
function setBusyText(t){const el=document.getElementById("busyMsg");if(el)el.textContent=t}
async function removeDoc(pid,docId){
  const pd=db.patients.find(x=>x.id===pid)?.docs.find(x=>x.docId===docId);
  if(!await confirmBox(pd?.staffOnly?"Remove this staff-only document? This can't be undone.":"Remove this document? The patient will no longer see it."))return;
  await guard(async()=>{await deleteDocument(docId);await reloadPatient(pid);audit("removed_document",{patient_id:pid});render()},"Removing…")}
function confirmBox(msg){return new Promise(res=>{window._cb=v=>{closeModal();res(v)};modal(`<h3>Are you sure?</h3><p>${esc(msg)}</p><div class="row"><button class="btn ghost" onclick="_cb(false)">Cancel</button><button class="btn right" onclick="_cb(true)">Yes, continue</button></div>`)})}
function inviteText(p){const url=SITE_URL;return `Hello ${p.name.split(" ")[0]}, your Prime Life Diagnostics results will be available in our secure patient portal.\n\n1. Go to ${url}\n2. Choose "Create account"\n3. Use this email address: ${p.email}\n4. Click the link in the confirmation email, then sign in.\n\nAny questions, call us on ${CLINIC_PHONE}.`}
function inviteModal(pid){const p=db.patients.find(x=>x.id===pid);
  if(!p.email) return toast("Add an email address for this patient first (Edit details).");
  modal(`<h3>Invite ${esc(p.name)} to the portal</h3>
   <p>We'll email <b>${esc(p.email)}</b> a personal <b>Set up your results portal</b> link. They just choose a password and they're in – their account links to this record automatically.</p>
   <p class="small muted">The link works once and lasts 90 days. Sending again replaces any earlier link.</p>
   <div class="row" style="margin-top:12px"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right" onclick="sendInvite('${p.id}')">Email set-up link</button></div>
   <details style="margin-top:14px"><summary class="small muted" style="cursor:pointer">Or copy a message to send by text or WhatsApp</summary>
   <textarea class="inp" id="invTxt" rows="8" readonly style="margin-top:8px">${esc(inviteText(p))}</textarea>
   <div class="row" style="margin-top:8px"><button class="btn ghost right" onclick="navigator.clipboard.writeText($('invTxt').value).then(()=>toast('Copied.'),()=>toast('Select the text and copy it.'))">Copy message</button></div></details>`)}
async function portalEmail(action,pid){
  const {data:{session}}=await sb.auth.getSession(); if(!session) throw new Error("Please sign in again.");
  const r=await fetch(`${CFG.supabaseUrl}/functions/v1/portal-setup`,{method:"POST",headers:{"Content-Type":"application/json",apikey:CFG.supabaseKey,Authorization:"Bearer "+session.access_token},body:JSON.stringify({action,patient_id:pid})});
  const d=await r.json().catch(()=>({})); if(!r.ok||!d.ok) throw new Error(d.error||"Couldn't send the email");
  return d;
}
async function sendWelcome(pid,name){
  try{const d=await portalEmail("welcome",pid);
    toast(d.kind==="ready"?`${name} already has a portal account – "Your portal is ready" email sent to ${d.email}.`:`Portal set-up link emailed to ${d.email}.`);
  }catch(e){toast(`${name} was added, but the welcome email couldn't be sent: ${e.message}. You can use "Invite to portal" on their record.`)}
}
async function sendInvite(pid){
  await guard(async()=>{
    const {data:{session}}=await sb.auth.getSession(); if(!session) throw new Error("Please sign in again.");
    const r=await fetch(`${CFG.supabaseUrl}/functions/v1/portal-setup`,{method:"POST",headers:{"Content-Type":"application/json",apikey:CFG.supabaseKey,Authorization:"Bearer "+session.access_token},body:JSON.stringify({action:"invite",patient_id:pid})});
    const d=await r.json().catch(()=>({})); if(!r.ok||!d.ok) throw new Error(d.error||"Couldn't send the invitation");
    closeModal(); toast("Set-up link emailed to "+d.email);
  },"Sending…");
}
function patientForm(p={}){return `
  <div class="field"><label>Full name</label><input class="inp" id="npName" value="${esc(p.name||"")}" placeholder="e.g. Emma Wilson"></div>
  <div class="grid" style="grid-template-columns:1fr 1fr;gap:12px"><div class="field"><label>Date of birth</label><input class="inp" id="npDob" value="${esc(p.dob&&p.dob!=="–"?p.dob:"")}" placeholder="DD/MM/YYYY"></div>
   <div class="field"><label>Sex</label><select class="inp" id="npSex"><option value="">–</option><option value="F" ${p.sex==="F"?"selected":""}>Female</option><option value="M" ${p.sex==="M"?"selected":""}>Male</option></select></div></div>
  <div class="field"><label>Email (used for their portal login)</label><input class="inp" id="npEmail" type="email" value="${esc(p.email||"")}" placeholder="name@example.com"></div>
  <div class="field"><label>Mobile</label><input class="inp" id="npPhone" value="${esc(p.phone||"")}" placeholder="07…"></div>
  <div class="field"><label>Address line 1</label><input class="inp" id="npAddr1" value="${esc(p.addr1||"")}" placeholder="House number and street"></div>
  <div class="field"><label>Address line 2 (optional)</label><input class="inp" id="npAddr2" value="${esc(p.addr2||"")}"></div>
  <div class="grid" style="grid-template-columns:1fr 1fr;gap:12px"><div class="field"><label>Town or city</label><input class="inp" id="npTown" value="${esc(p.town||"")}"></div>
   <div class="field"><label>Postcode</label><input class="inp" id="npPostcode" value="${esc(p.postcode||"")}" placeholder="DN11 8JN" style="text-transform:uppercase"></div></div>
  <label class="small" style="display:flex;gap:9px;align-items:center;margin:0 0 16px;cursor:pointer"><input type="checkbox" id="npNoRem" style="width:20px;height:20px;flex:none;margin:0" ${p.noReminders?"checked":""}><span>Patient doesn't want appointment reminder emails</span></label>
  <div class="grid" style="grid-template-columns:1fr 1fr;gap:12px"><div class="field"><label>Emergency contact (optional)</label><input class="inp" id="npEmName" maxlength="160" value="${esc(p.emName||"")}" placeholder="Name and relationship"></div><div class="field"><label>Their phone</label><input class="inp" id="npEmPhone" type="tel" maxlength="40" value="${esc(p.emPhone||"")}"></div></div>
  <div class="field"><label>How they heard about us</label><select class="inp" id="npHeard"><option value="">Not recorded</option>${[...new Set([...HEARD,p.heard].filter(Boolean))].map(h=>`<option ${p.heard===h?"selected":""}>${esc(h)}</option>`).join("")}</select></div>
  <label class="small" style="display:flex;gap:9px;align-items:center;margin:0 0 10px;cursor:pointer"><input type="checkbox" id="npRep" style="width:20px;height:20px;flex:none;margin:0" ${p.okRepeat?"checked":""}><span>Patient agrees to be invited for repeat tests</span></label>
  <label class="small" style="display:flex;gap:9px;align-items:center;margin:0 0 18px;cursor:pointer"><input type="checkbox" id="npOffers" style="width:20px;height:20px;flex:none;margin:0" ${p.okOffers?"checked":""}><span>Patient agrees to receive offers and news</span></label>`}
function readPatientForm(){const name=$("npName").value.trim(),dobTxt=$("npDob").value.trim(),dob=isoFromUk(dobTxt);
  if(!name){toast("Please enter a name.");return null} if(dobTxt&&!dob){toast("Please enter the date of birth as DD/MM/YYYY.");return null}
  let pc=$("npPostcode").value.toUpperCase().replace(/\s+/g,"");
  if(pc&&!/^[A-Z]{1,2}[0-9][A-Z0-9]?[0-9][A-Z]{2}$/.test(pc)){toast("Please enter a valid UK postcode.");return null}
  if(pc)pc=pc.slice(0,-3)+" "+pc.slice(-3);
  return {full_name:name,dob,sex:$("npSex").value||null,email:$("npEmail").value.trim().toLowerCase()||null,phone:$("npPhone").value.trim()||null,
    address_line1:$("npAddr1").value.trim()||null,address_line2:$("npAddr2").value.trim()||null,town:$("npTown").value.trim()||null,postcode:pc||null,no_reminders:$("npNoRem").checked,
    emergency_name:$("npEmName").value.trim()||null,emergency_phone:$("npEmPhone").value.trim()||null,heard_from:$("npHeard").value||null,ok_repeat_invites:$("npRep").checked,ok_offers:$("npOffers").checked}}
function newPatientModal(pref={}){
  modal(`<h3>New patient</h3>${patientForm({name:pref.name,dob:pref.dob,sex:pref.sex})}
  <div class="row"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right" onclick="createPatient(${pref.fromUpload?"true":"false"})">Create patient</button></div>`)}
async function createPatient(fromUpload){const v=readPatientForm();if(!v)return;
  await guard(async()=>{
    const row=must(await sb.from("patients").insert(v).select().single(),"Couldn't create patient");
    await reloadPatient(row.id); audit("created_patient",{patient_id:row.id}); closeModal();
    toast(`${v.full_name} added.`);
    if(row.email) sendWelcome(row.id,v.full_name);   // "portal is ready" or set-up invitation – runs in the background
    if(fromUpload){up.pid=row.id;render()} else go("patient",{pid:row.id,navParent:"patients"});
  })}
function editPatientModal(pid){const p=db.patients.find(x=>x.id===pid);
  modal(`<h3>Edit patient details</h3>${patientForm(p)}<div class="row"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right" onclick="savePatient('${pid}')">Save</button></div>`)}
async function savePatient(pid){const v=readPatientForm();if(!v)return;
  await guard(async()=>{must(await sb.from("patients").update(v).eq("id",pid),"Couldn't save");await reloadPatient(pid);audit("edited_patient",{patient_id:pid});closeModal();toast("Saved.");render()})}

/* =====================================================================
   CLINIC: samples sent to the lab (tests, tracking number, lab, date, status)
   Status moves on by itself: uploading the lab PDF = "Report received",
   releasing it to the patient = "Results reported". Staff can also change it by hand.
   ===================================================================== */
const SAMPLE_STATUS={sent:["Sent","amber"],received:["Report received","teal"],reported:["Results reported","green"]};
const SAMPLE_LABS=["Inuvi","Synlab"];
function bySent(a,b){return (b.sent||"").localeCompare(a.sent||"")||(b.created||"").localeCompare(a.created||"")}
function findSample(id){for(const p of db.patients){const x=p.samples.find(s=>s.id===id);if(x)return {p,x}}return {}}
function sentAgo(x){if(x.status!=="sent"||!x.sent)return"";const n=Math.round((Date.parse(today())-Date.parse(x.sent))/864e5);return n<0?"":n===0?"today":n===1?"1 day ago":n+" days ago"}
function sampleTable(list,withPatient){
  return `<table class="stack-tbl"><tr>${withPatient?"<th>Patient</th>":""}<th>Tests requested</th><th>Tracking number</th><th>Lab</th><th>Date sent</th><th>Status</th><th></th></tr>
  ${list.map(({p,x})=>`<tr class="srow" data-q="${esc([p.name,p.no,p.dob,x.tests,x.tracking,x.lab].join(" ").toLowerCase())}">
   ${withPatient?`<td><button class="back" style="margin:0;text-align:left" onclick="go('patient',{pid:'${p.id}',navParent:'patients'})">${esc(p.name)}</button><div class="small muted">${p.no} · DOB ${p.dob}</div></td>`:""}
   <td data-l="Tests"${withPatient?"":' style="font-weight:700"'}>${esc(x.tests)}</td><td data-l="Tracking number">${esc(x.tracking||"–")}</td><td data-l="Lab">${esc(x.lab)}</td>
   <td data-l="Date sent" style="white-space:nowrap">${dt(x.sent)}${sentAgo(x)?` <span class="small muted">(${sentAgo(x)})</span>`:""}</td>
   <td><select class="st-sel ${SAMPLE_STATUS[x.status][1]}" aria-label="Status" onchange="setSampleStatus('${x.id}',this.value)">${Object.entries(SAMPLE_STATUS).map(([k,v])=>`<option value="${k}"${k===x.status?" selected":""}>${v[0]}</option>`).join("")}</select></td>
   <td><button class="btn ghost" style="padding:8px 14px" onclick="sampleModal('${p.id}','${x.id}')">Edit</button></td></tr>`).join("")}</table>`;
}
let sampleFilter="all", sampleSearch="";
function filterSamples(q){sampleSearch=q.toLowerCase();document.querySelectorAll(".srow").forEach(r=>r.style.display=r.dataset.q.includes(sampleSearch)?"":"none")}
function cSamples(V){
  const all=[];db.patients.forEach(p=>p.samples.forEach(x=>all.push({p,x})));all.sort((a,b)=>bySent(a.x,b.x));
  const n=k=>all.filter(o=>o.x.status===k).length, list=sampleFilter==="all"?all:all.filter(o=>o.x.status===sampleFilter);
  V.innerHTML=`<div class="top"><div><h1>Samples</h1><p class="sub">Every sample sent to the lab, newest first. Only staff can see this.</p></div><button class="btn" onclick="sampleModal()">+ Add sample</button></div>
  <div class="card"><div class="filters" style="margin-bottom:14px">${[["all","All",all.length],...Object.entries(SAMPLE_STATUS).map(([k,v])=>[k,v[0],n(k)])].map(f=>`<button class="${sampleFilter===f[0]?"on":""}" onclick="sampleFilter='${f[0]}';render()">${f[1]} (${f[2]})</button>`).join("")}</div>
  <input class="inp" placeholder="Search by patient, test, tracking number or lab…" style="margin-bottom:14px" value="${esc(sampleSearch)}" oninput="filterSamples(this.value)">
  ${list.length?sampleTable(list,true):`<p class="muted">${all.length?"No samples with this status.":"No samples logged yet."}</p>`}</div>`;
  if(sampleSearch) filterSamples(sampleSearch);
}
function sampleModal(pid,sid){
  const x=sid?findSample(sid).x:null, lab=x?x.lab:SAMPLE_LABS[0], known=SAMPLE_LABS.includes(lab), p=db.patients.find(q=>q.id===pid);
  modal(`<h3>${x?"Edit sample":"Add sample"}</h3><form onsubmit="event.preventDefault();saveSample('${sid||""}')">
   <div class="field"><label for="smPid">Patient</label>${p?`<input type="hidden" id="smPid" value="${p.id}"><div><b>${esc(p.name)}</b> <span class="small muted">${p.no} · DOB ${p.dob}</span></div>`:`<select class="inp" id="smPid" required><option value="">Choose patient…</option>${db.patients.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(q=>`<option value="${q.id}">${esc(q.name)} · ${q.dob}</option>`).join("")}</select>`}</div>
   <div class="field"><label for="smTests">Tests requested</label><input class="inp" id="smTests" required value="${esc(x?x.tests:"")}" placeholder="e.g. Thyroid + thyroid antibodies"></div>
   <div class="field"><label for="smTrack">Tracking number</label><input class="inp" id="smTrack" value="${esc(x?x.tracking:"")}" placeholder="e.g. MZ123456789GB" autocapitalize="characters" autocomplete="off"></div>
   <div class="grid" style="grid-template-columns:1fr 1fr;gap:12px"><div class="field"><label for="smLab">Lab</label><select class="inp" id="smLab" onchange="$('smOtherWrap').classList.toggle('hidden',this.value!=='__other')">${SAMPLE_LABS.map(l=>`<option${l===lab?" selected":""}>${l}</option>`).join("")}<option value="__other"${known?"":" selected"}>Other…</option></select></div>
    <div class="field"><label for="smSent">Date sent</label><input class="inp" id="smSent" type="date" value="${x?x.sent||"":today()}"></div></div>
   <div class="field${known?" hidden":""}" id="smOtherWrap"><label for="smOther">Lab name</label><input class="inp" id="smOther" value="${known?"":esc(lab)}"></div>
   <div class="field"><label for="smStatus">Status</label><select class="inp" id="smStatus">${Object.entries(SAMPLE_STATUS).map(([k,v])=>`<option value="${k}"${x&&x.status===k?" selected":""}>${v[0]}</option>`).join("")}</select></div>
   <div class="row"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button>${x?`<button type="button" class="btn ghost" style="color:var(--red);border-color:#f3c9c6" onclick="deleteSample('${sid}')">Delete</button>`:""}<button class="btn right">${x?"Save":"Add sample"}</button></div></form>`);
}
async function saveSample(sid){
  const pid=$("smPid").value, tests=$("smTests").value.trim(), lab=$("smLab").value==="__other"?$("smOther").value.trim():$("smLab").value;
  if(!pid) return toast("Please choose a patient."); if(!tests) return toast("Please enter the tests requested."); if(!lab) return toast("Please enter the lab's name.");
  const v={tests,lab,tracking_no:$("smTrack").value.toUpperCase().replace(/\s+/g,"")||null,sent_on:$("smSent").value||null,status:$("smStatus").value};
  await guard(async()=>{
    if(sid) must(await sb.from("lab_samples").update(v).eq("id",sid),"Couldn't save sample");
    else must(await sb.from("lab_samples").insert({patient_id:pid,...v}),"Couldn't add sample");
    audit(sid?"edited_sample":"added_sample",{patient_id:pid,details:{tracking:v.tracking_no,lab,status:v.status}});
    await reloadPatient(pid); closeModal(); toast(sid?"Saved.":"Sample added."); render();
  });
}
async function setSampleStatus(sid,status){
  const {p}=findSample(sid); if(!p) return;
  await guard(async()=>{
    must(await sb.from("lab_samples").update({status}).eq("id",sid),"Couldn't change status");
    audit("changed_sample_status",{patient_id:p.id,details:{status}});
    await reloadPatient(p.id); toast("Status changed to "+SAMPLE_STATUS[status][0]+".");
  });
  render();
}
async function deleteSample(sid){
  const {p,x}=findSample(sid); if(!p) return;
  if(!await confirmBox(`Delete this sample record for ${p.name} (${x.tests})? Any report already uploaded is kept.`)) return;
  await guard(async()=>{must(await sb.from("lab_samples").delete().eq("id",sid),"Couldn't delete sample");audit("deleted_sample",{patient_id:p.id,details:{tests:x.tests,tracking:x.tracking||null}});await reloadPatient(p.id);toast("Sample deleted.");render()},"Deleting…");
}
/* upload screen: which logged sample does this PDF belong to? Picked automatically when only one is waiting. */
function sampleSync({error}){if(error){console.error("sample status",error);setTimeout(()=>toast("The sample's status couldn't be updated – please change it on the Samples page."),3400)}}   // never blocks saving or releasing a report
function waitingSamples(p){return p.samples.filter(x=>x.status==="sent"&&!x.reportId)}
function uploadSample(p){const w=waitingSamples(p);return up.sampleId===undefined?(w.length===1?w[0]:null):w.find(x=>x.id===up.sampleId)||null}
function uploadSampleField(p){const w=waitingSamples(p), sel=uploadSample(p); if(!w.length) return "";
  return `<div class="field" style="margin:12px 0 0"><label>Which sample is this report for?</label><select class="inp" onchange="up.sampleId=this.value;render()"><option value="">${w.length>1&&up.sampleId===undefined?"Choose sample…":"None of these"}</option>${w.map(x=>`<option value="${x.id}"${sel&&sel.id===x.id?" selected":""}>${esc(x.tests)} · sent ${dt(x.sent)}</option>`).join("")}</select>
   <p class="small muted" style="margin:6px 0 0">${sel?"It will be marked as Report received.":"Choose one to mark it as Report received."}</p></div>`}

/* =====================================================================
   CLINIC: save an uploaded Inuvi report
   ===================================================================== */
function skipThis(){ if(!nextInQueue()){up={step:1,pid:null,file:null,markers:[],meta:{}};render()} }
async function saveUpload(){
  const p=db.patients.find(x=>x.id===up.pid); if(!p) return toast("Choose a patient first.");
  const valid=up.markers.filter(m=>m.name); if(!valid.length) return toast("Add at least one result first.");
  const title=($("upTitle")||{}).value||guessTitle(valid);
  await guard(async()=>{
    const rep=must(await sb.from("reports").insert({patient_id:p.id,title,specimen_no:up.meta.specimen||null,collected_on:isoFromUk(up.meta.collected),reported_on:isoFromUk(up.meta.reported),status:"awaiting"}).select().single(),"Couldn't save report");
    await saveResults(rep.id,valid);
    if(up.buf) await uploadFile(p.id,rep.id,{name:up.file.name,size:up.file.size,type:"application/pdf"},up.buf,"lab_report",rep.id,true);
    const smp=uploadSample(p);
    if(smp) sampleSync(await sb.from("lab_samples").update({status:"received",report_id:rep.id}).eq("id",smp.id));
    audit("uploaded_report",{patient_id:p.id,report_id:rep.id,details:{specimen:up.meta.specimen,results:valid.length}});
    await reloadPatient(p.id);
    const batch=up.total>1, total=up.total;
    if(nextInQueue()){ toast("Saved. Reading the next PDF…"); return; }
    up={step:1,pid:null,file:null,markers:[],meta:{}};
    if(batch){ toast(`All ${total} reports saved and added to the review queue.`); go("clinic-home"); return; }
    toast("Report saved and added to the review queue.");
    go("review",{pid:p.id,rid:rep.id,navParent:"clinic-home"});
  },"Saving report…");
}

/* =====================================================================
   CLINIC: doctor review, letter and release
   ===================================================================== */
// doctors who can review and release results (they all use the shared Manager login)
const REVIEW_DOCTORS=["Dr Omar Ali","Dr Zohaib Asghar"];
function doctorOptions(r){
  const docs=[...new Set([...REVIEW_DOCTORS,...staffList.filter(s=>s.role==="doctor").map(s=>s.full_name)])];
  if(me.role==="doctor"&&!docs.includes(me.name))docs.unshift(me.name);
  if(r.doctor&&!docs.includes(r.doctor))docs.unshift(r.doctor);
  const sel=ctx.draftDoctor??(r.doctor||(me.role==="doctor"?me.name:""));   // no default: the doctor who reviewed it must be picked
  return `<option value="" ${sel?"":"selected"}>Choose doctor…</option>`+docs.map(n=>`<option ${n===sel?"selected":""}>${esc(n)}</option>`).join("");
}
function cReview(V){
  const p=db.patients.find(x=>x.id===ctx.pid), r=p&&p.reports.find(x=>x.id===ctx.rid); if(!r) return go("clinic-home");
  const c=counts(r.markers), isRel=r.status==="released", L=r.letter?FILES[r.letter]:null;
  V.innerHTML=`<button class="back" onclick="go('clinic-home')">← Review queue</button>
  <div class="top"><div><h1>${esc(p.name)} · ${esc(r.title)} <button class="btn ghost small" style="vertical-align:middle;font-size:13px;padding:5px 12px" onclick="renameReportModal()">✎ Edit test name</button></h1><p class="sub">${p.no} · DOB ${p.dob} · Sample ${dt(r.date)} · Inuvi specimen ${esc(r.ref||"–")}</p></div>
   <div class="row">${r.labFile?`<button class="btn ghost" onclick="openViewer('${r.labFile}')">${ICON.doc} Lab PDF</button>`:""}${isRel?'<span class="chip green">Released to patient</span>':'<span class="chip amber">Awaiting doctor review</span>'}</div></div>
  ${p.alerts.length?`<div class="card" style="margin-bottom:18px;border-left:4px solid var(--red);padding:14px 20px"><b style="color:var(--red)">Staff alerts:</b> <b>${esc(p.alerts.map(a=>a.body).join(" · "))}</b> <span class="small muted">(the patient can't see these)</span></div>`:""}
  <div class="grid g3 stats-row" style="margin-bottom:18px">
   <div class="card stat green"><span class="k">In range</span><span class="v">${c.green}</span></div>
   <div class="card stat amber"><span class="k">Borderline</span><span class="v">${c.amber}</span></div>
   <div class="card stat red"><span class="k">Out of range</span><span class="v">${c.red}</span></div></div>
  <div class="card" style="margin-bottom:18px"><h3>Doctor's comments to the patient</h3>
   <div class="grid rv-grid" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr) 220px;gap:16px">
    <div><label>Doctor's letters / documents (Word or PDF)</label>
     ${(r.letters||[]).map(x=>{const F=FILES[x.file];return `<div class="letter-card" style="margin-top:0;margin-bottom:8px">${fileIcon(F.name)}<div style="min-width:0"><b style="word-break:break-all">${esc(F.name)}</b><div class="small muted">${sizeTxt(F.size)}</div></div>
       <div class="row" style="gap:6px"><button class="btn ghost" onclick="openViewer('${x.file}')">Preview</button><button class="btn ghost" style="color:var(--red)" onclick="removeLetter('${x.docId}')">Remove</button></div></div>`}).join("")}
     <div class="letter-drop" id="letterDrop"${(r.letters||[]).length?' style="padding:12px"':""}><p style="margin:0 0 8px;font-weight:600">${(r.letters||[]).length?"Add more files":"Drag letters or documents here"}</p>
       <label class="btn navy">Choose .docx or .pdf<input type="file" accept=".pdf,.docx" multiple hidden onchange="attachLetter([...this.files]);this.value=''"></label>
       <p class="small muted" style="margin:8px 0 0">You can add several. The patient opens them straight from their report.</p></div></div>
    <div><label>Short message (optional)</label>
     <textarea class="inp" id="docNote" rows="5" placeholder="e.g. Please read my letter for full details.">${esc(ctx.draft??r.note)}</textarea>
     <button class="btn ghost small" style="margin-top:8px" onclick="suggestNote()">Suggest a draft</button></div>
    <div><div class="field"><label>Reviewed by</label><select class="inp" id="docName" onchange="$('docOk').checked=false">${doctorOptions(r)}</select></div>
     <label class="small" style="display:flex;gap:9px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="docOk" style="width:20px;height:20px;flex:none;margin:0" ${ctx.draftOk?"checked":""}><span>This doctor has reviewed these results and agreed to their release</span></label></div></div>
   <div class="row rv-actions" style="margin-top:18px"><button class="btn ghost" onclick="go('patient',{pid:'${p.id}',navParent:'patients'})">View patient record</button>
    <button class="btn ghost" style="color:var(--red);border-color:#f3c9c6" onclick="deleteReport('${p.id}','${r.id}')">Delete report</button>
    <button class="btn ghost right" onclick="saveReview(false)">Save changes</button>
    <button class="btn" onclick="saveReview(true)">${isRel?'Update released report':'Approve &amp; release to patient'}</button></div></div>
  <div class="card"><h3>Results</h3><p class="small muted" style="margin-top:-8px">Edit any value or range if it was read incorrectly, then click Save changes.</p>${reviewTable(r.markers,"rev")}</div>`;
  wireLetterDrop();
}
function curReport(){const p=db.patients.find(x=>x.id===ctx.pid);return {p,r:p.reports.find(x=>x.id===ctx.rid)}}
function keepDraft(){const n=$("docNote"),d=$("docName"),k=$("docOk");if(n)ctx.draft=n.value;if(d)ctx.draftDoctor=d.value;if(k)ctx.draftOk=k.checked}
async function attachLetter(files){
  files=(Array.isArray(files)?files:[files]).filter(Boolean); if(!files.length)return;
  if(files.some(f=>fileKind(f.name)==="doc")) toast("Old .doc files can't be opened by patients. Save them as .docx (Word: File › Save As › Word Document) or PDF.");
  const ok=files.filter(f=>["pdf","docx"].includes(fileKind(f.name)));
  if(!ok.length){ if(!files.some(f=>fileKind(f.name)==="doc")) toast("Please choose Word (.docx) or PDF files."); return; }
  keepDraft(); const {p,r}=curReport();
  await guard(async()=>{
    let n=0; for(const f of ok){ n++; setBusyText(`Uploading ${n} of ${ok.length}…`);
      await uploadFile(p.id,r.id,f,null,"letter",r.id,true);
      audit("attached_letter",{patient_id:p.id,report_id:r.id,details:{name:f.name}}); }
    await reloadPatient(p.id); toast(ok.length>1?`${ok.length} files attached.`:"Letter attached."); render();
  },"Uploading…");
}
async function removeLetter(docId){keepDraft();const {p,r}=curReport();docId=docId||r.letterDocId;if(!docId)return;
  await guard(async()=>{await deleteDocument(docId);await reloadPatient(p.id);render()},"Removing…")}
function wireLetterDrop(){const d=$("letterDrop");if(!d)return;d.ondragover=e=>{e.preventDefault();d.classList.add("over")};d.ondragleave=()=>d.classList.remove("over");d.ondrop=e=>{e.preventDefault();d.classList.remove("over");attachLetter([...e.dataTransfer.files])}}
function suggestNote(){
  const {p,r}=curReport();
  const out=r.markers.filter(m=>statusOf(m).key==="red"), bord=r.markers.filter(m=>statusOf(m).key==="amber"), nr=r.markers.filter(m=>statusOf(m).notrep);
  let t=`Hello ${p.name.split(" ")[0]}, thank you for your blood test. `;
  if(!out.length&&!bord.length) t+="All of your results are within the normal range, which is reassuring. ";
  else{ if(out.length) t+=`These results are outside the normal range: ${out.map(m=>`${info(m).name} (${isText(m)&&!censored(m)?valTxt(m).toLowerCase():statusOf(m).label.toLowerCase()})`).join(", ")}. `;
    const bn=bord.filter(m=>!isText(m)), bt=bord.filter(m=>isText(m));
    if(bn.length) t+=`These are within range but close to the limit: ${bn.map(m=>info(m).name).join(", ")}. `;
    if(bt.length) t+=`These results need a closer look: ${bt.map(m=>`${info(m).name} (${valTxt(m).toLowerCase()})`).join(", ")}. `; }
  if(nr.length) t+=`The lab couldn't report ${nr.map(m=>m.name).join(", ")} on this sample. `;
  t+="[Add your advice and any next steps here.]";
  $("docNote").value=t; toast("Draft added. Please edit it before releasing.");
}
function renameReportModal(){keepDraft();const {r}=curReport();
  modal(`<h3>Edit test name</h3><p class="small muted">This is the name the patient sees for this report, e.g. "Advanced Health Check" or "Pregnancy Screen".</p>
   <div class="field"><label>Test / package name</label><input class="inp" id="rnTitle" maxlength="120" value="${esc(r.title||"")}"></div>
   <div class="row"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right" onclick="renameReport()">Save name</button></div>`);
  setTimeout(()=>{const i=$("rnTitle");if(i){i.focus();i.select()}},50)}
async function renameReport(){const {p,r}=curReport();const t=($("rnTitle").value||"").trim();
  if(!t) return toast("Please enter a name.");
  if(t===r.title) return closeModal();
  await guard(async()=>{must(await sb.from("reports").update({title:t}).eq("id",r.id),"Couldn't rename report");
    audit("renamed_report",{patient_id:p.id,report_id:r.id,details:{from:r.title,to:t}});
    closeModal(); await reloadPatient(p.id); toast("Test name updated."); render()},"Saving…")}
/* ---------- delete a whole patient record (staff) ---------- */
function deletePatientModal(pid){
  const p=db.patients.find(x=>x.id===pid); if(!p) return;
  const rel=p.reports.filter(r=>r.status==="released").length, nDocs=p.docs.length;
  modal(`<h3 style="color:var(--red)">Delete ${esc(p.name)}?</h3>
   <p>Are you sure you want to permanently delete this patient (<b>${esc(p.no)}</b>${p.dob&&p.dob!=="–"?`, born ${esc(p.dob)}`:""})?</p>
   <div style="background:var(--red-soft);border:1px solid #f3c9c6;border-radius:12px;padding:12px 14px;margin:10px 0">
     <p class="small" style="margin:0 0 6px"><b>This will also permanently delete:</b></p>
     <ul class="small" style="margin:0;padding-left:18px">
       <li>${p.reports.length} report${p.reports.length===1?"":"s"} and all their results${rel?` (${rel} already released to the patient)`:""}</li>
       <li>${nDocs} document${nDocs===1?"":"s"} – lab PDFs and doctor's letters</li>
       ${p.notes.length?`<li>${p.notes.length} clinical note${p.notes.length===1?"":"s"} and their edit history</li>`:""}
       ${p.history.length+p.consents.length+p.contacts.length+p.alerts.length?`<li>Medical history, consent, contact log, alerts and follow-ups</li>`:""}
       ${p.samples.length?`<li>${p.samples.length} sample tracking record${p.samples.length===1?"":"s"}</li>`:""}
       ${p.user_id?`<li>The patient will no longer see any results in their portal (their login stays, but will be empty)</li>`:""}
     </ul>
     <p class="small" style="margin:8px 0 0">Their online bookings are kept, but won't be linked to a patient record. <b>This can't be undone.</b></p>
   </div>
   ${rel||p.notes.length||p.history.length?`<p class="small" style="color:#a86a05;margin:0 0 10px">⚠️ This patient has ${rel?"released results":"clinical records"}. Clinical records normally need to be kept for 8 years – only delete if the record was made by mistake, is a duplicate, or you have another lawful reason.</p>`:""}
   <div class="field"><label>Type DELETE to confirm</label><input class="inp" id="delPatConfirm" autocomplete="off"></div>
   <div class="row"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right" style="background:var(--red)" onclick="deletePatient('${p.id}')">Delete patient permanently</button></div>`);
  setTimeout(()=>{const el=$("delPatConfirm");if(el)el.focus()},50);
}
async function deletePatient(pid){
  if($("delPatConfirm").value.trim().toUpperCase()!=="DELETE") return toast("Please type DELETE to confirm.");
  const p=db.patients.find(x=>x.id===pid); if(!p) return;
  await guard(async()=>{
    const docs=must(await sb.from("documents").select("storage_path").eq("patient_id",pid),"Deleting patient")||[];
    if(docs.length){const {error}=await sb.storage.from(BUCKET).remove(docs.map(d=>d.storage_path));if(error)throw new Error("Couldn't remove the patient's files: "+error.message)}
    must(await sb.from("patients").delete().eq("id",pid),"Deleting patient");   // reports, results and documents go with it
    audit("deleted_patient",{details:{patient_no:p.no,reports:p.reports.length,documents:docs.length,had_portal_login:!!p.user_id}});
    db.patients=db.patients.filter(x=>x.id!==pid); closeModal(); toast("Patient deleted."); go("patients");
  },"Deleting…");
}
async function deleteReport(pid,rid){
  const p=db.patients.find(x=>x.id===pid), r=p&&p.reports.find(x=>x.id===rid); if(!r) return;
  const rel=r.status==="released";
  if(!await confirmBox(`Delete "${r.title}" for ${p.name}${r.ref?" (specimen "+r.ref+")":""}? This removes its results, the lab PDF and any letters attached to it.${rel?" The patient will no longer see it.":""} This can't be undone.`)) return;
  await guard(async()=>{
    const docs=must(await sb.from("documents").select("id,storage_path").eq("report_id",rid),"Deleting report")||[];
    if(docs.length) await sb.storage.from(BUCKET).remove(docs.map(d=>d.storage_path));
    if(docs.length) must(await sb.from("documents").delete().eq("report_id",rid),"Deleting report");
    must(await sb.from("reports").delete().eq("id",rid),"Deleting report");
    const back=p.samples.filter(x=>x.reportId===rid).map(x=>x.id);   // its sample goes back to "Sent"
    if(back.length) sampleSync(await sb.from("lab_samples").update({status:"sent",report_id:null}).in("id",back));
    audit("deleted_report",{patient_id:pid,report_id:rid,details:{title:r.title,specimen:r.ref||null,was_released:rel}});
    await reloadPatient(pid); toast("Report deleted."); go("clinic-home");
  },"Deleting…");
}
async function saveReview(releaseIt){
  const {p,r}=curReport();
  const note=$("docNote").value.trim(), doctor=$("docName").value;
  if(releaseIt){
    if(!doctor) return toast("Please choose the doctor who reviewed these results.");
    if(!$("docOk").checked) return toast(`Please tick to confirm that ${doctor} has reviewed these results.`);
    if(!note&&!r.letter) return toast("Please attach a letter or write a short message first.");
    if(/\[Add your advice/.test(note)) return toast("Please replace the [Add your advice…] placeholder first.");
    if(!r.markers.length) return toast("This report has no results.");
  }
  await guard(async()=>{
    await saveResults(r.id,r.markers);
    const upd={note:note||null,doctor_name:doctor||null};
    if(releaseIt&&r.status!=="released"){upd.status="released";upd.released_at=new Date().toISOString();upd.released_by=(await sb.auth.getUser()).data.user.id}
    must(await sb.from("reports").update(upd).eq("id",r.id),"Couldn't save report");
    if(releaseIt) sampleSync(await sb.from("lab_samples").update({status:"reported"}).eq("report_id",r.id));
    audit(releaseIt?"released_report":"saved_review",{patient_id:p.id,report_id:r.id,details:{doctor:doctor||null,...(releaseIt?{review_confirmed:true}:{})}});
    delete ctx.draftOk; delete ctx.draft; delete ctx.draftDoctor; const fresh=await reloadPatient(p.id);
    if(releaseIt){
      modal(`<h3>Report released ✓</h3><p>${esc(p.name)} can now see this report${fresh.reports.find(x=>x.id===r.id)?.letters?.length?" and your letter"+(fresh.reports.find(x=>x.id===r.id).letters.length>1?"s":""):""} when they sign in to the portal.</p>
       ${p.email?`<p class="small">We're emailing <b>${esc(p.email)}</b> now to say their results are ready, with your letter attached${p.user_id?"":", plus a link to set up their portal login"}. Tomorrow they'll get a short email asking for a Google review (no more than once a year).</p>`:`<p class="small" style="color:#a86a05">There's no email address on ${esc(p.name)}'s record, so no results email was sent. Please let them know their results are ready.</p>`}
       <div class="row" style="flex-wrap:wrap"><button class="btn ghost" onclick="closeModal();go('clinic-home')">Back to queue</button><button class="btn ghost" onclick="taskModal('${p.id}','repeat')">Set repeat test</button><button class="btn right" onclick="closeModal();go('patient',{pid:'${p.id}',navParent:'patients'})">Open patient record</button></div>`);
    } else {toast("Changes saved.");render()}
  },releaseIt?"Releasing…":"Saving…");
}
/* =====================================================================
   CLINIC: staff alerts, e.g. "Difficult to bleed" (staff only – patients can't load them)
   Also shown on the Bookings manager. The database writes the audit entry itself.
   ===================================================================== */
const QUICK_ALERTS=["Difficult to bleed","Use a butterfly needle","Needle phobia","Has fainted during a blood test","Takes a blood thinner","Latex allergy","Lie down for blood test","Avoid left arm","Avoid right arm"];
function alertLine(p){return p.alerts.length?`<div class="small" style="color:var(--red);font-weight:700;overflow-wrap:anywhere">${esc(p.alerts.map(a=>a.body).join(" · "))}</div>`:""}
function alertsCard(p){
  return `<div class="card" id="alertsCard" style="margin-bottom:18px;${p.alerts.length?"border-left:4px solid var(--red)":""}"><div class="row" style="flex-wrap:wrap"><div><h3 style="margin:0">Staff alerts</h3><span class="small muted">Staff only. The patient can't see these in the portal.</span></div><button class="btn ghost right" onclick="alertModal('${p.id}')">+ Add alert</button></div>
   ${p.alerts.map(a=>`<div class="row" style="border-top:1px solid var(--line);padding:12px 0 0;margin-top:12px"><div style="min-width:0;overflow-wrap:anywhere"><b style="color:var(--red)">${esc(a.body)}</b><div class="small muted">Added ${dt(a.at)}</div></div><button class="btn ghost right" style="padding:8px 14px" onclick="removeAlert('${p.id}','${a.id}')">Remove</button></div>`).join("")}</div>`;
}
function alertModal(pid){
  const p=db.patients.find(x=>x.id===pid), has=p.alerts.map(a=>a.body.toLowerCase());
  modal(`<h3>Add staff alert</h3><p class="small muted">${esc(p.name)} · ${p.no} · DOB ${p.dob}</p>
   <div class="row" style="flex-wrap:wrap;margin-bottom:16px">${QUICK_ALERTS.filter(q=>!has.includes(q.toLowerCase())).map(q=>`<button type="button" class="btn ghost" style="padding:8px 14px" onclick="$('alBody').value='${q}'">${q}</button>`).join("")}</div>
   <form onsubmit="event.preventDefault();saveAlert('${pid}')"><div class="field"><label for="alBody">Alert</label><input class="inp" id="alBody" required maxlength="160" placeholder="Choose one above or write your own" autocomplete="off"></div>
   <p class="small muted">Only staff see this. Keep it factual, because patients can legally ask for a copy of their record.</p>
   <div class="row"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right">Add alert</button></div></form>`);
}
async function saveAlert(pid){
  const body=$("alBody").value.trim(); if(!body) return toast("Please choose or write an alert.");
  await guard(async()=>{const {error}=await sb.from("patient_alerts").insert({patient_id:pid,body});
    if(error) throw new Error(error.code==="23505"?"That alert is already on this record.":"Couldn't save the alert: "+error.message);
    await reloadPatient(pid);closeModal();toast("Alert added. Only staff can see it.");render()});
}
async function removeAlert(pid,aid){
  const a=db.patients.find(x=>x.id===pid).alerts.find(x=>x.id===aid);
  if(!await confirmBox(`Remove the alert "${a.body}"? Staff will no longer see it.`)) return;
  await guard(async()=>{must(await sb.from("patient_alerts").update({removed_at:new Date().toISOString()}).eq("id",aid),"Couldn't remove the alert");await reloadPatient(pid);toast("Alert removed.");render()});
}

/* =====================================================================
   CLINIC: clinical notes (staff only – patients can't load them)
   The database keeps every earlier version and writes the audit entry itself.
   ===================================================================== */
const NOTE_AUTHORS=[...REVIEW_DOCTORS,"Ahmad Salha (Physician Associate)"];   // can write notes; only REVIEW_DOCTORS appear on released results
function stampTxt(d){return new Date(d).toLocaleString("en-GB",{day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"})}
const authorTxt=a=>String(a||"").replace("(physician associate)","(Physician Associate)");   // notes saved before the title was capitalised
function toNote(n){return {id:n.id,body:n.body,author:authorTxt(n.author),on:n.noted_on,time:(n.noted_time||"").slice(0,5),setting:n.setting||"",source:n.source,key:n.source_key,version:n.version,reason:n.edit_reason||"",created:n.created_at,updated:n.updated_at,
  old:(n.clinical_note_versions||[]).slice().sort((a,b)=>a.version-b.version).map(v=>({version:v.version,body:v.body,author:authorTxt(v.author),on:v.noted_on,time:(v.noted_time||"").slice(0,5),setting:v.setting||"",reason:v.edit_reason||"",at:v.saved_at}))}}
const NOTE_SETTINGS=["At the clinic","Home visit","Telephone consultation","Video consultation","Email or message","Administrative note"];   // plus "Other", typed in
function noteWhen(n){return (n.on?dt(n.on):"Date not stated")+(n.time?`, ${n.time}`:"")}
function byNoteDate(a,b){return (b.on||"").localeCompare(a.on||"")||(b.time||"").localeCompare(a.time||"")||b.created.localeCompare(a.created)}
const notesSeen=new Set();
function noteHtml(p,n){
  const long=n.body.length>900, first=n.old[0]||{author:n.author,at:n.updated};
  return `<div style="padding:16px 0;border-top:1px solid var(--line)">
    <div class="row" style="align-items:flex-start;flex-wrap:wrap"><div style="min-width:0;flex:1 1 240px"><b>${noteWhen(n)}</b> · ${esc(first.author)}${n.setting?` <span class="chip teal">${esc(n.setting)}</span>`:""}
      ${n.source==="halaxy"?' <span class="chip teal">Imported from Halaxy</span>':""}${n.old.length?' <span class="chip amber">Edited</span>':""}
      <div class="small muted">${n.source==="halaxy"?"Imported":"Added"} ${stampTxt(n.created)}${n.old.length?` · Last edited by ${esc(n.author)}, ${stampTxt(n.updated)}`:""}</div></div>
     <button class="btn ghost" style="padding:8px 14px" onclick="noteModal('${p.id}','${n.id}')">Edit</button></div>
    ${long?`<details style="margin-top:10px"><summary style="cursor:pointer;font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere">${esc(n.body.slice(0,260))}…<br><span class="small" style="color:var(--sky)">Show the full note</span></summary><div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:10px">${esc(n.body)}</div></details>`:`<div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:10px">${esc(n.body)}</div>`}
    ${n.old.length?`<details style="margin-top:10px"><summary class="small" style="cursor:pointer;font-weight:600">Edit history (${n.old.length})</summary>${[...n.old,{version:n.version,body:n.body,author:n.author,on:n.on,time:n.time,setting:n.setting,reason:n.reason,at:n.updated}].map((v,i)=>`<div style="background:#f6f9fb;border-radius:12px;padding:12px 14px;margin-top:8px"><b>${i?"Edit "+i:"Original"}${v.version===n.version?" (current)":""}</b> <span class="small muted">${esc(v.author)}, ${stampTxt(v.at)}</span><div class="small muted">Note dated: ${noteWhen(v)}${v.setting?` · ${esc(v.setting)}`:""}</div>${v.reason?`<div class="small muted">Reason: ${esc(v.reason)}</div>`:""}<div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:6px">${esc(v.body)}</div></div>`).join("")}</details>`:""}</div>`;
}
function notesCard(p){
  if(p.notes.length&&!notesSeen.has(p.id)){notesSeen.add(p.id);audit("viewed_clinical_notes",{patient_id:p.id})}
  return `<div class="card" style="margin-top:18px" id="notesCard"><div class="row" style="margin-bottom:10px;flex-wrap:wrap"><div><h3 style="margin:0">Clinical notes</h3><span class="small muted">Staff only. The patient can't see these in the portal.</span></div>
    <button class="btn ghost right" onclick="startHalaxy('${p.id}')">Import from Halaxy</button><button class="btn" onclick="noteModal('${p.id}')">+ Add note</button></div>
    ${p.notes.length?p.notes.map(n=>noteHtml(p,n)).join(""):'<p class="muted" style="margin:0">No clinical notes yet.</p>'}</div>`;
}
function authorOptions(cur){const l=[...NOTE_AUTHORS];if(cur&&!l.includes(cur))l.push(cur);return `<option value="">Choose name…</option>`+l.map(n=>`<option>${esc(n)}</option>`).join("")}
function noteModal(pid,nid){
  const p=db.patients.find(x=>x.id===pid), n=nid?p.notes.find(x=>x.id===nid):null, set=n?n.setting:"", other=!!set&&!NOTE_SETTINGS.includes(set);
  modal(`<h3>${n?"Edit clinical note":"New clinical note"}</h3><p class="small muted">${esc(p.name)} · ${p.no} · DOB ${p.dob}</p><form onsubmit="event.preventDefault();saveNote('${pid}','${nid||""}')">
   <div class="field"><label for="cnBody">Note</label><textarea class="inp" id="cnBody" rows="10" maxlength="200000" required>${esc(n?n.body:"")}</textarea></div>
   <div class="field"><label for="cnOn">Date of the note</label><input class="inp" id="cnOn" type="date" max="${today()}" value="${n?n.on||"":today()}" ${n?"":"required"} onchange="noteDateChanged()"></div>
   <div class="field"><label for="cnTime">Time (optional)</label><input class="inp" id="cnTime" type="time" value="${n?n.time:ukTimeNow()}" ${n?"":'data-auto="1"'} oninput="delete this.dataset.auto"></div>
   <div class="field"><label for="cnSet">Location or type (optional)</label><select class="inp" id="cnSet" onchange="noteSettingChanged()"><option value="">Not stated</option>${NOTE_SETTINGS.map(x=>`<option${x===set?" selected":""}>${x}</option>`).join("")}<option value="other"${other?" selected":""}>Other…</option></select>
     <input class="inp" id="cnSetOther" maxlength="80" aria-label="Other location or type" placeholder="Type the location or type" style="margin-top:8px;${other?"":"display:none"}" value="${other?esc(set):""}"></div>
   <div class="field"><label for="cnBy">${n?"Edited by":"Written by"}</label><select class="inp" id="cnBy" required>${authorOptions()}</select></div>
   ${n?`<div class="field"><label for="cnWhy">Reason for the edit</label><input class="inp" id="cnWhy" required maxlength="300"></div>`:""}
   <p class="small muted">${n?"The current version is kept in the edit history.":"You can edit this later. Every version is kept."}</p>
   <div class="row"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right">${n?"Save edit":"Save note"}</button></div></form>`);
}
function ukTimeNow(){return new Date().toLocaleTimeString("en-GB",{timeZone:"Europe/London",hour:"2-digit",minute:"2-digit"})}
// the time starts as "now"; if the note is dated another day, clear it unless staff typed it themselves
function noteDateChanged(){const t=$("cnTime"); if(t.dataset.auto) t.value=$("cnOn").value===today()?ukTimeNow():""}
function noteSettingChanged(){const o=$("cnSet").value==="other"; $("cnSetOther").style.display=o?"":"none"; if(o) $("cnSetOther").focus()}
async function saveNote(pid,nid){
  const body=$("cnBody").value.trim(), author=$("cnBy").value, on=$("cnOn").value||null, time=$("cnTime").value||null, other=$("cnSet").value==="other", setting=(other?$("cnSetOther").value.trim():$("cnSet").value)||null;
  if(other&&!setting) return toast("Please type the location or type.");
  if(time&&!on) return toast("Please add the date as well as the time.");
  if(time&&on===today()&&time>ukTimeNow()) return toast("The time of the note can't be in the future.");
  if(!body) return toast("Please write the note."); if(!author) return toast("Please choose a name.");
  await guard(async()=>{
    if(nid){const reason=$("cnWhy").value.trim(); if(!reason) throw new Error("Please give a reason for the edit.");
      const n=db.patients.find(x=>x.id===pid).notes.find(x=>x.id===nid); if(body===n.body.trim()&&on===(n.on||null)&&(time||"")===n.time&&(setting||"")===n.setting) throw new Error("Nothing has changed in the note.");
      const res=must(await sb.from("clinical_notes").update({body,author,noted_on:on,noted_time:time,setting,edit_reason:reason}).eq("id",nid).eq("version",n.version).select("id"),"Couldn't save note");
      if(!res.length){await reloadPatient(pid);throw new Error("Someone else has just edited this note. Close this, check their version, then try again.")}
    } else must(await sb.from("clinical_notes").insert({patient_id:pid,body,author,noted_on:on,noted_time:time,setting}),"Couldn't save note");
    await reloadPatient(pid); closeModal(); toast(nid?"Edit saved. The earlier version is kept.":"Note saved."); render();
  });
}

/* =====================================================================
   CLINIC: import clinical notes from a Halaxy download (zip or single files)
   Files are read in this browser and saved straight to the patient's record.
   ===================================================================== */
let hx={pid:null,fixed:false,files:[],zip:"",done:null};
const HX_MAX=20*1024*1024;
function startHalaxy(pid){hx={pid:pid||null,fixed:!!pid,files:[],zip:"",done:null};go("halaxy",{navParent:"patients"})}
const HX_MON={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
function hxDates(t){   // every date in the text as yyyy-mm-dd, UK order
  const out=[], add=(y,m,d)=>{y=+y;m=+m;d=+d;const x=new Date(Date.UTC(y,m-1,d));if(y>1900&&x.getUTCMonth()===m-1&&x.getUTCDate()===d)out.push(x.toISOString().slice(0,10))};
  const re=/\b(\d{4})-(\d{2})-(\d{2})\b|\b(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})\b|\b(\d{1,2})(?:st|nd|rd|th)?[ \-_]([A-Za-z]{3,9})[ \-_,]+(\d{4})\b/g; let m;
  while((m=re.exec(t))){ if(m[1])add(m[1],m[2],m[3]); else if(m[4])add(m[6],m[5],m[4]); else{const mo=HX_MON[m[8].slice(0,3).toLowerCase()]; if(mo)add(m[9],mo,m[7])} }
  return out;
}
function hxMatch(text){   // patients whose name AND date of birth are both in the text
  const low=" "+text.toLowerCase().replace(/[^a-z]+/g," ")+" ", dates=new Set(hxDates(text));
  return db.patients.filter(p=>{const w=p.name.toLowerCase().replace(/[^a-z ]+/g," ").split(/\s+/).filter(Boolean);
    return w.length>1&&p.dobIso&&dates.has(p.dobIso)&&low.includes(" "+w[0]+" ")&&low.includes(" "+w[w.length-1]+" ")});
}
async function hxHash(buf){return [...new Uint8Array(await crypto.subtle.digest("SHA-256",buf))].map(b=>b.toString(16).padStart(2,"0")).join("")}
function hxType(n){return /\.pdf$/i.test(n)?"application/pdf":/\.docx$/i.test(n)?"application/vnd.openxmlformats-officedocument.wordprocessingml.document":/\.jpe?g$/i.test(n)?"image/jpeg":/\.png$/i.test(n)?"image/png":/\.(txt|csv|rtf)$/i.test(n)?"text/plain":"application/octet-stream"}   // web pages are stored as plain downloads, never as html
async function hxText(name,buf){
  if(/\.pdf$/i.test(name)){
    if(!window.pdfjsLib) throw new Error("the PDF reader didn't load");
    pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
    const pdf=await pdfjsLib.getDocument({data:buf.slice(0),isEvalSupported:false}).promise, out=[];
    for(let i=1;i<=pdf.numPages;i++){const tc=await (await pdf.getPage(i)).getTextContent();let line="",y=null;
      for(const it of tc.items){const ny=Math.round(it.transform[5]);if(y!==null&&Math.abs(ny-y)>3){out.push(line.trim());line=""}line+=it.str+(it.hasEOL?"":" ");y=ny}
      out.push(line.trim(),"")}
    return out.join("\n");
  }
  if(/\.docx$/i.test(name)) return (await mammoth.extractRawText({arrayBuffer:buf.slice(0)})).value;
  const raw=()=>new TextDecoder("utf-8").decode(buf);
  if(/\.html?$/i.test(name)){const d=new DOMParser().parseFromString(raw(),"text/html");d.querySelectorAll("script,style,head").forEach(x=>x.remove());d.querySelectorAll("br").forEach(x=>x.replaceWith("\n"));d.querySelectorAll("p,div,tr,li,h1,h2,h3,h4,h5").forEach(x=>x.append("\n"));return d.body.textContent}
  if(/\.(txt|csv)$/i.test(name)) return raw();
  return "";
}
async function hxAdd(name,buf){
  const f={name:name.split("/").pop(),size:buf.byteLength,buf,text:"",key:await hxHash(buf),mode:"doc",err:""};
  if(f.size>HX_MAX){f.mode="skip";f.err="Too large (over 20 MB)"}
  else try{f.text=(await hxText(name,buf)).replace(/\u0000/g,"").replace(/[ \t]+/g," ").replace(/ ?\n ?/g,"\n").replace(/\n{3,}/g,"\n\n").trim()}catch(e){f.err="The text couldn't be read, so only the file itself can be kept"}
  if(f.text.length>200000){f.text="";f.err="Too much text for one note, so only the file itself can be kept"}
  if(f.text.length>=15&&!f.err) f.mode="note";
  const am=f.text.match(/(?:[Pp]ractitioner|[Cc]linician|[Aa]uthor|[Ww]ritten by|[Cc]reated by|[Ss]igned by)\s*:?\s*((?:Mr|Mrs|Ms|Miss|Dr)\.? ?[A-Z][A-Za-z'’\-]+(?: [A-Z][A-Za-z'’\-]+){0,2}|[A-Z][A-Za-z'’\-]+ [A-Z][A-Za-z'’\-]+)/);
  f.author=am?am[1].trim():"";
  f.m=hxMatch(f.name+"\n"+f.text).map(p=>p.id); f.dates=hxDates(f.name.replace(/_/g," ")+"\n"+f.text);
  hx.files.push(f);
}
async function hxPick(list){
  list=[...(list||[])]; if(!list.length) return;
  hx.files=[];hx.done=null;hx.tally=null;hx.zip=list.map(f=>f.name).join(", ");if(!hx.fixed)hx.pid=null;
  await guard(async()=>{
    for(const file of list){
      if(/\.zip$/i.test(file.name)){
        if(!window.JSZip) throw new Error("The zip reader didn't load. Check your internet connection and refresh.");
        let zip; try{zip=await JSZip.loadAsync(await file.arrayBuffer())}catch(e){throw new Error("This zip file couldn't be opened. Try downloading it from Halaxy again.")}
        const es=Object.values(zip.files).filter(z=>!z.dir&&!/(^|\/)(__MACOSX|\.)/.test(z.name));
        if(es.length>300) throw new Error("This zip has more than 300 files. Please import it in smaller parts.");
        let tot=0,i=0; for(const z of es){setBusyText(`Reading ${++i} of ${es.length}…`);tot+=z._data?.uncompressedSize||0;if(tot>250*1024*1024) throw new Error("This zip is too large to read in one go.");await hxAdd(z.name,await z.async("arraybuffer"))}
      } else await hxAdd(file.name,await file.arrayBuffer());
    }
    if(!hx.files.length) throw new Error("There were no files inside.");
    const ids=[...new Set(hx.files.flatMap(f=>f.m))]; if(!hx.fixed&&ids.length===1) hx.pid=ids[0];
    hxDefaults();
  },"Reading files…");
  render();
}
function hxDefaults(){const p=db.patients.find(x=>x.id===hx.pid);
  hx.files.forEach(f=>{const d=f.dates.filter(x=>x!==p?.dobIso&&x<=today());if(!f.touched)f.on=d[0]||"";f.dup=!!p&&(f.noteDone?false:p.notes.some(n=>n.key===f.key)||(!f.text&&p.docs.some(d=>d.staffOnly&&d.name===f.name&&d.size===sizeTxt(f.size))));if(f.dup)f.mode="skip"})}
function hxSetPid(v){hx.pid=v||null;hx.files.forEach(f=>{if(f.dup){f.dup=false;f.mode=f.text?"note":"doc"}});hxDefaults();render()}
function cHalaxy(V){
  const p=db.patients.find(x=>x.id===hx.pid), ids=[...new Set(hx.files.flatMap(f=>f.m))], other=ids.filter(i=>i!==hx.pid), save=hx.files.filter(f=>f.mode!=="skip").length;
  V.innerHTML=`<button class="back" onclick="${hx.fixed&&hx.pid?`go('patient',{pid:'${hx.pid}',navParent:'patients'})`:"go('patients')"}">← Back</button>
  <div class="top"><div><h1>Import Halaxy notes</h1><p class="sub">${hx.fixed&&p?`For ${esc(p.name)} · ${p.no} · DOB ${p.dob}`:"One patient at a time."}</p></div></div>
  ${hx.done?`<div class="card" style="margin-bottom:18px;border-left:4px solid var(--green)"><b>${esc(hx.done.text)}</b><div class="row" style="margin-top:12px;flex-wrap:wrap"><button class="btn ghost" onclick="go('patient',{pid:'${hx.done.pid}',navParent:'patients',tab:'clinical'})">Check the patient's record</button><button class="btn" onclick="startHalaxy()">Import another patient</button></div></div>`:""}
  ${!hx.files.length?`<div class="card"><div class="drop" id="hxDrop"><p style="margin:6px 0 4px;font-weight:700">Drag the patient's Halaxy download here</p><p class="small muted" style="margin:0 0 14px">or</p>
     <label class="btn navy">Choose file<input type="file" accept=".zip,.pdf,.docx,.html,.htm,.txt" multiple hidden onchange="hxPick(this.files)"></label>
     <p class="small muted" style="margin:16px auto 0;max-width:480px">Choose the zip exactly as Halaxy gave it to you. Nothing is saved until you check it.</p></div></div>
   <div class="card" style="margin-top:18px"><h3>How to get the file from Halaxy</h3><ol style="margin:0;padding-left:20px;line-height:1.8"><li>Open the patient, go to <b>Clinical Notes</b> and open any note.</li><li>Choose <b>Actions</b>, then <b>Print clinical note</b>.</li><li>For Content, choose <b>All patient notes/files</b>, leave the dates empty, then <b>Export</b>.</li><li>When it's ready, choose <b>Actions</b>, then <b>Download clinical notes</b>.</li></ol><p class="small muted" style="margin:12px 0 0">Delete the downloaded file from your computer, and empty the recycle bin, once you've checked the import.</p></div>`
  :`<div class="card"><h3>1. Check the patient</h3><p class="small muted" style="margin-top:-6px">${esc(hx.zip)}</p>
     ${hx.fixed?`<p><b>${esc(p.name)}</b> · ${p.no} · DOB ${p.dob}</p>`:`<div class="field"><label for="hxPid">Patient record</label><select class="inp" id="hxPid" onchange="hxSetPid(this.value)"><option value="">Choose patient…</option>${db.patients.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(x=>`<option value="${x.id}" ${x.id===hx.pid?"selected":""}>${esc(x.name)} · ${x.dob}</option>`).join("")}</select></div>`}
     ${p&&ids.includes(hx.pid)&&!other.length?`<p style="color:var(--green);font-weight:600;margin:0">✓ This patient's name and date of birth are in the files.</p>`:""}
     ${p&&!ids.includes(hx.pid)?`<p style="color:#a86a05;font-weight:600;margin:0">The files don't show this patient's name and date of birth together. Check carefully that they belong to ${esc(p.name)}.</p>`:""}
     ${p&&other.length?`<p style="color:var(--red);font-weight:600;margin:0">Stop and check: ${other.map(i=>esc(db.patients.find(x=>x.id===i).name)).join(", ")} also appear${other.length===1?"s":""} in these files.</p>`:""}
     ${!p?`<p style="color:#a86a05;font-weight:600;margin:0">Choose who these notes belong to.</p>`:""}</div>
   <div class="card" style="margin-top:18px"><h3>2. Check what will be saved</h3><p class="small muted" style="margin-top:-6px">Everything is saved as staff only. The original file is kept with each note.</p>
     ${hx.files.map((f,i)=>`<div style="padding:16px 0;border-top:1px solid var(--line)"><div class="row" style="flex-wrap:wrap;align-items:flex-start"><div style="min-width:0;flex:1 1 240px;overflow-wrap:anywhere"><b>${esc(f.name)}</b><div class="small muted">${sizeTxt(f.size)}${f.err?" · "+esc(f.err):""}${f.dup?" · Already imported for this patient":""}</div></div>
       <select class="inp" style="width:auto" aria-label="What to do with ${esc(f.name)}" onchange="hx.files[${i}].mode=this.value;render()" ${f.dup||f.size>HX_MAX?"disabled":""}>${f.text?`<option value="note" ${f.mode==="note"?"selected":""}>Save as clinical note</option>`:""}<option value="doc" ${f.mode==="doc"?"selected":""}>Keep the file only</option><option value="skip" ${f.mode==="skip"?"selected":""}>Don't import</option></select></div>
       ${f.mode==="note"?`<div class="row" style="margin-top:12px;flex-wrap:wrap;align-items:flex-end"><div style="flex:1 1 160px"><label class="small" for="hxOn${i}">Date of the note</label><input class="inp" type="date" id="hxOn${i}" max="${today()}" value="${f.on||""}" onchange="hx.files[${i}].on=this.value;hx.files[${i}].touched=1"></div><div style="flex:2 1 220px"><label class="small" for="hxBy${i}">Original author</label><input class="inp" id="hxBy${i}" maxlength="150" value="${esc(f.author)}" placeholder="Not stated in Halaxy file" onchange="hx.files[${i}].author=this.value"></div></div>
       <details style="margin-top:10px"><summary class="small" style="cursor:pointer;font-weight:600">Read the text that will be saved</summary><div style="white-space:pre-wrap;overflow-wrap:anywhere;background:#f6f9fb;border-radius:12px;padding:12px 14px;margin-top:8px;max-height:360px;overflow:auto">${esc(f.text)}</div></details>`:""}</div>`).join("")}</div>
   <div class="card" style="margin-top:18px"><h3>3. Save</h3><label style="display:flex;gap:10px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="hxOk" style="width:20px;height:20px;flex:none;margin:2px 0 0"><span>I've checked these ${save} file${save===1?"":"s"} belong to ${p?`<b>${esc(p.name)}</b>, born ${p.dob}`:"the chosen patient"}</span></label>
     <div class="row" style="margin-top:16px;flex-wrap:wrap"><button class="btn ghost" onclick="startHalaxy(${hx.fixed?`'${hx.pid}'`:""})">Start again</button><button class="btn right" onclick="saveHalaxy()" ${p&&save?"":"disabled"}>Import to ${p?esc(p.name)+"'s":"patient's"} record</button></div></div>`}`;
  const d=$("hxDrop"); if(d){d.ondragover=e=>{e.preventDefault();d.classList.add("over")};d.ondragleave=()=>d.classList.remove("over");d.ondrop=e=>{e.preventDefault();d.classList.remove("over");hxPick(e.dataTransfer.files)}}
}
async function saveHalaxy(){
  const pid=hx.pid, p=db.patients.find(x=>x.id===pid); if(!p) return toast("Choose the patient first.");
  if(!$("hxOk").checked) return toast("Please tick to confirm these belong to "+p.name+".");
  const t=hx.tally||(hx.tally={notes:0,docs:0,dup:0}), fail=[], todo=hx.files.filter(f=>f.mode!=="skip");
  await guard(async()=>{
    let i=0; for(const f of todo){ setBusyText(`Saving ${++i} of ${todo.length}…`);
      try{
        if(f.mode==="note"&&!f.noteDone){
          const {error}=await sb.from("clinical_notes").insert({patient_id:pid,body:f.text,author:(f.author||"").trim()||"Not stated in Halaxy file",noted_on:f.on||null,source:"halaxy",source_key:f.key});
          if(error&&error.code==="23505"){t.dup++;f.mode="skip";f.dup=true;continue} if(error) throw new Error(error.message);
          f.noteDone=true; t.notes++; }
        if(!f.docDone){await uploadFile(pid,"halaxy",{name:f.name,size:f.size,type:hxType(f.name)},f.buf,"other",null,false); f.docDone=true; if(f.mode==="doc") t.docs++;
          audit("imported_halaxy_file",{patient_id:pid,details:{name:f.name}});}
        f.mode="skip"; f.saved=true;
      }catch(e){console.error(e);fail.push(f)}
    }
    await reloadPatient(pid);
  },"Saving…");
  if(fail.length){hx.files=fail;render();return toast(`${fail.length} file${fail.length>1?"s":""} didn't save. They're still listed here, so you can try again.`)}
  hx={pid:null,fixed:false,files:[],zip:"",done:{pid,text:`${t.notes} note${t.notes===1?"":"s"}${t.docs?` and ${t.docs} other file${t.docs===1?"":"s"}`:""} imported for ${p.name}.${t.dup?` ${t.dup} already there, so skipped.`:""}`}};
  render(); window.scrollTo(0,0);
}
/* =====================================================================
   CLINIC: rest of the patient record (staff only). Contact log, medical history and
   consent can only be added to: the newest entry is current, older ones are the history.
   ===================================================================== */
const PTABS=[["overview","Overview"],["results","Results"],["clinical","Clinical"],["docs","Documents"],["contact","Contact log"]];
const HEARD=["Google search","Instagram or Facebook","Friend or family","Gym or business","Pharmacy","GP or clinician","ChatGPT or other AI","Been before","Other"];
const HOW=["Phone call","Email","Text or WhatsApp","In person"];
function newest(a,b){return b.created_at.localeCompare(a.created_at)}
function kv(rows){return `<div style="display:grid;grid-template-columns:minmax(110px,auto) minmax(0,1fr);gap:8px 18px">${rows.map(([k,v])=>`<span class="muted">${k}</span><span style="overflow-wrap:anywhere;white-space:pre-wrap">${v}</span>`).join("")}</div>`}
function cardHead(t,btn,sub){return `<div class="row" style="margin-bottom:14px;flex-wrap:wrap"><div><h3 style="margin:0">${t}</h3>${sub?`<span class="small muted">${sub}</span>`:""}</div>${btn||""}</div>`}
function overviewCards(p){
  const h=p.history[0],c=p.consents[0],t=db.tasks.filter(x=>x.patient_id===p.id&&x.status==="open"),aw=p.reports.filter(r=>r.status!=="released").length;
  return `<div class="grid g2"><div class="card">${cardHead("Contact and preferences",`<button class="btn ghost right" onclick="editPatientModal('${p.id}')">Edit</button>`)}${kv([["Emergency contact",p.emName||p.emPhone?esc([p.emName,p.emPhone].filter(Boolean).join(", ")):"Not added"],["Heard about us",esc(p.heard||"Not recorded")],["Reminder emails",p.noReminders?"Doesn't want them":"Yes"],["Repeat test invites",p.okRepeat?"Agreed":"Not agreed"],["Offers and news",p.okOffers?"Agreed":"Not agreed"]])}</div>
   <div class="card">${cardHead("At a glance",`<button class="btn ghost right" onclick="recordCopy('${p.id}')">Copy of record</button>`)}${kv([["Results",p.reports.length?`${p.reports.length-aw} released${aw?`, <b>${aw} waiting for review</b>`:""}`:"None yet"],["Medical history",h?"Recorded "+dt(h.created_at):"Not recorded"],["Allergies",h?esc(h.allergies):"Not recorded"],["Consent",c?"Recorded "+dt(c.created_at):"Not recorded"],["Last contact",p.contacts[0]?`${esc(p.contacts[0].how)}, ${dt(p.contacts[0].created_at)}`:"None logged"]])}</div></div>
   <div class="card" style="margin-top:18px">${cardHead("Follow-ups",`<button class="btn ghost right" onclick="taskModal('${p.id}','repeat')">Set repeat test</button><button class="btn ghost" onclick="taskModal('${p.id}')">+ Add task</button>`)}${t.map(taskRow).join("")||'<p class="muted" style="margin:0">Nothing to follow up.</p>'}</div>`;
}
/* ---------- results over time ---------- */
function trendCard(p){
  const by=new Map(); p.reports.slice().sort((a,b)=>a.date.localeCompare(b.date)).forEach(r=>{const seen=new Set();r.markers.forEach(m=>{if(typeof m.value!=="number"||!m.name)return;const k=m.name.trim().toLowerCase()+"|"+(m.unit||"");if(seen.has(k))return;seen.add(k);if(!by.has(k))by.set(k,[]);by.get(k).push({d:r.date,m})})});
  const l=[...by.values()].filter(v=>v.length>1); if(!l.length) return "";
  const col={green:"#1f9d61",amber:"#c98209",red:"#d64545"}, one=v=>{const L=v[v.length-1].m,vs=v.map(x=>x.m.value),lo=L.min,hi=L.max,all=[...vs,...[lo,hi].filter(x=>x!=null)],mn=Math.min(...all),mx=Math.max(...all),pad=(mx-mn)*.18||Math.abs(mx)*.1||1;
    const y=q=>102-(q-mn+pad)/(mx-mn+2*pad)*76, w=Math.max(300,v.length*78), X=i=>40+i*((w-80)/(v.length-1)), top=hi!=null?y(hi):10, bot=lo!=null?y(lo):106;
    return `<figure style="margin:0;min-width:0"><figcaption><b>${esc(L.name)}</b> <span class="small muted">${esc(L.unit||"")}${lo!=null||hi!=null?`, range ${esc(rangeText(L))}`:""}</span></figcaption><div style="overflow-x:auto"><svg viewBox="0 0 ${w} 130" style="width:100%;min-width:${v.length>4?w:0}px;max-width:${Math.max(420,w)}px;display:block;margin-top:6px" role="img" aria-label="${esc(L.name)}: ${v.map(x=>dt(x.d)+" "+x.m.value).join(", ")}">${lo!=null||hi!=null?`<rect x="0" width="${w}" y="${top}" height="${Math.max(0,bot-top)}" fill="#e2f4ea"/>`:""}<polyline points="${v.map((x,i)=>X(i)+","+y(x.m.value)).join(" ")}" fill="none" stroke="#2f3660" stroke-width="2"/>${v.map((x,i)=>`<circle cx="${X(i)}" cy="${y(x.m.value)}" r="5" fill="${col[statusOf(x.m).key]||"#7a8096"}"/><text x="${X(i)}" y="${y(x.m.value)-10}" text-anchor="middle" font-size="13.5" font-weight="700" fill="#1e2440">${x.m.value}</text><text x="${X(i)}" y="125" text-anchor="middle" font-size="12" fill="#6b7187">${new Date(x.d).toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"2-digit"})}</text>`).join("")}</svg></div></figure>`};
  const grid=a=>`<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,270px),1fr));gap:22px">${a.map(one).join("")}</div>`;
  return `<div class="card" style="margin-top:18px"><h3 style="margin-bottom:4px">Results over time</h3><p class="small muted" style="margin:0 0 16px">Staff only. Tests this patient has had more than once. The green band is the lab's range on the latest report.</p>${grid(l.slice(0,9))}${l.length>9?`<details style="margin-top:18px"><summary style="cursor:pointer;font-weight:600">Show ${l.length-9} more</summary><div style="margin-top:14px">${grid(l.slice(9))}</div></details>`:""}</div>`;
}
/* ---------- medical history + consent ---------- */
function oldList(l,f,word){return l.length>1?`<details style="margin-top:14px"><summary class="small" style="cursor:pointer;font-weight:600">Earlier ${word} (${l.length-1})</summary>${l.slice(1).map(x=>`<div style="background:#f6f9fb;border-radius:12px;padding:12px 14px;margin-top:8px">${f(x)}</div>`).join("")}</details>`:""}
function historyCard(p){
  const f=h=>kv([["Conditions",esc(h.conditions)],["Medicines",esc(h.medicines)],["Allergies",esc(h.allergies)]])+`<p class="small muted" style="margin:10px 0 0">Recorded by ${esc(h.recorded_by)}, ${stampTxt(h.created_at)}</p>`, h=p.history[0];
  return `<div class="card">${cardHead("Medical history",`<button class="btn ghost right" onclick="historyModal('${p.id}')">${h?"Update":"+ Add"}</button>`,"Staff only.")}${h?f(h)+oldList(p.history,f,"versions"):'<p class="muted" style="margin:0">Nothing recorded yet.</p>'}</div>`;
}
function historyModal(pid){
  const p=db.patients.find(x=>x.id===pid),h=p.history[0]||{},ta=(id,l,v,ph)=>`<div class="field"><label for="${id}">${l}</label><textarea class="inp" id="${id}" rows="2" maxlength="4000" placeholder="${ph}">${esc(v||"")}</textarea></div>`;
  modal(`<h3>Medical history</h3><p class="small muted">${esc(p.name)} · ${p.no} · DOB ${p.dob}</p><form onsubmit="event.preventDefault();saveHistory('${pid}')">${ta("mhC","Medical conditions",h.conditions,"Write None if the patient reports none")}${ta("mhM","Medicines",h.medicines,"Write None if the patient takes none")}${ta("mhA","Allergies",h.allergies,"Write None known if there are none")}
   <div class="field"><label for="mhBy">Recorded by</label><select class="inp" id="mhBy" required>${authorOptions()}</select></div><p class="small muted">Add a staff alert too for anything staff must see before taking blood, such as a latex allergy.</p>
   <div class="row"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right">Save</button></div></form>`);
}
async function saveHistory(pid){
  const v={conditions:$("mhC").value.trim(),medicines:$("mhM").value.trim(),allergies:$("mhA").value.trim()},o=db.patients.find(x=>x.id===pid).history[0];
  if(!v.conditions||!v.medicines||!v.allergies) return toast("Fill in all three. Write None if there is nothing to record.");
  if(o&&o.conditions===v.conditions&&o.medicines===v.medicines&&o.allergies===v.allergies) return toast("Nothing has changed.");
  await guard(async()=>{must(await sb.from("patient_histories").insert({patient_id:pid,...v,recorded_by:$("mhBy").value}),"Couldn't save");await reloadPatient(pid);closeModal();toast("Medical history saved.");render()});
}
function consentCard(p){
  const yn=v=>v?'<span class="chip green">Yes</span>':'<span class="chip grey">No</span>', f=c=>kv([["Blood sample",yn(c.blood_sample)],["Share with lab",yn(c.share_with_lab)],["Contact GP",yn(c.contact_gp)]])+`<p class="small muted" style="margin:10px 0 0">Taken by ${esc(c.taken_by)}, ${stampTxt(c.created_at)}</p>`, c=p.consents[0];
  return `<div class="card" style="margin-top:18px">${cardHead("Consent",`<button class="btn ghost right" onclick="consentModal('${p.id}')">${c?"Update":"+ Record consent"}</button>`,"Staff only.")}${c?f(c)+oldList(p.consents,f,"records"):'<p class="muted" style="margin:0">Not recorded yet.</p>'}</div>`;
}
function consentModal(pid){
  const p=db.patients.find(x=>x.id===pid),c=p.consents[0]||{},k=(id,l,v)=>`<label style="display:flex;gap:10px;align-items:flex-start;margin-bottom:12px;cursor:pointer"><input type="checkbox" id="${id}" style="width:20px;height:20px;flex:none;margin:1px 0 0" ${v?"checked":""}><span>${l}</span></label>`;
  modal(`<h3>Record consent</h3><p class="small muted">${esc(p.name)} · ${p.no} · DOB ${p.dob}</p><form onsubmit="event.preventDefault();saveConsent('${pid}')">${k("coB","Agrees to having a blood sample taken",c.blood_sample)}${k("coL","Understands the sample and their details go to the partner laboratory",c.share_with_lab)}${k("coG","Agrees to us contacting their GP",c.contact_gp)}
   <div class="field"><label for="coBy">Taken by</label><select class="inp" id="coBy" required>${authorOptions()}</select></div><p class="small muted">Leave a box empty if the patient refuses or withdraws consent.</p>
   <div class="row"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right">Save</button></div></form>`);
}
async function saveConsent(pid){
  const v={blood_sample:$("coB").checked,share_with_lab:$("coL").checked,contact_gp:$("coG").checked,taken_by:$("coBy").value};
  if((!v.blood_sample||!v.share_with_lab)&&!await confirmBox("The patient hasn't agreed to both the blood sample and sharing with the laboratory, so blood shouldn't be taken. Save this record?")) return;
  await guard(async()=>{must(await sb.from("patient_consents").insert({patient_id:pid,...v}),"Couldn't save");await reloadPatient(pid);closeModal();toast("Consent recorded.");render()});
}
/* ---------- contact log ---------- */
function contactCard(p){
  return `<div class="grid g2"><div class="card"><h3>Record a contact</h3><form onsubmit="event.preventDefault();saveContact('${p.id}')"><div class="field"><label for="clHow">How</label><select class="inp" id="clHow">${HOW.map(h=>`<option>${h}</option>`).join("")}</select></div><div class="field"><label for="clBody">What was said or agreed</label><textarea class="inp" id="clBody" rows="4" maxlength="4000" required></textarea></div><p class="small muted">For messages and arrangements. Clinical details belong in clinical notes. Entries can't be changed afterwards.</p><button class="btn">Save to contact log</button></form></div>
   <div class="card">${cardHead("Contact log","","Staff only.")}${p.contacts.map(c=>`<div style="border-top:1px solid var(--line);padding:12px 0"><b>${esc(c.how)}</b> <span class="small muted">${stampTxt(c.created_at)}</span><div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:4px">${esc(c.body)}</div></div>`).join("")||'<p class="muted" style="margin:0">Nothing recorded yet.</p>'}</div></div>`;
}
async function saveContact(pid){const body=$("clBody").value.trim();if(!body)return toast("Please write what was said.");
  await guard(async()=>{must(await sb.from("patient_contacts").insert({patient_id:pid,how:$("clHow").value,body}),"Couldn't save");await reloadPatient(pid);toast("Saved to contact log.");render()})}
/* ---------- copy of record (for a patient who asks for their data) ---------- */
function recordText(p){
  const L=[`${p.name} (${p.no})`,`Date of birth: ${p.dob}`,`Email: ${p.email}`,`Phone: ${p.phone}`,`Address: ${[p.addr1,p.addr2,p.town,p.postcode].filter(Boolean).join(", ")}`,`Emergency contact: ${[p.emName,p.emPhone].filter(Boolean).join(", ")||"not recorded"}`,`Heard about us: ${p.heard||"not recorded"}`,`Preferences: reminder emails ${p.noReminders?"no":"yes"}, repeat test invites ${p.okRepeat?"yes":"no"}, offers ${p.okOffers?"yes":"no"}`,"",`STAFF ALERTS: ${p.alerts.map(a=>a.body).join("; ")||"none"}`,"","MEDICAL HISTORY",...p.history.map(h=>`${stampTxt(h.created_at)}, ${h.recorded_by}: conditions: ${h.conditions}; medicines: ${h.medicines}; allergies: ${h.allergies}`),"","CONSENT",...p.consents.map(c=>`${stampTxt(c.created_at)}, ${c.taken_by}: blood sample ${c.blood_sample?"yes":"no"}, share with lab ${c.share_with_lab?"yes":"no"}, contact GP ${c.contact_gp?"yes":"no"}`),"","CLINICAL NOTES"];
  p.notes.forEach(n=>{L.push(`${noteWhen(n)}, ${n.setting?n.setting+", ":""}${n.author}${n.source==="halaxy"?" (imported from Halaxy)":""}:`,n.body,...n.old.map(v=>`  Earlier version ${v.version}, ${v.author}, ${stampTxt(v.at)}, note dated ${noteWhen(v)}${v.setting?", "+v.setting:""}: ${v.body}`),"")});
  L.push("RESULTS");p.reports.forEach(r=>{L.push(`${r.title}, sample ${dt(r.date)}${r.status==="released"?`, reviewed by ${r.doctor}`:" (NOT YET RELEASED)"}`,...r.markers.map(m=>`  ${m.name}: ${m.value??m.text??""} ${m.unit||""} (range ${rangeText(m)})`),...(r.note?[`  Message: ${r.note}`]:[]),"")});
  L.push("SAMPLES",...p.samples.map(x=>`${x.tests}, ${x.lab}, sent ${x.sent?dt(x.sent):"date not recorded"}, ${x.tracking||"no tracking number"}`),"","CONTACT LOG",...p.contacts.map(c=>`${stampTxt(c.created_at)}, ${c.how}: ${c.body}`),"","FOLLOW-UPS",...db.tasks.filter(t=>t.patient_id===p.id).map(t=>`${t.title}, due ${dt(t.due_on)}, ${t.status}`),"","DOCUMENTS (send separately)",...p.docs.map(d=>d.name));
  return L.join("\n");
}
function recordCopy(pid){const p=db.patients.find(x=>x.id===pid);audit("prepared_record_copy",{patient_id:pid});
  modal(`<h3>Copy of record</h3><p class="small muted">For a patient who asks for their data. Confirm who is asking, and check for anything about other people before you send it. Bookings and payments are in the Bookings manager, and documents need sending separately.</p><textarea class="inp" id="rcTxt" rows="14" readonly>${esc(recordText(p))}</textarea><div class="row" style="margin-top:14px"><button class="btn ghost" onclick="closeModal()">Close</button><button class="btn right" onclick="navigator.clipboard.writeText($('rcTxt').value).then(()=>toast('Copied.'),()=>toast('Select the text and copy it.'))">Copy text</button></div>`)}

/* =====================================================================
   CLINIC: follow-ups – staff tasks and repeat tests (staff only)
   ===================================================================== */
db.tasks=[];
async function loadTasks(){db.tasks=must(await sb.from("staff_tasks").select("*").neq("status","removed").order("due_on").limit(3000),"Loading follow-ups")}
const ukToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/London"}).format(new Date());
function dueTasks(){const t=ukToday();return db.tasks.filter(x=>x.status==="open"&&x.due_on<=t)}
function taskRow(x){
  const p=db.patients.find(q=>q.id===x.patient_id),t=ukToday(),rep=x.kind==="repeat",done=x.status==="done";
  return `<div class="row" style="border-top:1px solid var(--line);padding:13px 0;flex-wrap:wrap"><div style="min-width:0;flex:1 1 230px;overflow-wrap:anywhere"><b>${rep?"Repeat test: ":""}${esc(x.title)}</b>
   <div class="small muted">${p?`<button class="back" style="margin:0" onclick="go('patient',{pid:'${p.id}',navParent:'patients'})">${esc(p.name)}</button> · `:""}Due ${dt(x.due_on)}${rep&&p&&!p.okRepeat?" · hasn't agreed to be invited":""}</div></div>
   ${done?'<span class="chip green">Done</span>':x.due_on<t?'<span class="chip red">Overdue</span>':x.due_on===t?'<span class="chip amber">Today</span>':""}
   ${rep&&!done&&p&&p.okRepeat?`<button class="btn ghost" style="padding:8px 14px" onclick="inviteText2('${p.id}')">Copy invite</button>`:""}
   <button class="btn ghost" style="padding:8px 14px" onclick="setTask('${x.id}','${done?"open":"done"}')">${done?"Reopen":rep?"Booked":"Done"}</button>
   ${done?"":`<button class="btn ghost" style="padding:8px 14px" onclick="setTask('${x.id}','removed')">Remove</button>`}</div>`;
}
let followTab="task";
function cFollow(V){
  const l=db.tasks.filter(x=>x.kind===followTab), o=l.filter(x=>x.status==="open"), d=l.filter(x=>x.status==="done").reverse().slice(0,30), n=k=>db.tasks.filter(x=>x.kind===k&&x.status==="open").length;
  V.innerHTML=`<div class="top"><div><h1>Follow-ups</h1><p class="sub">Jobs for the team, and patients due a repeat test. Only staff can see this.</p></div><div class="row" style="flex-wrap:wrap"><button class="btn ghost" onclick="taskModal('','repeat')">Set repeat test</button><button class="btn" onclick="taskModal()">+ Add task</button></div></div>
  <div class="filters" style="margin-bottom:16px">${[["task","Tasks"],["repeat","Repeat tests"]].map(t=>`<button class="${followTab===t[0]?"on":""}" onclick="followTab='${t[0]}';render()">${t[1]} (${n(t[0])})</button>`).join("")}</div>
  <div class="card"><h3>${followTab==="task"?"To do":"Due"}</h3>${o.map(taskRow).join("")||`<p class="muted" style="margin:0">${followTab==="task"?"Nothing to do.":"No repeat tests set."}</p>`}</div>
  ${d.length?`<div class="card" style="margin-top:18px"><h3>${followTab==="task"?"Recently done":"Booked"}</h3>${d.map(taskRow).join("")}</div>`:""}`;
}
function taskModal(pid="",kind="task"){
  const rep=kind==="repeat", tests=[...new Set(db.patients.flatMap(p=>p.reports.map(r=>r.title)))].sort();
  modal(`<h3>${rep?"Set repeat test":"Add task"}</h3><form onsubmit="event.preventDefault();saveTask('${kind}')">
   <div class="field"><label for="tkP">Patient${rep?"":" (optional)"}</label><select class="inp" id="tkP" ${rep?"required":""}><option value="">${rep?"Choose patient…":"No patient"}</option>${db.patients.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(p=>`<option value="${p.id}" ${p.id===pid?"selected":""}>${esc(p.name)} · ${p.dob}</option>`).join("")}</select></div>
   <div class="field"><label for="tkT">${rep?"Test":"What needs doing"}</label><input class="inp" id="tkT" required maxlength="200" ${rep?'list="tkL" placeholder="For example, Iron Screen"':""}>${rep?`<datalist id="tkL">${tests.map(t=>`<option value="${esc(t)}">`).join("")}</datalist>`:""}</div>
   ${rep?`<div class="field"><label for="tkM">Due in</label><select class="inp" id="tkM">${[[1,"1 month"],[3,"3 months"],[6,"6 months"],[12,"12 months"]].map(m=>`<option value="${m[0]}" ${m[0]===3?"selected":""}>${m[1]}</option>`).join("")}</select></div>`:`<div class="field"><label for="tkD">Due</label><input class="inp" type="date" id="tkD" required value="${ukToday()}"></div>`}
   <p class="small muted">${rep?"Nothing is sent automatically. When it's due, you can copy an invite for patients who have agreed to them.":"Leave out clinical details. They belong in clinical notes."}</p>
   <div class="row"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right">Save</button></div></form>`);
}
function addMonths(iso,n){const [y,m,d]=iso.split("-").map(Number),last=new Date(Date.UTC(y,m-1+n+1,0)).getUTCDate();return new Date(Date.UTC(y,m-1+n,Math.min(d,last))).toISOString().slice(0,10)}
async function saveTask(kind){
  const title=$("tkT").value.trim(),pid=$("tkP").value||null,due=kind==="repeat"?addMonths(ukToday(),+$("tkM").value):$("tkD").value; if(!title||!due) return toast("Please fill in the form.");
  await guard(async()=>{must(await sb.from("staff_tasks").insert({patient_id:pid,kind,title,due_on:due}),"Couldn't save");await loadTasks();closeModal();toast(kind==="repeat"?"Repeat test set for "+dt(due)+".":"Task added.");render()});
}
async function setTask(id,status){
  if(status==="removed"&&!await confirmBox("Remove this follow-up?")) return;
  await guard(async()=>{must(await sb.from("staff_tasks").update({status}).eq("id",id),"Couldn't save");await loadTasks();toast({done:"Done.",open:"Reopened.",removed:"Removed."}[status]);render()});
}
function inviteText2(pid){const p=db.patients.find(x=>x.id===pid),t=`Hello ${p.name.split(" ")[0]}, it's time to book your repeat blood test with Prime Life Diagnostics. You can book at https://www.primelifediagnostics.co.uk/appointment.html or call us on ${CLINIC_PHONE}. If you'd rather not get these messages, just let us know.`;
  navigator.clipboard.writeText(t).then(()=>toast("Invite copied. Paste it into a text, WhatsApp or email."),()=>modal(`<h3>Repeat test invite</h3><textarea class="inp" rows="6" readonly>${esc(t)}</textarea><div class="row" style="margin-top:12px"><button class="btn right" onclick="closeModal()">Close</button></div>`))}

/* =====================================================================
   PHONE APP EXTRAS (only active inside the iPhone / Android app)
   - push notifications ("Your results are ready")
   - Face ID / fingerprint unlock
   On the website none of this runs.
   ===================================================================== */
const BIO_KEY="plp_biometric_v1", TOKEN_KEY="plp_push_token_v1", LOCK_AFTER_MS=60*1000;
function lsGet(k){try{return localStorage.getItem(k)}catch(e){return null}}
function lsSet(k,v){try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}}
let bioAvailable=false, pausedAt=0, locked=false;

async function nativeInit(){
  if(!NB) return;
  document.documentElement.classList.add("in-app");
  const back=$("backLink"); if(back) back.classList.add("hidden");
  try{bioAvailable=await NB.biometryAvailable()}catch(e){bioAvailable=false}
  // tapping a notification opens that report
  NB.onPushTap(async data=>{
    if(role!=="patient"||!me) return;
    await refreshPatient();
    if(data&&data.report_id&&me.reports.find(r=>r.id===data.report_id)) go("report",{id:data.report_id,navParent:"reports"}); else go("dashboard");
  });
  NB.onTokenRefresh(t=>{if(role==="patient")saveDeviceToken(t)});
  // lock again after the app has been in the background for a while
  NB.onPause(()=>{pausedAt=Date.now()});
  NB.onResume(async()=>{
    if(!role) return;
    if(lsGet(BIO_KEY)==="1"&&bioAvailable&&pausedAt&&Date.now()-pausedAt>LOCK_AFTER_MS){
      if(!(await nativeUnlockGate())) return logout();
    }
    if(role==="patient"&&me){await refreshPatient();render()}
  });
  try{NB.hideSplash()}catch(e){}
}
async function refreshPatient(){
  try{const rows=must(await sb.from("patients").select(PATIENT_SELECT),"Refreshing");if(rows.length){FILES={};me=toPatient(rows[0])}}catch(e){}
}

/* ---------- Face ID / fingerprint ---------- */
async function nativeUnlockGate(){
  if(!NB||lsGet(BIO_KEY)!=="1"||!bioAvailable) return true;
  if(locked) return false; locked=true;
  try{
    showLogin(); loginMsg("Unlock Prime Life","Use Face ID, Touch ID or your fingerprint to open your results.",false);
    $("msgBody").insertAdjacentHTML("beforeend",`<div style="margin-top:18px"><button class="btn block" id="unlockBtn">Unlock</button><p style="text-align:center;margin:14px 0 0"><button class="linkbtn" id="unlockOut">Sign in with password instead</button></p></div>`);
    const ok=await new Promise(res=>{
      const tryIt=async()=>{if(await NB.biometricUnlock("Unlock your Prime Life results"))res(true)};
      $("unlockBtn").onclick=tryIt; $("unlockOut").onclick=()=>res(false); tryIt();
    });
    if(ok&&role) showApp();
    return ok;
  } finally { locked=false }
}
function biometricName(){return /iphone|ipad/i.test(navigator.userAgent)?"Face ID / Touch ID":"fingerprint or face unlock"}
function offerBiometrics(){
  if(!bioAvailable||lsGet(BIO_KEY)!=null) return;
  modal(`<h3>Unlock faster next time?</h3><p class="small muted">Use ${biometricName()} to open the app instead of typing your password. You can change this in My details.</p>
   <div class="row"><button class="btn ghost" onclick="lsSet(BIO_KEY,'0');closeModal()">Not now</button><button class="btn right" onclick="enableBiometrics()">Turn on</button></div>`);
}
async function enableBiometrics(){
  if(await NB.biometricUnlock("Confirm it's you")){lsSet(BIO_KEY,"1");closeModal();toast("Turned on.");if(page==="profile")render()}
  else toast("Couldn't confirm. Please try again.");
}
function disableBiometrics(){lsSet(BIO_KEY,"0");toast("Turned off.");render()}

/* ---------- push notifications ---------- */
async function saveDeviceToken(token){
  if(!token) return;
  try{must(await sb.rpc("register_device",{p_token:token,p_platform:NB.platform}),"Notifications");lsSet(TOKEN_KEY,token)}catch(e){console.warn(e)}
}
async function enableNotifications(fromButton){
  try{
    const token=await NB.pushToken();
    if(!token){ if(fromButton) toast("Notifications are switched off for this app in your phone's Settings."); return }
    await saveDeviceToken(token); if(fromButton){toast("Notifications turned on.");render()}
  }catch(e){ if(fromButton) toast("Couldn't turn on notifications.") }
}
async function nativeAfterPatientSignIn(){
  await enableNotifications(false);
  setTimeout(offerBiometrics,800);
}
async function nativeBeforeSignOut(){
  const t=lsGet(TOKEN_KEY);
  if(t){try{await sb.rpc("unregister_device",{p_token:t})}catch(e){} lsSet(TOKEN_KEY,null)}
  lsSet(BIO_KEY,null);
}
function nativeSettingsHtml(){
  const bioOn=lsGet(BIO_KEY)==="1", pushOn=!!lsGet(TOKEN_KEY);
  return `<p class="small muted" style="margin-bottom:10px"><b>Notifications:</b> ${pushOn?"on. We'll tell you when results are ready (never the results themselves).":"off."}</p>
   ${pushOn?"":`<button class="btn ghost" onclick="enableNotifications(true)">Turn on notifications</button>`}
   ${bioAvailable?`<p class="small muted" style="margin:16px 0 10px"><b>Unlock with ${biometricName()}:</b> ${bioOn?"on":"off"}</p>
   ${bioOn?`<button class="btn ghost" onclick="disableBiometrics()">Turn off</button>`:`<button class="btn ghost" onclick="enableBiometrics()">Turn on</button>`}`:""}`;
}
const nativeReady = NB ? nativeInit().catch(()=>{}) : Promise.resolve();
/* =====================================================================
   FREE NOTIFICATIONS + "INSTALL THE APP" (website version)
   Uses the phone's built-in web notifications (no app store needed).
   iPhone: works once the portal is added to the Home Screen (iOS 16.4+).
   Android / computers: works in Chrome, Edge and Firefox.
   ===================================================================== */
const VAPID_PUBLIC = CFG.vapidPublicKey || "";
const INSTALL_DISMISS_KEY = "plp_install_dismissed_v1", PUSH_DISMISS_KEY = "plp_push_card_dismissed_v1", WEBPUSH_ENDPOINT_KEY = "plp_webpush_endpoint_v1";
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isPhone = isIOS || /android/i.test(navigator.userAgent);
const pendingReport = new URLSearchParams(location.search).get("report");   // set when a notification is tapped

function webPushSupported(){ return !NB && !!VAPID_PUBLIC && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window }
function webPushState(){
  if(NB) return "app";
  if(!VAPID_PUBLIC) return "off";
  if(isIOS && !isStandalone()) return "needs-install";          // iPhone only allows it from the Home Screen app
  if(!webPushSupported()) return "unsupported";
  if(Notification.permission==="denied") return "blocked";
  if(Notification.permission==="granted" && lsGet(WEBPUSH_ENDPOINT_KEY)) return "on";
  return "available";
}
function b64urlToBytes(s){const p="=".repeat((4-s.length%4)%4);const b=atob((s+p).replace(/-/g,"+").replace(/_/g,"/"));return Uint8Array.from(b,c=>c.charCodeAt(0))}
function bufToB64url(buf){let s="";new Uint8Array(buf).forEach(b=>s+=String.fromCharCode(b));return btoa(s).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"")}

async function enableWebPush(){
  if(webPushState()==="needs-install") return showInstallHelp();
  if(!webPushSupported()) return toast("This browser doesn't support notifications.");
  await guard(async()=>{
    const perm=await Notification.requestPermission();
    if(perm!=="granted"){toast(perm==="denied"?"Notifications are blocked. You can allow them in your browser or phone settings.":"Notifications not turned on.");return}
    const reg=await navigator.serviceWorker.ready;
    let sub=await reg.pushManager.getSubscription();
    if(!sub) sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64urlToBytes(VAPID_PUBLIC)});
    const j=sub.toJSON();
    must(await sb.rpc("register_web_push",{p_endpoint:j.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth,p_device:(isIOS?"iPhone":/android/i.test(navigator.userAgent)?"Android":"Computer")}),"Notifications");
    lsSet(WEBPUSH_ENDPOINT_KEY,j.endpoint); lsSet(PUSH_DISMISS_KEY,"1");
    toast("Notifications turned on. We'll tell you when results are ready."); render();
  },"Turning on…");
}
async function disableWebPush(silent){
  try{
    const ep=lsGet(WEBPUSH_ENDPOINT_KEY);
    if(ep&&sb) await sb.rpc("unregister_web_push",{p_endpoint:ep});
    if("serviceWorker" in navigator){const reg=await navigator.serviceWorker.getRegistration();const sub=reg&&await reg.pushManager.getSubscription();if(sub)await sub.unsubscribe()}
  }catch(e){}
  lsSet(WEBPUSH_ENDPOINT_KEY,null);
  if(!silent){toast("Notifications turned off.");render()}
}

async function testLocalNotification(){
  try{
    const reg=await navigator.serviceWorker.ready;
    await reg.showNotification("Test from Prime Life",{body:"Notifications can be shown on this device.",icon:"icons/icon-192.png",tag:"plp-test"});
    toast("Test sent. Check your notifications.");
  }catch(e){toast("This device blocked the test notification: "+(e.message||e))}
}

/* ---------- "Install the app" ---------- */
function canOfferInstall(){ return !NB && isPhone && !isStandalone() }
function installBanner(where){
  if(!canOfferInstall()||lsGet(INSTALL_DISMISS_KEY)) return "";
  return `<div class="install-banner"><img src="icons/icon-192.png" alt=""><div style="flex:1;min-width:0"><b>Get the Prime Life app</b><span>${isIOS?"Add it to your Home Screen. It's free and takes 10 seconds.":"Install it on your phone. It's free and takes a few seconds."}</span></div>
    <button class="btn" onclick="${installEvt?"installEvt.prompt();installEvt.userChoice.finally(()=>{installEvt=null;render()})":"showInstallHelp()"}">${installEvt?"Install":"How"}</button>
    <button class="ib-x" aria-label="Dismiss" onclick="lsSet(INSTALL_DISMISS_KEY,'1');this.closest('.install-banner').remove()">✕</button></div>`;
}
function showInstallHelp(){
  modal(isIOS?`<h3>Add Prime Life to your Home Screen</h3>
    <ol class="install-steps"><li>Make sure this page is open in <b>Safari</b>.</li><li>Tap the <b>Share</b> button <span class="kbd">⬆︎</span> at the bottom (or top) of the screen.</li><li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open <b>Prime Life</b> from your Home Screen and sign in. You can then turn on notifications in <b>My details</b>.</li></ol>
    <button class="btn block" onclick="closeModal()">Got it</button>`
   :`<h3>Install the Prime Life app</h3>
    <ol class="install-steps"><li>Open this page in <b>Chrome</b>.</li><li>Tap the menu <span class="kbd">⋮</span> at the top right.</li><li>Tap <b>Install app</b> (or <b>Add to Home screen</b>), then <b>Install</b>.</li><li>Open <b>Prime Life</b> from your home screen and sign in.</li></ol>
    <button class="btn block" onclick="closeModal()">Got it</button>`);
}
function pushCard(){
  if(role!=="patient"||lsGet(PUSH_DISMISS_KEY)) return "";
  const st=webPushState();
  if(st!=="available"&&st!=="needs-install") return "";
  if(st==="needs-install"&&installBanner()) return "";     // the install banner already covers this
  return `<div class="push-card"><div class="pc-ic"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg></div>
    <div style="flex:1;min-width:0"><b>Get told when your results are ready</b><span>${st==="needs-install"?"Add the app to your Home Screen first, then turn on notifications.":"We'll send a notification, never the results themselves."}</span></div>
    <button class="btn navy" onclick="enableWebPush()">${st==="needs-install"?"How":"Turn on"}</button>
    <button class="ib-x" aria-label="Dismiss" onclick="lsSet(PUSH_DISMISS_KEY,'1');this.closest('.push-card').remove()">✕</button></div>`;
}
function webNotificationSettingsHtml(){
  const st=webPushState();
  const msg={on:"<b>On.</b> We'll tell you on this device when results are ready (never the results themselves).",
    available:"Get a notification on this device when your results are ready.",
    "needs-install":"On iPhone, notifications work once Prime Life is added to your Home Screen.",
    blocked:"Notifications are blocked for this site. Allow them in your browser or phone settings, then come back here.",
    unsupported:"This browser doesn't support notifications. Try Chrome, or add the app to your Home Screen.",
    off:"Notifications aren't available yet."}[st]||"";
  const btn= st==="on"?`<div class="row" style="flex-wrap:wrap"><button class="btn navy" onclick="testLocalNotification()">Send me a test notification</button><button class="btn ghost" onclick="disableWebPush()">Turn off</button></div>`
    : st==="available"?`<button class="btn navy" onclick="enableWebPush()">Turn on notifications</button>`
    : st==="needs-install"?`<button class="btn navy" onclick="showInstallHelp()">How to add it</button>`:"";
  return `<p class="small muted" style="margin-bottom:10px">${msg}</p>${btn}`;
}

/* ---------- Stop pinch / double-tap zoom on iPhone (Safari ignores the viewport setting) ---------- */
["gesturestart","gesturechange","gestureend"].forEach(ev=>document.addEventListener(ev,e=>e.preventDefault(),{passive:false}));
document.addEventListener("touchmove",e=>{if(e.touches&&e.touches.length>1)e.preventDefault()},{passive:false});
let lastTouchEnd=0;
document.addEventListener("touchend",e=>{const now=Date.now();if(now-lastTouchEnd<300&&!e.target.closest("input,textarea,select"))e.preventDefault();lastTouchEnd=now},{passive:false});
/* =====================================================================
   INSTALL AS AN APP (home-screen / PWA)
   ===================================================================== */
let installEvt=null;
addEventListener("beforeinstallprompt",e=>{e.preventDefault();installEvt=e;if(role)render();else{const li=$("loginInstall");if(li)li.innerHTML=installBanner()}});
function isStandalone(){return matchMedia("(display-mode: standalone)").matches||navigator.standalone===true}
function installHelp(){
  if(NB) return nativeSettingsHtml();
  if(isStandalone()) return `<p class="small muted">You're using the Prime Life app. ✓</p>`;
  if(installEvt) return `<p class="small muted">Add the portal to your home screen so it opens like an app.</p><button class="btn navy" onclick="installEvt.prompt();installEvt.userChoice.finally(()=>{installEvt=null;render()})">Install the app</button>`;
  const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
  return `<div class="install-tip">${ios?"On iPhone or iPad: open this page in <b>Safari</b>, tap the <b>Share</b> button, then <b>Add to Home Screen</b>.":"On Android: open the browser menu (⋮) and tap <b>Install app</b> or <b>Add to Home screen</b>. On a computer, look for the install icon in the address bar."}</div>`;
}
if(!NB && "serviceWorker" in navigator) addEventListener("load",()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));

nativeReady.then(boot);
