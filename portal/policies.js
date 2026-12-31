/* =====================================================================
   CLINIC: policies and protocols (staff only)
   Loaded before app.js. Every uploaded version is kept: a version can't be edited or deleted,
   only approved (once), replaced by a newer version, or archived with its policy.
   Files are in the private "clinic-policies" bucket, never on the public website.
   ===================================================================== */
const POLICY_CATS=["Clinical protocols","Consent and confidentiality","Safeguarding","Infection control and safety","Data protection","Staff and training","Other"];
let policies=null, policyArchive=false;      // null = not loaded yet
async function loadPolicies(){
  const l=must(await sb.from("clinic_policies").select("*, clinic_policy_versions(id,policy_id,version,status,file_name,storage_path,size_bytes,change_note,added_by,approved_by,approved_on,review_on,planned_review_on,approval_method,approved_at,created_at)").order("title"),"Loading policies");
  await loadSignoffs();
  policies=l.map(p=>{
    const v=(p.clinic_policy_versions||[]).slice().sort((a,b)=>b.created_at.localeCompare(a.created_at));
    const ok=v.filter(x=>x.status==="approved").sort((a,b)=>b.approved_on.localeCompare(a.approved_on)||b.created_at.localeCompare(a.created_at));
    const cur=ok[0]||null, draft=v.find(x=>x.status==="draft"&&(!cur||x.created_at>cur.created_at))||null;
    return {id:p.id,title:p.title,cat:p.category,archived:p.archived_at,versions:v,cur,draft,old:v.filter(x=>x!==cur&&x!==draft)};
  });
}
function reviewDue(p){return !p.archived&&p.cur&&p.cur.review_on<=ukToday()}
function policiesDue(){return (policies||[]).filter(reviewDue).length}
function addYear(iso){const [y,m,d]=iso.split("-").map(Number),x=new Date(Date.UTC(y+1,m-1,d));return x.toISOString().slice(0,10)}
const findPolicy=id=>policies.find(p=>p.id===id), findVersion=id=>policies.flatMap(p=>p.versions).find(v=>v.id===id);

function cPolicies(V){
  V.innerHTML=`<div class="top"><div><h1>Policies</h1><p class="sub">The clinic's policies and protocols. Only staff can see this.</p></div><button class="btn" onclick="policyModal()">+ Add policy</button></div><div id="polList"><p class="muted">Loading…</p></div>`;
  drawPolicies();
  Promise.all([loadPolicies(),loadTraining()]).then(()=>{if(page==="policies")drawPolicies()}).catch(e=>{console.error("policies",e);if($("polList")&&!policies)$("polList").innerHTML=`<div class="card"><p style="margin:0 0 12px">The policies couldn't be loaded. Please check the internet connection.</p><button class="btn ghost" onclick="render()">Try again</button></div>`});
}
function drawPolicies(){
  const box=$("polList"); if(!box||!policies) return;
  if(signFor&&training) return drawSign(box);
  const live=policies.filter(p=>!p.archived), arch=policies.filter(p=>p.archived), due=live.filter(reviewDue), show=policyArchive?arch:live;
  const cats=[...POLICY_CATS,...new Set(show.map(p=>p.cat).filter(c=>!POLICY_CATS.includes(c)))].filter(c=>show.some(p=>p.cat===c));
  box.innerHTML=`${due.length&&!policyArchive?`<div class="card" style="margin-bottom:18px;border-left:4px solid var(--red);background:var(--red-soft)"><b style="color:#a12f2f">${due.length===1?"1 policy is":due.length+" policies are"} due for review:</b> ${esc(due.map(p=>p.title).join(", "))}</div>`:""}
   ${arch.length||policyArchive?`<div class="filters" style="margin-bottom:16px"><button class="${policyArchive?"":"on"}" onclick="policyArchive=false;drawPolicies()">Current (${live.length})</button><button class="${policyArchive?"on":""}" onclick="policyArchive=true;drawPolicies()">Archived (${arch.length})</button></div>`:""}
   ${training&&show.length&&!policyArchive?staffSignCard():""}
   ${cats.map(c=>`<div class="card" style="margin-bottom:18px"><h3>${esc(c)}</h3>${show.filter(p=>p.cat===c).map(policyRow).join("")}</div>`).join("")||`<div class="card"><p class="muted" style="margin:0">${policyArchive?"Nothing archived.":"No policies yet. Add your first one as a PDF or Word document."}</p></div>`}`;
}
function policyRow(p){
  const c=p.cur,d=p.draft,main=c||d;
  const chip=p.archived?'<span class="chip grey">Archived</span>':c?(reviewDue(p)?'<span class="chip red">Review due</span>':'<span class="chip green">Approved</span>'):'<span class="chip amber">Draft: not for use yet</span>';
  return `<div class="doc-row">${fileIcon(main.file_name)}<div><b>${esc(p.title)}</b> ${chip}
    <div class="small muted">${c?`Version ${esc(c.version)} · Approved by ${esc(c.approved_by)}, ${dt(c.approved_on)} · Review by ${dt(c.review_on)}${signText(p)?" · "+signText(p):""}`:`Version ${esc(d.version)} · Added by ${esc(d.added_by)}, ${dt(d.created_at)}`}${c&&d&&!p.archived?`<br><span style="color:#a86a05">New draft version ${esc(d.version)} waiting for approval</span>`:""}</div></div>
    <div class="row right" style="flex-wrap:wrap"><button class="btn ghost" onclick="policyDetail('${p.id}')">Versions</button><button class="btn" onclick="openPolicy('${main.id}')">Open</button></div></div>`;
}
function openPolicy(vid){
  const v=findVersion(vid),p=policies.find(x=>x.versions.includes(v));
  openViewer(regFile({name:v.file_name,size:v.size_bytes||0,path:v.storage_path,bucket:"clinic-policies"}));
  const head=document.querySelector(".viewer-head");   // a draft, old or archived version must never be mistaken for the one in use
  const t=p.archived?"Archived: no longer in use":v.status==="draft"?"Draft: not approved for use":v!==p.cur?`Old version. Version ${p.cur.version} is in use`:"";
  if(head&&t) head.insertAdjacentHTML("afterend",`<div role="alert" style="background:var(--amber-soft);color:#6d4703;font-weight:600;padding:10px 18px">${esc(t)}</div>`);
}
function policyDetail(id){
  const p=findPolicy(id);
  const row=v=>`<div class="doc-row">${fileIcon(v.file_name)}<div><b>Version ${esc(v.version)}</b> ${v===p.cur?`<span class="chip green">${p.archived?"Last approved":"In use"}</span>`:v.status==="draft"?'<span class="chip amber">Draft</span>':'<span class="chip grey">Old version</span>'}
     <div class="small muted">${v.status==="approved"?`${v.approval_method==="screen"?"Signed electronically":"Signed on paper"} by ${esc(v.approved_by)}, ${dt(v.approved_on)} · Review by ${dt(v.review_on)}<br>`:""}Added by ${esc(v.added_by)}, ${stampTxt(v.created_at)}${v.change_note?`<br>${esc(v.change_note)}`:""}</div></div>
     <div class="row right" style="flex-wrap:wrap">${v===p.draft&&!p.archived?`<button class="btn ghost" onclick="approveModal('${v.id}')">Sign and approve</button>`:""}${v.status==="approved"?`<button class="btn ghost" onclick="approvalRecord('${v.id}')">Approval record</button><button class="btn ghost" onclick="signRecord('${v.id}')">Staff signatures</button>`:""}<button class="btn ghost" onclick="openPolicy('${v.id}')">Open</button></div></div>`;
  modal(`<h3>${esc(p.title)}</h3><p class="small muted">${esc(p.cat)}. Every version is kept for your records.</p>${p.versions.map(row).join("")}
   <div class="row" style="margin-top:18px;flex-wrap:wrap"><button class="btn ghost" onclick="closeModal()">Close</button><button class="btn ghost" onclick="archivePolicy('${p.id}',${!p.archived})">${p.archived?"Restore":"Archive"}</button>${p.cur&&!p.archived?`<button class="btn ghost" onclick="reviewedModal('${p.id}')">Reviewed, no changes</button>`:""}${p.archived?"":`<button class="btn right" onclick="policyModal('${p.id}')">+ Add new version</button>`}</div>`);
}

/* ---------- add a policy, or a new version of one ---------- */
let policyFile=null;
const SIGN_TEXT="I have read this version and approve it for use at Prime Life Diagnostics. I am signing electronically.";
let revPlan="";      // review date written in the document, suggested when approving
const revDefault=from=>revPlan>from?revPlan:addYear(from);
const approvalFields=(on,plan)=>{const t=ukToday();revPlan=plan||"";modalPads={pol:[]};return `<div id="plAppr" class="${on?"":"hidden"}"><div class="field"><label for="plBy">Approved by</label><select class="inp" id="plBy" onchange="clearPad('pol');$('plOk').checked=false">${authorOptions()}</select></div>
   <div class="field"><label for="plHow">How was it approved?</label><select class="inp" id="plHow" onchange="approvalHow()"><option value="screen">Sign electronically now</option><option value="paper">Already signed on paper (the signed copy is this file)</option></select></div>
   <div class="field hidden" id="plOnBox"><label for="plOn">Date signed on paper</label><input class="inp" id="plOn" type="date" max="${t}" value="" onchange="if(this.value)$('plRev').value=revDefault(this.value)"></div>
   <div class="field"><label for="plRev">Review by</label><input class="inp" id="plRev" type="date" value="${revDefault(t)}"><p class="small muted" style="margin:6px 0 0">Use the review period written in the policy.</p></div>
   <label class="sf-tick"><input type="checkbox" id="plOk"><span id="plOkT">${esc(SIGN_TEXT)}</span></label>
   <div class="field" id="plSign"><div class="row"><label id="plPadL" style="margin:0">Sign here</label><button type="button" class="btn ghost right" onclick="clearPad('pol')">Clear</button></div><canvas class="sf-pad" id="sfPad_pol" data-k="pol" aria-labelledby="plPadL"></canvas><p class="small muted" style="margin:8px 0 0">Only the person named above should sign. The date and time are added automatically.</p></div></div>`};
function approvalHow(){const paper=$("plHow").value==="paper";$("plOnBox").classList.toggle("hidden",!paper);$("plSign").classList.toggle("hidden",paper);$("plOk").checked=false;$("plOkT").textContent=paper?"This file is the signed copy, and I have checked the name and date on it":SIGN_TEXT;$("plRev").value=revDefault(paper&&$("plOn").value||ukToday());drawPad($("sfPad_pol"))}
function showApproval(on){$("plAppr").classList.toggle("hidden",!on);drawPad($("sfPad_pol"))}
async function fileHash(f){const h=await crypto.subtle.digest("SHA-256",await f.arrayBuffer());return [...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,"0")).join("")}
function policyModal(id){
  const p=id?findPolicy(id):null; policyFile=null;
  modal(`<h3>${p?"Add new version":"Add policy"}</h3>${p?`<p class="small muted">${esc(p.title)}. Versions so far: ${esc(p.versions.map(v=>v.version).join(", "))}</p>`:""}
   <form onsubmit="event.preventDefault();savePolicy('${id||""}')">
   ${p?"":`<div class="field"><label for="plTitle">Name</label><input class="inp" id="plTitle" maxlength="160" placeholder="e.g. Safeguarding adults policy"></div>
   <div class="field"><label for="plCat">Type</label><select class="inp" id="plCat">${POLICY_CATS.map(c=>`<option>${c}</option>`).join("")}</select></div>`}
   <div class="field"><label>Document (PDF or Word)</label><div class="letter-drop" style="padding:14px"><p id="plFile" class="small muted" style="margin:0 0 8px;overflow-wrap:anywhere">No file chosen. Don't upload anything with patient details.</p><label class="btn navy">Choose file<input type="file" accept=".pdf,.docx" hidden onchange="pickPolicy(this.files[0]);this.value=''"></label></div></div>
   <div class="field"><label for="plVer">Version</label><input class="inp" id="plVer" maxlength="20" placeholder="e.g. 1.0" value="${p?"":"1.0"}"></div>
   ${p?`<div class="field"><label for="plNote">What changed?</label><textarea class="inp" id="plNote" rows="2" maxlength="1000"></textarea></div>`:""}
   <div class="field"><label for="plPlan">Review date written in the document (if it has one)</label><input class="inp" id="plPlan" type="date" onchange="revPlan=this.value;$('plRev').value=revDefault(ukToday())"></div>
   <div class="field"><label for="plAdd">Added by</label><select class="inp" id="plAdd">${authorOptions()}</select></div>
   <div class="field"><label for="plSt">Status</label><select class="inp" id="plSt" onchange="showApproval(this.value==='approved')"><option value="draft">Draft: not for use yet</option><option value="approved">Approved: ready to use</option></select></div>
   ${approvalFields(false)}
   <div class="row" style="margin-top:14px"><button type="button" class="btn ghost" onclick="askCloseModal()">Cancel</button><button class="btn right">Save</button></div></form>`);
  setupPad($("sfPad_pol"));
}
function pickPolicy(f){
  if(!f) return; const ext=(f.name.split(".").pop()||"").toLowerCase();
  if(!["pdf","docx"].includes(ext)) return toast("Please choose a PDF or a Word .docx file.");
  if(f.size>20*1048576) return toast("That file is over 20 MB. Please choose a smaller one.");
  if(!f.size) return toast("That file is empty.");
  policyFile=f; $("plFile").textContent=`${f.name} · ${sizeTxt(f.size)}`;
}
function readApproval(){   // the approval details, or null after telling staff what is missing
  const by=$("plBy").value,how=$("plHow").value,paper=how==="paper",on=paper?$("plOn").value:ukToday(),rev=$("plRev").value, no=t=>{toast(t);return null};
  if(!by) return no("Please choose who approved it.");
  if(!on||on>ukToday()) return no("Please enter the date it was signed. It can't be in the future.");
  if(!rev||rev<=on) return no("The review date must be after the approval date.");
  if(!$("plOk").checked) return no("Please tick the box to confirm.");
  if(!paper&&inkLength("pol")<.12) return no(`${by} needs to sign in the box.`);
  return {by,on,rev,how,sig:paper?null:signatureImage("pol"),text:paper?null:SIGN_TEXT};
}
async function savePolicy(id){
  const p=id?findPolicy(id):null, title=p?p.title:$("plTitle").value.trim(), ver=$("plVer").value.trim(), add=$("plAdd").value;
  if(!title) return toast("Please enter the name of the policy.");
  if(!p&&policies.some(x=>x.title.toLowerCase()===title.toLowerCase())) return toast("There's already a policy with that name. Open its Versions to add a new one.");
  if(!policyFile) return toast("Please choose the document.");
  if(!ver) return toast("Please enter the version number.");
  if(p&&p.versions.some(v=>v.version.toLowerCase()===ver.toLowerCase())) return toast(`Version ${ver} already exists. Please use a new number.`);
  if(!add) return toast("Please choose who is adding this.");
  let ap=null; if($("plSt").value==="approved"){ap=readApproval();if(!ap)return}
  const f=policyFile, pdf=/\.pdf$/i.test(f.name), note=$("plNote")?.value.trim()||null, plan=$("plPlan").value||null, cat=$("plCat")?.value||null;
  await guard(async()=>{
    const sha=await fileHash(f), path=`${uid()}-${safeName(f.name)}`;
    must(await sb.storage.from("clinic-policies").upload(path,f,{contentType:pdf?"application/pdf":"application/vnd.openxmlformats-officedocument.wordprocessingml.document",upsert:false}),"Uploading "+f.name);
    must(await sb.rpc("add_policy_version",{p_policy:p?p.id:null,p_title:title,p_category:cat,p_version:ver,p_file_name:f.name.slice(-200),p_path:path,p_size:f.size,p_sha:sha,p_note:note,p_added_by:add,p_approved_by:ap&&ap.by,p_approved_on:ap&&ap.on,p_review_on:ap&&ap.rev,p_method:ap&&ap.how,p_signature:ap&&ap.sig,p_statement:ap&&ap.text,p_planned:plan}),"Saving policy");
    policyFile=null; await loadPolicies(); closeModal(); policyArchive=false; render(); toast(ap?"Policy saved and approved.":"Policy saved as a draft.");
  },"Uploading…");
}
function approveModal(vid){
  const v=findVersion(vid),p=policies.find(x=>x.versions.includes(v));
  modal(`<h3>Approve version ${esc(v.version)}</h3><p class="small muted">${esc(p.title)}</p>${p.cur?`<p>This replaces version ${esc(p.cur.version)}, which is kept as an old version.</p>`:""}
   <form onsubmit="event.preventDefault();approvePolicy('${vid}')">${approvalFields(true,v.planned_review_on)}<div class="row" style="margin-top:14px"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right">Sign and approve</button></div></form>`);
  setupPad($("sfPad_pol"));
}
async function approvePolicy(vid){
  const ap=readApproval(); if(!ap) return;
  await guard(async()=>{
    const r=must(await sb.from("clinic_policy_versions").update({status:"approved",approved_by:ap.by,approved_on:ap.on,review_on:ap.rev,approval_method:ap.how,approval_signature:ap.sig,approval_statement:ap.text}).eq("id",vid).eq("status","draft").select("id"),"Couldn't approve");
    await loadPolicies(); closeModal(); render(); toast(r.length?"Approved and ready to use.":"This version was already approved.");
  });
}
async function archivePolicy(id,on){
  const p=findPolicy(id);
  if(on&&!await confirmBox(`Archive "${p.title}"? Staff will no longer see it in the current list. All versions are kept and you can restore it.`)) return;
  await guard(async()=>{must(await sb.from("clinic_policies").update({archived_at:on?new Date().toISOString():null}).eq("id",id),"Couldn't save");
    await loadPolicies(); closeModal(); if(!on)policyArchive=false; render(); toast(on?"Policy archived.":"Policy restored.")});
}

/* ---------- approval record: shows the signature, to print for CQC or an audit ---------- */
async function approvalRecord(vid){
  const v=await guard(async()=>must(await sb.from("clinic_policy_versions").select("*").eq("id",vid).single(),"Opening approval"),"Opening…"); if(!v) return;
  const p=policies.find(x=>x.id===v.policy_id), el=v.approval_method==="screen", sig=/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v.approval_signature||"")?v.approval_signature:"";
  $("modalRoot").innerHTML=`<div class="modal-bg sf-view" onclick="if(event.target===this)closeModal()"><div class="modal">
    <div class="row sf-noprint" style="margin-bottom:16px"><button class="btn ghost" onclick="policyDetail('${p.id}')">Back</button><button class="btn right" onclick="window.print()">Print or save as PDF</button></div>
    <img src="logo.png" alt="Prime Life Diagnostics" style="width:150px"><h3 style="font-size:22px;margin-top:12px">Approval record</h3>
    ${kv([["Policy",esc(p.title)],["Version",esc(v.version)],["Document",esc(v.file_name)],["Approved by",esc(v.approved_by)],["How",el?"Signed electronically in the Manager portal":"Signed on paper before upload"],[el?"Signed":"Date on paper",el?stampTxt(v.approved_at):dt(v.approved_on)],["Review by",dt(v.review_on)],["Added by",`${esc(v.added_by)}, ${stampTxt(v.created_at)}`]])}
    ${el?`<div class="sf-sig"><p style="margin:0 0 10px">${esc(v.approval_statement)}</p>${sig?`<img src="${sig}" alt="Signature of ${esc(v.approved_by)}">`:""}<b>${esc(v.approved_by)}</b><div class="small muted">${stampTxt(v.approved_at)}</div></div>`:'<p style="margin-top:16px">The signature is on the document itself.</p>'}
    <p class="small muted" style="overflow-wrap:anywhere">Reference ${esc(v.id.slice(0,8).toUpperCase())}${v.file_sha256?` · File fingerprint (SHA-256) ${esc(v.file_sha256)}`:""}</p></div></div>`;
}
