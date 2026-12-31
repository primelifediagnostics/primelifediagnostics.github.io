/* =====================================================================
   CLINIC: "Back up now" (staff only). Loaded before app.js.
   Copies every record and file into one password-protected zip that staff keep outside the portal.
   The outer zip is AES-256 encrypted and holds a single inner zip, so patient names in file names are hidden too.
   It opens with 7-Zip, without the portal. The password is never saved or sent anywhere.
   ===================================================================== */
const BACKUP_DAYS=7;
let lastBackup=null, backupKnown=false;      // when the last good backup was made
async function loadBackup(){const r=must(await sb.from("audit_log").select("at").eq("action","backup_made").eq("user_id",me.user_id).order("at",{ascending:false}).limit(1),"Checking backups");lastBackup=r.length?r[0].at:null;backupKnown=true}
const backupDue=()=>backupKnown&&(!lastBackup||Date.now()-Date.parse(lastBackup)>BACKUP_DAYS*864e5);
function backupCard(top){
  if(!backupKnown||backupDue()!==top) return "";
  return `<div class="card" style="margin-${top?"bottom":"top"}:16px${top?";border-left:4px solid var(--red)":""}"><div class="row" style="flex-wrap:wrap"><div style="flex:1;min-width:220px"><b>${top?"Backup due":"Backup"}</b><div class="small muted">${lastBackup?`Last backup: ${stampTxt(lastBackup)}.`:"No backup has been made yet."} Make one every week and keep it somewhere safe.</div></div><button class="btn ${top?"":"ghost "}right" onclick="backupModal()">Back up now</button></div></div>`;
}
function backupModal(){
  modal(`<h3>Back up the portal</h3><p>This saves a copy of every patient record, result, letter, booking, policy and certificate in one locked file.</p>
   <form onsubmit="event.preventDefault();makeBackup()"><div class="field"><label for="bkPw">Password for the backup</label><input class="inp" id="bkPw" type="password" autocomplete="new-password" maxlength="100"><p class="small muted" style="margin:6px 0 0">At least 12 characters. Use the same one each week and keep it in a safe place. <b>Without it, the backup can't be opened by anyone.</b></p></div>
   <div class="field"><label for="bkPw2">Type it again</label><input class="inp" id="bkPw2" type="password" autocomplete="new-password" maxlength="100"></div>
   <div class="row"><button type="button" class="btn ghost" onclick="askCloseModal()">Cancel</button><button class="btn right">Back up now</button></div></form>`);
}
function loadZip(){return window.zip?Promise.resolve():new Promise((ok,no)=>{const s=document.createElement("script");s.src="zip.min.js?v=1";s.onload=ok;s.onerror=()=>no(new Error("The backup tool didn't load. Please try again."));document.head.appendChild(s)})}
function toCsv(rows){
  if(!rows.length) return ""; const cols=[...new Set(rows.flatMap(Object.keys))];
  const cell=v=>{if(v==null)return"";let s=typeof v==="object"?JSON.stringify(v):String(v);if(/^data:image\//.test(s))s="(image: see the .json file)";if(typeof v==="string"&&/^[=+\-@\t\r]/.test(s))s="'"+s;return /[",\n\r]/.test(s)?`"${s.replace(/"/g,'""')}"`:s};
  return "\ufeff"+[cols.join(","),...rows.map(r=>cols.map(c=>cell(r[c])).join(","))].join("\r\n");
}
async function readTable(t){
  const out=[], step=1000;
  for(let i=0;;i+=step){let q=sb.from(t.name).select("*");for(const k of (t.pk||"").split(",").filter(Boolean))q=q.order(k);const r=must(await q.range(i,i+step-1),"Backing up "+t.name);out.push(...r);if(r.length<step)break}
  if(out.length<t.n) throw new Error(`Backup stopped: only ${out.length} of ${t.n} rows of ${t.name} could be read.`);
  return out;
}
async function makeBackup(){
  const pw=$("bkPw").value; if(pw.length<12) return toast("Please use a password of at least 12 characters."); if(pw!==$("bkPw2").value) return toast("The two passwords don't match.");
  let done=null;
  await guard(async()=>{
    await loadZip(); zip.configure({useWebWorkers:false});
    const all=must(await sb.rpc("backup_contents"),"Starting backup"), started=new Date().toISOString(), data={}, inner=new zip.ZipWriter(new zip.BlobWriter("application/zip"));
    const clean=s=>String(s||"").replace(/[^\p{L}\p{N} ._()-]+/gu,"_").trim().slice(0,90)||"file";
    for(const t of all.tables){busy(true,`Copying records: ${t.name.replace(/_/g," ")}…`);data[t.name]=await readTable(t);await inner.add(`Data/${t.name}.json`,new zip.TextReader(JSON.stringify(data[t.name],null,1)));if(data[t.name].length)await inner.add(`Spreadsheets/${t.name}.csv`,new zip.TextReader(toCsv(data[t.name])))}
    // friendly names: files are put under each patient or policy, and the list says where each one belongs
    const names={}, pats=Object.fromEntries((data.patients||[]).map(p=>[p.id,p])), pn=id=>{const p=db.patients.find(x=>x.id===id);return p?`${p.no} ${p.name}`:pats[id]?"Patient "+id.slice(0,8):"Other"};
    (data.documents||[]).forEach(d=>names["patient-files/"+d.storage_path]=`Patient files/${clean(pn(d.patient_id))}`);
    (data.clinic_policy_versions||[]).forEach(v=>{const p=(data.clinic_policies||[]).find(x=>x.id===v.policy_id);names["clinic-policies/"+v.storage_path]=`Policies/${clean(p&&p.title)}`});
    (data.training_records||[]).forEach(r=>{const m=(data.team_members||[]).find(x=>x.id===r.member_id);names["staff-training/"+r.storage_path]=`Staff training/${clean(m&&m.full_name)}`});
    const list=[]; let i=0;
    for(const f of all.files){
      busy(true,`Copying files: ${++i} of ${all.files.length}…`);
      const {data:b,error}=await sb.storage.from(f.bucket).download(f.path); if(error) throw new Error(`Backup stopped: a file couldn't be copied (${f.path}).`);
      if(f.size!=null&&b.size!==f.size) throw new Error(`Backup stopped: a file didn't copy fully (${f.path}).`);
      const to=`Files/${names[f.bucket+"/"+f.path]||"Other/"+clean(f.bucket)}/${String(i).padStart(4,"0")} ${clean(f.path.split("/").pop())}`;
      await inner.add(to,new zip.BlobReader(b),{level:0}); list.push({in_backup:to,bucket:f.bucket,original_path:f.path,bytes:b.size});
    }
    const rows=Object.values(data).reduce((a,r)=>a+r.length,0);
    await inner.add("File list.json",new zip.TextReader(JSON.stringify(list,null,1)));
    await inner.add("READ ME.txt",new zip.TextReader(`Prime Life Diagnostics: portal backup\r\nMade ${stampTxt(started)}\r\n\r\n${rows} records in ${all.tables.length} lists, and ${list.length} files.\r\n\r\nSpreadsheets: open these in Excel to read the records.\r\nFiles: lab reports, letters, policies and certificates.\r\nData and File list.json: exact copies, used to rebuild the portal.\r\n\r\nNot included: portal passwords. If the portal is ever rebuilt, patients and staff would set new ones.\r\n\r\nThis is confidential health information. Keep it locked, and delete old backups securely.\r\n`));
    const innerBlob=await inner.close();
    busy(true,"Locking the backup…");
    const outer=new zip.ZipWriter(new zip.BlobWriter("application/zip"),{password:pw,encryptionStrength:3,level:0}); await outer.add("Portal backup.zip",new zip.BlobReader(innerBlob)); const blob=await outer.close();
    busy(true,"Checking the backup…");      // open it again with the password and read every item back
    const r1=new zip.ZipReader(new zip.BlobReader(blob),{password:pw}), [e]=await r1.getEntries(); if(!e||!e.encrypted) throw new Error("Backup check failed. Please try again.");
    const back=await e.getData(new zip.BlobWriter()); if(back.size!==innerBlob.size) throw new Error("Backup check failed. Please try again.");
    const r2=new zip.ZipReader(new zip.BlobReader(back)), items=await r2.getEntries(); let files=0;
    for(const x of items){const b=await x.getData(new zip.BlobWriter(),{checkSignature:true});if(b.size!==x.uncompressedSize)throw new Error("Backup check failed. Please try again.");if(x.filename.startsWith("Files/"))files++}
    if(files!==all.files.length) throw new Error("Backup check failed. Please try again."); await r1.close(); await r2.close();
    done={name:`Prime Life backup ${ukToday()}.zip`,url:URL.createObjectURL(blob),size:blob.size,rows,files};
  },"Starting backup…");
  if(!done) return;
  modal(`<h3>Backup ready</h3><p>${done.rows.toLocaleString("en-GB")} records and ${done.files} files copied and checked (${sizeTxt(done.size)}).</p><p>Save it, then copy it somewhere away from this computer, such as a locked USB stick. Don't email it. Keep the last 4 and delete older ones.</p><p class="small muted">To open it, use the free 7-Zip app on a computer and enter the password.</p>
   <div class="row"><button class="btn ghost" onclick="closeModal()">Close</button><a class="btn right" id="bkSave" href="${done.url}" download="${esc(done.name)}" onclick="backupSaved(${done.rows},${done.files},${done.size})">Save backup</a></div>`);
}
async function backupSaved(rows,files,size){
  try{must(await sb.from("audit_log").insert({action:"backup_made",details:{records:rows,files,bytes:size},user_id:me.user_id}),"Recording backup");await loadBackup();if(page==="clinic-home"){const h=$("bkSave");render();if(h)h.textContent="Save again"}toast("Backup saved to your downloads.")}catch(e){console.error(e);toast("The backup was saved, but the date couldn't be recorded.")}
}
