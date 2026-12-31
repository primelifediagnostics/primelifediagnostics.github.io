/* =====================================================================
   CLINIC: staff sign-off. Who has read and agreed to each policy (staff only)
   Loaded after policies.js and before app.js. A signature belongs to one version of one policy,
   so when a policy is reviewed or replaced, everybody is asked to read and sign it again.
   Signatures can't be edited or deleted. The name and time are set by the database.
   ===================================================================== */
let signoffs=[], signFor=null, signRead=new Set(), signPick=new Set();      // signFor = whose reading list is open
const READ_TEXT="I have read and understood the policies listed here, and I agree to follow them in my work at Prime Life Diagnostics. I am signing electronically.";
async function loadSignoffs(){signoffs=must(await sb.from("policy_signoffs").select("id,version_id,member_id,signed_name,signed_at").order("signed_at"),"Loading signatures")}
const activeStaff=()=>training?training.members.filter(m=>!m.left_at):[];
const livePolicies=()=>(policies||[]).filter(p=>!p.archived&&p.cur);
const signedBy=(vid,mid)=>signoffs.find(s=>s.version_id===vid&&s.member_id===mid);
const toSign=mid=>livePolicies().filter(p=>!signedBy(p.cur.id,mid));
const hasOld=(p,mid)=>p.versions.some(v=>v!==p.cur&&signedBy(v.id,mid));
function signText(p){const s=activeStaff(); return p.cur&&!p.archived&&s.length?`${s.filter(m=>signedBy(p.cur.id,m.id)).length} of ${s.length} staff signed`:""}

function staffSignCard(){
  const live=livePolicies().length, s=activeStaff();
  return `<div class="card" style="margin-bottom:18px"><h3>Staff sign-off</h3>${!s.length?`<p class="muted" style="margin:0 0 12px">Add your staff on the Training page first. They will then appear here to read and sign each policy.</p><button class="btn ghost" onclick="go('training')">Go to Training</button>`
    :!live?'<p class="muted" style="margin:0">Staff can sign once a policy has been approved.</p>'
    :s.map(m=>{const n=toSign(m.id).length;return `<div class="doc-row"><div class="file-ic" style="background:var(--sky-soft);color:var(--ink)">${esc(initials(m.full_name))}</div><div><b>${esc(m.full_name)}</b> ${n?`<span class="chip amber">${n} to read</span>`:'<span class="chip green">All signed</span>'}<div class="small muted">${live-n} of ${live} policies signed</div></div><button class="btn ${n?"":"ghost "}right" onclick="openSign('${m.id}')">${n?"Read and sign":"View"}</button></div>`}).join("")}</div>`;
}

/* ---------- one person's reading list ---------- */
function openSign(mid){signFor=mid;signRead=new Set();signPick=new Set();drawPolicies();scrollTo(0,0)}
function closeSign(){signFor=null;signRead=new Set();signPick=new Set();drawPolicies()}
function drawSign(box){
  const m=teamMember(signFor), todo=toSign(m.id), done=livePolicies().filter(p=>signedBy(p.cur.id,m.id));
  box.innerHTML=`<div class="card" style="margin-bottom:18px"><div class="row" style="margin-bottom:12px"><button class="btn ghost" onclick="closeSign()">Back to policies</button></div><h3>${esc(m.full_name)}</h3>
    ${todo.length?`<p style="margin:0 0 6px">Open and read each policy, tick it, then sign once at the end. You don't have to do them all today.</p>
      ${todo.map(p=>`<div class="doc-row">${fileIcon(p.cur.file_name)}<div><b>${esc(p.title)}</b>${hasOld(p,m.id)?' <span class="chip amber">New version</span>':""}<div class="small muted">Version ${esc(p.cur.version)}</div>
        <label class="sf-tick" style="margin:8px 0 0"><input type="checkbox" ${signPick.has(p.cur.id)?"checked":""} ${signRead.has(p.cur.id)?"":"disabled"} onchange="pickSign('${p.cur.id}',this.checked)"><span class="${signRead.has(p.cur.id)?"":"muted"}">${signRead.has(p.cur.id)?"I have read and agree to this policy":"Open the policy first"}</span></label></div>
        <button class="btn ghost right" onclick="readPolicy('${p.cur.id}')">${signRead.has(p.cur.id)?"Open again":"Open"}</button></div>`).join("")}
      <div class="row" style="margin-top:16px"><button class="btn right" id="sgBtn" onclick="signModal()" ${signPick.size?"":"disabled"}>${signBtn()}</button></div>`:`<p style="margin:0">${livePolicies().length?"Every policy has been read and signed.":"There are no approved policies to sign yet."}</p>`}</div>
   ${done.length?`<div class="card"><h3>Signed</h3>${done.map(p=>{const s=signedBy(p.cur.id,m.id);return `<div class="doc-row">${fileIcon(p.cur.file_name)}<div><b>${esc(p.title)}</b><div class="small muted">Version ${esc(p.cur.version)} · Signed ${stampTxt(s.signed_at)}</div></div><button class="btn ghost right" onclick="signRecord('${p.cur.id}')">Record</button></div>`}).join("")}</div>`:""}`;
}
const signBtn=()=>signPick.size?`Sign for ${signPick.size} ${signPick.size===1?"policy":"policies"}`:"Sign";
function readPolicy(vid){signRead.add(vid);drawPolicies();openPolicy(vid)}
function pickSign(vid,on){on?signPick.add(vid):signPick.delete(vid);$("sgBtn").disabled=!signPick.size;$("sgBtn").textContent=signBtn()}
function signModal(){
  const m=teamMember(signFor), l=livePolicies().filter(p=>signPick.has(p.cur.id)); if(!l.length) return;
  modalPads={read:[]};
  modal(`<h3>Sign</h3><p>${esc(READ_TEXT)}</p><div style="max-height:180px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin-bottom:14px">${l.map(p=>`<div class="small" style="padding:3px 0">${esc(p.title)}, version ${esc(p.cur.version)}</div>`).join("")}</div>
   <div class="field"><div class="row"><label id="sgPadL" style="margin:0">${esc(m.full_name)}, sign here</label><button type="button" class="btn ghost right" onclick="clearPad('read')">Clear</button></div><canvas class="sf-pad" id="sfPad_read" data-k="read" aria-labelledby="sgPadL"></canvas><p class="small muted" style="margin:8px 0 0">Only ${esc(m.full_name)} should sign. The date and time are added automatically.</p></div>
   <div class="row" style="margin-top:14px"><button class="btn ghost" onclick="askCloseModal()">Cancel</button><button class="btn right" onclick="saveSign()">Sign</button></div>`);
  setupPad($("sfPad_read"));
}
async function saveSign(){
  const m=teamMember(signFor); if(inkLength("read")<.12) return toast(`${m.full_name} needs to sign in the box.`);
  const sig=signatureImage("read"), l=[...signPick];
  await guard(async()=>{
    must(await sb.rpc("sign_policies",{p_member:m.id,p_versions:l,p_signature:sig,p_statement:READ_TEXT}),"Saving signature");
    signPick=new Set(); await loadSignoffs(); closeModal(); render(); toast(`Signed. ${toSign(m.id).length||"None"} left to read.`);
  });
}

/* ---------- the record for one version, to print for CQC or an audit ---------- */
async function signRecord(vid){
  const l=await guard(async()=>must(await sb.from("policy_signoffs").select("*").eq("version_id",vid).order("signed_at"),"Opening record"),"Opening…"); if(!l) return;
  const v=findVersion(vid), p=policies.find(x=>x.id===v.policy_id), wait=v===p.cur&&!p.archived?activeStaff().filter(m=>!l.some(s=>s.member_id===m.id)):[], ok=s=>/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s||"");
  $("modalRoot").innerHTML=`<div class="modal-bg sf-view" onclick="if(event.target===this)closeModal()"><div class="modal">
    <div class="row sf-noprint" style="margin-bottom:16px"><button class="btn ghost" onclick="${signFor?"closeModal()":`policyDetail('${p.id}')`}">Back</button><button class="btn right" onclick="window.print()">Print or save as PDF</button></div>
    <img src="logo.png" alt="Prime Life Diagnostics" style="width:150px"><h3 style="font-size:22px;margin-top:12px">Staff sign-off record</h3>
    ${kv([["Policy",esc(p.title)],["Version",esc(v.version)],["Approved by",`${esc(v.approved_by)}, ${dt(v.approved_on)}`],["Next review",dt(v.review_on)],["Signed by",`${l.length} staff`],...(wait.length?[["Still to sign",esc(wait.map(m=>m.full_name).join(", "))]]:[])])}
    ${l.length?`<p class="small" style="margin:16px 0 4px">${esc(l[0].statement)}</p>`:""}
    ${l.map(s=>`<div class="sf-sig" style="break-inside:avoid">${ok(s.signature)?`<img src="${s.signature}" alt="Signature of ${esc(s.signed_name)}" style="max-height:90px;width:auto">`:""}<b>${esc(s.signed_name)}</b><div class="small muted">${stampTxt(s.signed_at)}</div></div>`).join("")||'<p style="margin-top:16px">Nobody has signed this version yet.</p>'}
    <p class="small muted" style="overflow-wrap:anywhere">Reference ${esc(v.id.slice(0,8).toUpperCase())}${v.file_sha256?` · File fingerprint (SHA-256) ${esc(v.file_sha256)}`:""}</p></div></div>`;
}

/* ---------- reviewed with no changes: same document, new review date, staff sign again ---------- */
function reviewedModal(id){
  const p=findPolicy(id), y=ukToday().slice(0,4), base=`${p.cur.version.replace(/ reviewed.*$/i,"").slice(0,6)} reviewed ${y}`;
  let ver=base,n=2; while(p.versions.some(v=>v.version.toLowerCase()===ver.toLowerCase()))ver=`${base}-${n++}`;
  modal(`<h3>Reviewed, no changes</h3><p class="small muted">${esc(p.title)}, version ${esc(p.cur.version)}</p><p>Use this when the policy has been checked and is still correct. It's saved as "${esc(ver)}" with a new review date, and staff will be asked to read and sign it again.</p>
   <form onsubmit="event.preventDefault();saveReviewed('${id}','${esc(ver)}')">${approvalFields(true)}<div class="row" style="margin-top:14px"><button type="button" class="btn ghost" onclick="askCloseModal()">Cancel</button><button class="btn right">Sign and save</button></div></form>`);
  $("plHow").value="screen"; $("plHow").closest(".field").classList.add("hidden");
  setupPad($("sfPad_pol"));
}
async function saveReviewed(id,ver){
  const p=findPolicy(id), c=p.cur, ap=readApproval(); if(!ap) return;
  await guard(async()=>{
    const path=`${uid()}-${safeName(c.file_name)}`; must(await sb.storage.from("clinic-policies").copy(c.storage_path,path),"Saving review");
    const f=must(await sb.from("clinic_policy_versions").select("file_sha256").eq("id",c.id).single(),"Saving review");
    must(await sb.rpc("add_policy_version",{p_policy:id,p_title:p.title,p_category:null,p_version:ver,p_file_name:c.file_name,p_path:path,p_size:c.size_bytes,p_sha:f.file_sha256,p_note:"Reviewed. No changes needed.",p_added_by:ap.by,p_approved_by:ap.by,p_approved_on:ap.on,p_review_on:ap.rev,p_method:ap.how,p_signature:ap.sig,p_statement:ap.text}),"Saving review");
    await loadPolicies(); closeModal(); render(); toast("Review saved. Staff will be asked to sign again.");
  });
}
