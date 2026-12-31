/* =====================================================================
   CLINIC: staff members and their mandatory training (staff only)
   Loaded before app.js. The newest certificate for each person and course counts.
   Two weeks before one expires, the training-reminder function emails the staff member.
   Certificates are in the private "staff-training" bucket.
   ===================================================================== */
let training=null, trainLeavers=false, trainFile=null;      // null = not loaded yet
const TRAIN_WARN=14;
async function loadTraining(){
  const [t,m,r,s]=await Promise.all([sb.from("training_types").select("*").order("sort").order("name"),sb.from("team_members").select("*").order("full_name"),sb.from("training_records").select("*").is("removed_at",null),sb.from("training_reminders").select("record_id,sent_at,sent_to")]);
  const types=must(t,"Loading training"), recs=must(r,"Loading training"), sent=must(s,"Loading training");
  training={types,members:must(m,"Loading staff").map(x=>({...x,recs:recs.filter(c=>c.member_id===x.id).sort((a,b)=>b.completed_on.localeCompare(a.completed_on)||b.created_at.localeCompare(a.created_at)).map(c=>({...c,reminded:sent.find(q=>q.record_id===c.id&&q.sent_at)}))}))};
}
const trainType=id=>training.types.find(t=>t.id===id), teamMember=id=>training.members.find(m=>m.id===id);
function daysTo(iso){return Math.round((Date.parse(iso)-Date.parse(ukToday()))/864e5)}
function inWords(n){return n===0?"today":n===1?"tomorrow":n>0?(n%7===0?`in ${n/7} week${n===7?"":"s"}`:`in ${n} days`):n===-1?"yesterday":`${-n} days ago`}
// one line per course the person needs, or has a certificate for
function courseList(m){
  return training.types.filter(t=>m.required_training.includes(t.id)||m.recs.some(r=>r.type_id===t.id)).map(t=>{
    const r=m.recs.find(x=>x.type_id===t.id), need=m.required_training.includes(t.id), d=r&&r.expires_on?daysTo(r.expires_on):null;
    return {t,r,need,d,st:!r?"missing":d===null?"ok":d<0?"expired":d<=TRAIN_WARN?"soon":"ok"};
  });
}
function trainCount(m){const l=courseList(m).filter(c=>c.need),n=s=>l.filter(c=>c.st===s).length;return {all:l.length,ok:n("ok")+n("soon"),soon:n("soon"),bad:n("expired"),missing:n("missing")}}
function trainingDue(){return training?training.members.filter(m=>!m.left_at).reduce((a,m)=>{const c=trainCount(m);return a+c.soon+c.bad},0):0}

function cTraining(V){
  V.innerHTML=`<div class="top"><div><h1>Staff training</h1><p class="sub">Mandatory training certificates and expiry dates. Staff are emailed 2 weeks before one expires.</p></div><button class="btn" onclick="memberModal()">+ Add staff member</button></div><div id="trList"><p class="muted">Loading…</p></div>`;
  drawTraining();
  loadTraining().then(()=>{if(page==="training")drawTraining()}).catch(e=>{console.error("training",e);if($("trList")&&!training)$("trList").innerHTML=`<div class="card"><p style="margin:0 0 12px">The training records couldn't be loaded. Please check the internet connection.</p><button class="btn ghost" onclick="render()">Try again</button></div>`});
}
function drawTraining(){
  const box=$("trList"); if(!box||!training) return;
  const live=training.members.filter(m=>!m.left_at), gone=training.members.filter(m=>m.left_at), show=trainLeavers?gone:live;
  const act=live.flatMap(m=>courseList(m).filter(c=>c.need&&["expired","soon"].includes(c.st)).map(c=>({m,c}))).sort((a,b)=>a.c.d-b.c.d);
  box.innerHTML=`${act.length&&!trainLeavers?`<div class="card" style="margin-bottom:18px;border-left:4px solid var(--red)"><h3>Needs attention</h3>${act.map(({m,c})=>`<div class="doc-row"><div><b>${esc(m.full_name)}</b> · ${esc(c.t.name)}<div class="small" style="color:${c.st==="expired"?"var(--red)":"#a86a05"}">${c.st==="expired"?"Expired":"Expires"} ${inWords(c.d)} (${dt(c.r.expires_on)})${c.r.reminded?` · Reminder emailed ${dt(c.r.reminded.sent_at)}`:""}</div></div><button class="btn ghost right" onclick="certModal('${m.id}','${c.t.id}')">Add new certificate</button></div>`).join("")}</div>`:""}
   ${gone.length||trainLeavers?`<div class="filters" style="margin-bottom:16px"><button class="${trainLeavers?"":"on"}" onclick="trainLeavers=false;drawTraining()">Current staff (${live.length})</button><button class="${trainLeavers?"on":""}" onclick="trainLeavers=true;drawTraining()">Left (${gone.length})</button></div>`:""}
   <div class="card">${show.map(memberRow).join("")||`<p class="muted" style="margin:0">${trainLeavers?"Nobody here.":"No staff added yet. Add each person with their email address, then upload their certificates."}</p>`}</div>`;
}
function memberRow(m){
  const c=trainCount(m), chip=m.left_at?'<span class="chip grey">Left</span>':c.bad?`<span class="chip red">${c.bad} expired</span>`:c.soon?`<span class="chip amber">${c.soon} expiring soon</span>`:c.missing?`<span class="chip amber">${c.missing} to upload</span>`:'<span class="chip green">Up to date</span>';
  return `<div class="doc-row"><div class="file-ic" style="background:var(--sky-soft);color:var(--ink)">${esc(initials(m.full_name))}</div><div><b>${esc(m.full_name)}</b> ${chip}<div class="small muted">${m.job_title?esc(m.job_title)+" · ":""}${esc(m.email)} · ${c.ok} of ${c.all} in date</div></div><button class="btn right" onclick="memberDetail('${m.id}')">Open</button></div>`;
}
function memberDetail(id){
  const m=teamMember(id), chip={ok:'<span class="chip green">In date</span>',soon:'<span class="chip amber">Expiring soon</span>',expired:'<span class="chip red">Expired</span>',missing:'<span class="chip grey">Not uploaded</span>'};
  modal(`<h3>${esc(m.full_name)}</h3><p class="small muted">${m.job_title?esc(m.job_title)+" · ":""}${esc(m.email)}</p>
   ${courseList(m).map(c=>`<div class="doc-row"><div><b>${esc(c.t.name)}</b> ${chip[c.st]}<div class="small muted">${c.r?`Completed ${dt(c.r.completed_on)} · ${c.r.expires_on?`${c.d<0?"Expired":"Expires"} ${dt(c.r.expires_on)}`:"Doesn't expire"}${c.r.reminded?`<br>Reminder emailed ${dt(c.r.reminded.sent_at)}`:""}`:"No certificate yet"}</div></div>
     <div class="row right" style="flex-wrap:wrap">${c.r?`<button class="btn ghost" onclick="certHistory('${m.id}','${c.t.id}')">View</button>`:""}${m.left_at?"":`<button class="btn ghost" onclick="certModal('${m.id}','${c.t.id}')">${c.r?"Renew":"Upload"}</button>`}</div></div>`).join("")||'<p class="muted">No training chosen for this person yet. Use Edit details to choose it.</p>'}
   <div class="row" style="margin-top:18px;flex-wrap:wrap"><button class="btn ghost" onclick="closeModal()">Close</button>${m.left_at?`<button class="btn right" onclick="memberLeft('${id}',false)">Back to current staff</button>`:`<button class="btn ghost" onclick="memberModal('${id}')">Edit details</button><button class="btn ghost" onclick="memberLeft('${id}',true)">Has left</button><button class="btn right" onclick="certModal('${id}')">+ Add certificate</button>`}</div>`);
}

/* ---------- add or edit a staff member ---------- */
function memberModal(id){
  const m=id?teamMember(id):null, on=t=>m?m.required_training.includes(t.id):!/level 3/i.test(t.name);
  if(!training) return toast("Still loading. Please try again in a moment.");
  modal(`<h3>${m?"Edit details":"Add staff member"}</h3><form onsubmit="event.preventDefault();saveMember('${id||""}')">
   <div class="field"><label for="tmName">Full name</label><input class="inp" id="tmName" maxlength="160" value="${m?esc(m.full_name):""}"></div>
   <div class="field"><label for="tmJob">Role</label><input class="inp" id="tmJob" maxlength="120" value="${m?esc(m.job_title||""):""}" placeholder="e.g. Phlebotomist"></div>
   <div class="field"><label for="tmEmail">Email for training reminders</label><input class="inp" id="tmEmail" type="email" maxlength="200" autocapitalize="none" value="${m?esc(m.email):""}"></div>
   <p class="small" style="margin:0 0 10px"><b>Training this person needs</b></p><div id="tmTypes">${training.types.map(t=>`<label class="sf-tick"><input type="checkbox" class="tmT" value="${t.id}" ${on(t)?"checked":""}><span>${esc(t.name)}</span></label>`).join("")}</div>
   <div class="row" style="margin-bottom:14px"><input class="inp" id="tmNew" maxlength="120" placeholder="Add another type of training" aria-label="Add another type of training"><button type="button" class="btn ghost" onclick="addTrainType()">Add</button></div>
   <div class="row"><button type="button" class="btn ghost" onclick="askCloseModal()">Cancel</button><button class="btn right">Save</button></div></form>`);
}
async function addTrainType(){
  const n=$("tmNew").value.trim().replace(/\s+/g," "); if(!n) return toast("Please type the name of the training.");
  if(training.types.some(t=>t.name.toLowerCase()===n.toLowerCase())) return toast("That training is already in the list.");
  await guard(async()=>{const t=must(await sb.from("training_types").insert({name:n}).select("*").single(),"Adding training"); training.types.push(t);
    $("tmTypes").insertAdjacentHTML("beforeend",`<label class="sf-tick"><input type="checkbox" class="tmT" value="${t.id}" checked><span>${esc(t.name)}</span></label>`); $("tmNew").value=$("tmNew").defaultValue});
}
async function saveMember(id){
  const v={full_name:$("tmName").value.trim().replace(/\s+/g," "),job_title:$("tmJob").value.trim()||null,email:$("tmEmail").value.trim().toLowerCase(),required_training:[...document.querySelectorAll(".tmT:checked")].map(c=>c.value)};
  if(v.full_name.length<3) return toast("Please enter their full name.");
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) return toast("Please enter a valid email address.");
  if(training.members.some(m=>m.id!==id&&!m.left_at&&m.email===v.email)) return toast("Another staff member already uses that email address.");
  if(!v.required_training.length) return toast("Please tick at least one type of training.");
  await guard(async()=>{const q=id?sb.from("team_members").update(v).eq("id",id):sb.from("team_members").insert(v); const r=must(await q.select("id").single(),"Saving staff member");
    await loadTraining(); trainLeavers=false; closeModal(); render(); toast("Saved."); if(!id) memberDetail(r.id)});
}
async function memberLeft(id,left){
  const m=teamMember(id);
  if(left&&!await confirmBox(`Mark ${m.full_name} as having left? Their reminder emails stop. Their training records are kept.`)) return;
  if(!left&&training.members.some(x=>x.id!==id&&!x.left_at&&x.email===m.email)) return toast("Another staff member now uses that email address.");
  await guard(async()=>{must(await sb.from("team_members").update({left_at:left?new Date().toISOString():null}).eq("id",id),"Couldn't save"); await loadTraining(); closeModal(); trainLeavers=false; render(); toast(left?"Moved to Left.":"Back in current staff.")});
}

/* ---------- certificates ---------- */
function certModal(mid,tid){
  const m=teamMember(mid), t=ukToday(); trainFile=null;
  modal(`<h3>Add certificate</h3><p class="small muted">${esc(m.full_name)} · ${esc(m.email)}</p><form onsubmit="event.preventDefault();saveCert('${mid}')">
   <div class="field"><label for="ctType">Training</label><select class="inp" id="ctType"><option value="">Choose training…</option>${training.types.map(x=>`<option value="${x.id}" ${x.id===tid?"selected":""}>${esc(x.name)}</option>`).join("")}</select></div>
   <div class="field"><label>Certificate (PDF or photo)</label><div class="letter-drop" style="padding:14px"><p id="ctFile" class="small muted" style="margin:0 0 8px;overflow-wrap:anywhere">No file chosen</p><label class="btn navy">Choose file<input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" hidden onchange="pickCert(this.files[0]);this.value=''"></label></div></div>
   <div class="field"><label for="ctOn">Date completed</label><input class="inp" id="ctOn" type="date" max="${t}"></div>
   <div class="field"><label for="ctExp">Expiry date</label><input class="inp" id="ctExp" type="date"></div>
   <label class="sf-tick"><input type="checkbox" id="ctNo" onchange="$('ctExp').disabled=this.checked;if(this.checked)$('ctExp').value=''"><span>This training doesn't expire</span></label>
   <div class="field"><label for="ctBy">Added by</label><select class="inp" id="ctBy">${authorOptions()}</select></div>
   <div class="row"><button type="button" class="btn ghost" onclick="askCloseModal()">Cancel</button><button class="btn right">Save</button></div></form>`);
}
function pickCert(f){
  if(!f) return;
  if(!/\.(pdf|jpe?g|png)$/i.test(f.name)) return toast("Please choose a PDF, JPG or PNG file.");
  if(f.size>10*1048576) return toast("That file is over 10 MB. Please choose a smaller one.");
  if(!f.size) return toast("That file is empty.");
  trainFile=f; $("ctFile").textContent=`${f.name} · ${sizeTxt(f.size)}`;
}
async function saveCert(mid){
  const m=teamMember(mid), type=$("ctType").value, on=$("ctOn").value, exp=$("ctExp").value, none=$("ctNo").checked, by=$("ctBy").value;
  if(!type) return toast("Please choose the training.");
  if(!trainFile) return toast("Please choose the certificate.");
  if(!on||on>ukToday()) return toast("Please enter the date completed. It can't be in the future.");
  if(!none&&!exp) return toast("Please enter the expiry date, or tick that it doesn't expire.");
  if(!none&&exp<=on) return toast("The expiry date must be after the date completed.");
  if(!by) return toast("Please choose who is adding this.");
  const cur=m.recs.find(r=>r.type_id===type); if(cur&&cur.completed_on>on) return toast(`There's already a newer certificate for this, completed ${dt(cur.completed_on)}.`);
  const f=trainFile, mime=/\.pdf$/i.test(f.name)?"application/pdf":/\.png$/i.test(f.name)?"image/png":"image/jpeg";
  await guard(async()=>{
    const path=`${mid}/${uid()}-${safeName(f.name)}`;
    must(await sb.storage.from("staff-training").upload(path,f,{contentType:mime,upsert:false}),"Uploading "+f.name);
    must(await sb.from("training_records").insert({member_id:mid,type_id:type,completed_on:on,expires_on:none?null:exp,file_name:f.name.slice(-200),storage_path:path,size_bytes:f.size,added_by:by}),"Saving certificate");
    trainFile=null; await loadTraining(); render(); memberDetail(mid); toast("Certificate saved.");
  },"Uploading…");
}
function certHistory(mid,tid){
  const m=teamMember(mid), l=m.recs.filter(r=>r.type_id===tid);
  modal(`<h3>${esc(trainType(tid).name)}</h3><p class="small muted">${esc(m.full_name)}</p>${l.map((r,i)=>`<div class="doc-row">${fileIcon(r.file_name)}<div><b>${i?"Earlier certificate":"Current certificate"}</b><div class="small muted">Completed ${dt(r.completed_on)} · ${r.expires_on?"Expiry "+dt(r.expires_on):"Doesn't expire"}<br>Added by ${esc(r.added_by)}, ${stampTxt(r.created_at)}</div></div><div class="row right" style="flex-wrap:wrap"><button class="btn ghost" onclick="openCert('${mid}','${r.id}')">Open</button><button class="btn ghost" style="color:var(--red)" onclick="removeCert('${mid}','${r.id}')">Remove</button></div></div>`).join("")}
   <div class="row" style="margin-top:18px"><button class="btn ghost" onclick="memberDetail('${mid}')">Back</button></div>`);
}
function openCert(mid,rid){const r=teamMember(mid).recs.find(x=>x.id===rid);openViewer(regFile({name:r.file_name,size:r.size_bytes||0,path:r.storage_path,bucket:"staff-training"}))}
async function removeCert(mid,rid){
  if(!await confirmBox("Remove this certificate? Use this if it was added by mistake. It will no longer count or send reminders.")) return;
  await guard(async()=>{const r=must(await sb.from("training_records").update({removed_at:new Date().toISOString()}).eq("id",rid).select("id"),"Couldn't remove"); await loadTraining(); render(); memberDetail(mid); toast(r.length?"Certificate removed.":"This was already removed.")});
}
