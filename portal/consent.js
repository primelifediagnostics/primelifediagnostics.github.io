/* =====================================================================
   CLINIC: consent forms the patient reads and signs on the clinic's iPad (staff only)
   Loaded before app.js. A signed form can't be edited: the exact wording, answers and signature are
   stored together. To change a form's wording, edit it here and raise its version.
   ===================================================================== */
const CONSENT_FORMS=[{
  key:"premarital_hiv", version:"1.3", title:"Premarital bloods/HIV", subtitle:"Pre-marital and preconception infectious disease screening",
  tests:["HIV-1 and HIV-2","Syphilis","Hepatitis B","Hepatitis C"],
  staffChecks:[
    "I have checked the patient's identity",
    "I have spoken to the patient alone, without a partner or family member",
    "The patient has capacity and is choosing these tests freely, with no sign of pressure",
    "We have discussed recent risk and window periods (45 days for HIV, about 12 weeks for syphilis and hepatitis B and C). If HIV exposure was in the last 72 hours, I have advised urgent assessment for PEP"
  ],
  intro:["Thank you for choosing Prime Life Diagnostics.","The purpose of this screening is to assess for selected infections that may have implications for your health, your partner's health and future pregnancy planning."],
  important:"It is your choice whether to have these tests. You can say no, or change your mind at any time before your sample is tested. If you may have been exposed to HIV in the last 72 hours, tell us now, because medicine to help prevent it must be started quickly.",
  gpNotice:"Before you decide: you must be registered with a GP, and we can only do these tests if you agree that we may contact your GP if needed. We ask for this in section 6.",
  sections:[
    {h:"1. Tests being undertaken",lead:"Your requested screening may include:",list:["HIV-1 and HIV-2 (fourth-generation antigen/antibody test).","Syphilis serology.","Hepatitis B surface antigen.","Hepatitis C antibody, with further testing if indicated."],after:"Additional tests may be recommended depending on your clinical history and individual circumstances.",showTests:true},
    {h:"2. Understanding your results",lead:"I understand that:",list:["A negative result does not necessarily exclude a recent infection because some infections have a diagnostic window period.","Further testing may be required if a recent exposure has occurred.","An initially reactive or abnormal screening result does not necessarily confirm an infection.","Confirmatory testing may be required before a diagnosis can be established.","A positive result may require specialist assessment, treatment and further investigations."]},
    {h:"3. Confidentiality and sharing of results",lead:"Prime Life Diagnostics treats patient information as confidential. I understand that:",list:["My results will be communicated to me using an agreed confidential method.","If a positive, reactive or clinically significant result is identified, Prime Life will discuss the findings and appropriate next steps with me.","Prime Life may contact my GP if needed and share relevant results with them for continuity of care. My explicit consent for this is required before testing and is given in section 6.","My explicit consent will be sought before sharing HIV or STI results with other healthcare professionals outside Prime Life, where required by applicable confidentiality guidance.","Information may be disclosed without my consent where there is a legal requirement or where disclosure is justified in the public interest to prevent serious harm.","Relevant statutory public-health reporting requirements will be fulfilled where applicable."],contact:true},
    {h:"4. Follow-up and onward referral",list:["I understand that if an abnormal or positive result is identified, Prime Life may recommend confirmatory testing, further clinical assessment or referral to an appropriate NHS specialist or sexual health service.","I understand that screening alone does not constitute a complete assessment of my fertility or reproductive health."]}
  ],
  phone:"Best private phone number to reach me",
  voicemail:"May we leave a voicemail asking you to call us? We will not mention the tests.",
  consent:{h:"5. Consent to testing",lead:"I confirm that:",list:["The purpose and limitations of the tests have been explained.","I have had the opportunity to ask questions.","I understand the potential implications of the results.","I voluntarily consent to the requested investigations."],ask:"Do you consent to these tests?",yes:"Yes, I consent",no:"No, I do not consent"},
  gp:{h:"6. Consent to contact my GP and share results",lead:"We need your explicit consent for this before we can do these tests. Please select one:",
    yes:"I explicitly consent to Prime Life Diagnostics contacting my registered GP if needed, and sharing positive, reactive or clinically significant HIV, STI and other relevant results with them for continuity of care.",
    no:"I do not consent to Prime Life Diagnostics contacting my GP. I understand that Prime Life cannot do these tests without this consent."}
}];
const CONSENT_LIST_COLS="signed_consents(id,form_key,form_title,form_version,signed_name,taken_by,signed_at,outcome,answers,withdrawn_at,withdrawn_by_name,withdrawn_reason)";   // the signature is only loaded when a form is opened
const TEST_WORDS={"HIV-1 and HIV-2":/\bhiv\b/i,"Syphilis":/syphilis|treponema|\brpr\b|\bvdrl\b|\btpha\b/i,"Hepatitis B":/hep(?:atitis)?\.? ?b\b|\bhbs/i,"Hepatitis C":/hep(?:atitis)?\.? ?c\b|\bhcv\b/i};
// tests the patient has refused, or withdrawn consent for. The newest form that covers a test decides.
function refusedTests(p){return Object.keys(TEST_WORDS).filter(t=>{const c=p.signedForms.find(c=>(c.answers.tests||[]).includes(t));return c&&(c.outcome==="declined"||c.withdrawn_at)})}
function refusedIn(p,text){const pre=/pre-?\s?marital|pre-?\s?marriage/i.test(text);return refusedTests(p).filter(t=>pre||TEST_WORDS[t].test(text))}
function refusedBanner(p){const l=refusedTests(p);return l.length?`<div class="card" role="alert" style="margin-bottom:18px;border-left:4px solid var(--red);background:var(--red-soft)"><b style="color:#a12f2f">No consent. Do not test for: ${esc(l.join(", "))}</b><div class="small">The patient declined or withdrew consent. If they change their mind, complete a new consent form first.</div><button class="btn" style="margin-top:12px" onclick="chooseFormModal('${p.id}')">Patient changed their mind: new consent form</button></div>`:""}
/* ---------- before releasing HIV, hepatitis or syphilis results (the database applies the same rule, report_has_sti) ---------- */
const STI_RE=/\bhiv|hepatitis|\bhep\.? ?[abc]\b|\bhb[se]ag|\bhbv|\bhcv|anti-?hb[cs]|syphilis|treponem|\brpr\b|\bvdrl\b|\btp[hp]a\b|pre-?\s?(marital|marriage)/i;
function hasSti(p,r){return STI_RE.test(r.title)||r.markers.some(m=>STI_RE.test(`${m.section||""} ${m.name}`))||p.samples.some(s=>s.reportId===r.id&&STI_RE.test(s.tests))||p.signedForms.some(c=>c.outcome==="consented"&&Date.now()-new Date(c.signed_at)<90*864e5)}
// results that read as reactive. Hepatitis B surface antibody is left out: a positive there means immunity.
function reactiveMarkers(r){return r.markers.filter(m=>STI_RE.test(m.name)&&!/surface antibod|anti-?hbs|immun/i.test(m.name)&&/reactive|positive|detected|equivocal|indeterminate/i.test(m.text||"")&&!/\b(non|not|no|un)[\s-]*(reactive|positive|detected)|undetected|nonreactive/i.test(m.text||""))}
function stiCheckHtml(p,r){
  if(!hasSti(p,r)) return "";
  const o=(v,t)=>`<label class="sf-tick"><input type="radio" name="stiOk" value="${v}" ${ctx.draftSti===v?"checked":""}><span>${t}</span></label>`;
  return `<div style="margin-top:18px;border-left:4px solid var(--red);background:var(--red-soft);border-radius:12px;padding:14px 18px"><b style="color:#a12f2f">HIV, hepatitis or syphilis: confirm before release</b><p class="small" style="margin:4px 0 12px">Reactive results must be explained by a clinician before the patient can see them. Check the lab PDF, then choose one:</p>${o("none_reactive","There are no reactive, positive or unclear HIV, hepatitis or syphilis results in this report")}${o("spoken","A result is reactive, positive or unclear, and a clinician <b>has already spoken to the patient</b> about it")}</div>`;
}
function stiProblem(p,r){   // what stops this report being released, if anything
  if(!hasSti(p,r)) return ""; const v=document.querySelector('input[name="stiOk"]:checked')?.value, l=reactiveMarkers(r);
  if(!v) return "Please confirm the HIV, hepatitis and syphilis check before releasing.";
  return v==="none_reactive"&&l.length?`${l.map(m=>m.name).join(", ")} looks reactive or unclear. Speak to the patient first, then choose the second option.`:"";
}
let signing=null;      // the form being signed right now; while set, Back can't show the record underneath

function signedFormsCard(p){
  const row=c=>`<div class="doc-row"><div><b>${esc(c.form_title)}</b> ${c.outcome==="declined"?'<span class="chip red">Declined</span>':c.withdrawn_at?'<span class="chip red">Withdrawn</span>':'<span class="chip green">Signed</span>'}<div class="small muted">${c.outcome==="declined"?"Declined by patient":"Signed by "+esc(c.signed_name)}, ${stampTxt(c.signed_at)} · Taken by ${esc(c.taken_by)}<br>Tests: ${esc((c.answers.tests||[]).join(", "))}${c.outcome==="declined"?(c.answers.reason==="gp"?" · Reason: did not consent to GP contact":""):` · Consent to contact GP: <b>Yes</b>`}</div></div><button class="btn ghost right" onclick="openSignedForm('${c.id}')">Open</button></div>`;
  return `<div class="card" style="margin-top:18px">${cardHead("Signed consent forms",`<button class="btn right" onclick="chooseFormModal('${p.id}')">+ New consent form</button>`,"For the patient to read and sign on the iPad. Staff only.")}${p.signedForms.length?p.signedForms.map(row).join(""):'<p class="muted" style="margin:0">No signed forms yet.</p>'}</div>`;
}
function ageOn(iso){const [y,m,d]=iso.split("-").map(Number),[ty,tm,td]=ukToday().split("-").map(Number);return ty-y-((tm<m||(tm===m&&td<d))?1:0)}

/* ---------- step 1: staff choose the form and complete their checks ---------- */
function chooseFormModal(pid,key){
  const p=db.patients.find(x=>x.id===pid);
  if(!p.dobIso) return toast("Add the patient's date of birth first (Edit details).");
  if(ageOn(p.dobIso)<18) return toast("This form is for adults. Please speak to the clinical lead before testing anyone under 18.");
  const f=CONSENT_FORMS.find(x=>x.key===key)||CONSENT_FORMS[0];
  modal(`<h3>New consent form</h3><p class="small muted">${esc(p.name)} · ${esc(p.no)} · DOB ${esc(p.dob)}</p>
   <form onsubmit="event.preventDefault();startSigning('${pid}')">
   <div class="field"><label for="sfForm">Form</label><select class="inp" id="sfForm" onchange="chooseFormModal('${pid}',this.value)">${CONSENT_FORMS.map(x=>`<option value="${x.key}" ${x===f?"selected":""}>${esc(x.title)}</option>`).join("")}</select></div>
   <div class="field"><label for="sfBy">Consent taken by</label><select class="inp" id="sfBy" required>${authorOptions()}</select></div>
   <p class="small" style="margin:0 0 10px"><b>Tests requested</b></p>
   ${f.tests.map(t=>`<label class="sf-tick"><input type="checkbox" class="sfTest" value="${esc(t)}"><span>${esc(t)}</span></label>`).join("")}
   <p class="small" style="margin:16px 0 10px"><b>Before you hand over the iPad</b></p>
   ${f.staffChecks.map(t=>`<label class="sf-tick"><input type="checkbox" class="sfCheck" required><span>${esc(t)}</span></label>`).join("")}
   <div class="row" style="margin-top:14px"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right">Show form to patient</button></div></form>`);
}

/* ---------- step 2: the patient reads, answers and signs (covers the whole screen) ---------- */
function sectionHtml(x){return `${x.lead?`<p>${esc(x.lead)}</p>`:""}<ul>${x.list.map(t=>`<li>${esc(t)}</li>`).join("")}</ul>${x.after?`<p>${esc(x.after)}</p>`:""}`}
function padHtml(k){return `<div class="field"><div class="row"><label id="sfPadL_${k}" style="margin:0">Patient signature: sign here with your finger</label><button class="btn ghost right" onclick="clearPad('${k}')">Clear</button></div><canvas class="sf-pad" id="sfPad_${k}" data-k="${k}" aria-labelledby="sfPadL_${k}"></canvas></div><p class="sf-who">Date: ${dt(ukToday())}</p>`}
function startSigning(pid){
  const p=db.patients.find(x=>x.id===pid), f=CONSENT_FORMS.find(x=>x.key===$("sfForm").value), by=$("sfBy").value, tests=[...document.querySelectorAll(".sfTest:checked")].map(c=>c.value);
  if(!tests.length) return toast("Please tick the tests the patient has asked for.");
  if(!by||[...document.querySelectorAll(".sfCheck")].some(c=>!c.checked)) return toast("Please complete every check first.");
  closeModal();
  signing={id:uid(),noId:uid(),pid,form:f,by,tests,pads:{main:[],gp:[]},done:false};
  $("signRoot").innerHTML=`<div class="sf-page" role="dialog" aria-modal="true" aria-label="${esc(f.title)}"><div class="sf-in">
    <div class="sf-head"><img src="logo.png" alt="Prime Life Diagnostics"><button class="btn ghost right" onclick="askDecline()">I don't want these tests</button></div>
    <h1>${esc(f.title)}</h1><p class="sf-sub">${esc(f.subtitle)}</p>
    ${f.intro.map(t=>`<p>${esc(t)}</p>`).join("")}<p class="sf-note">${esc(f.important)}</p><p class="sf-note"><b>${esc(f.gpNotice)}</b></p>
    ${f.sections.map(x=>`<h2>${esc(x.h)}</h2>${sectionHtml(x)}${x.showTests?`<p class="sf-note"><b>Tests requested for you:</b> ${esc(tests.join(", "))}</p>`:""}${x.contact?`<p><b>Agreed way to contact me</b></p>
      <div class="field"><label for="sfPhone">${esc(f.phone)}</label><input class="inp" id="sfPhone" type="tel" maxlength="40" autocomplete="off" value="${esc(p.phone)}"></div>
      <fieldset class="sf-q"><legend>${esc(f.voicemail)}</legend>${["Yes","No"].map(v=>`<label><input type="radio" name="sfVm" value="${v}"><span>${v}</span></label>`).join("")}</fieldset>`:""}`).join("")}
    <h2>${esc(f.consent.h)}</h2>${sectionHtml(f.consent)}
    <fieldset class="sf-q"><legend>${esc(f.consent.ask)}</legend>${["yes","no"].map(v=>`<label><input type="radio" name="sfOk" value="${v}" ${v==="no"?'onchange="askDecline()"':""}><span>${esc(f.consent[v])}</span></label>`).join("")}</fieldset>
    <div class="field"><label for="sfName">Patient name</label><input class="inp" id="sfName" maxlength="160" autocomplete="off" autocapitalize="words" spellcheck="false" placeholder="Type your full name"></div>
    <p class="sf-who">Date of birth: ${esc(p.dob)}</p>${padHtml("main")}
    <h2>${esc(f.gp.h)}</h2><p>${esc(f.gp.lead)}</p>
    ${["yes","no"].map(v=>`<label class="sf-tick sf-agree"><input type="radio" name="sfGp" value="${v}" ${v==="no"?`onchange="askDecline('gp')"`:""}><span>${esc(f.gp[v])}</span></label>`).join("")}
    <div class="field"><label for="sfGpName">GP name</label><input class="inp" id="sfGpName" maxlength="200" autocomplete="off" placeholder="Your GP practice or doctor"></div>
    <div class="field"><label for="sfGpStreet">GP address: building and street</label><input class="inp" id="sfGpStreet" maxlength="160" autocomplete="off"></div>
    <div class="sf-two"><div class="field"><label for="sfGpTown">Town or city</label><input class="inp" id="sfGpTown" maxlength="80" autocomplete="off"></div>
     <div class="field"><label for="sfGpPc">Postcode</label><input class="inp" id="sfGpPc" maxlength="10" autocomplete="off" autocapitalize="characters" spellcheck="false" style="text-transform:uppercase"></div></div>
    <div class="field"><label for="sfGpContact">GP contact number</label><input class="inp" id="sfGpContact" type="tel" maxlength="40" autocomplete="off"></div>
    ${padHtml("gp")}
    <p id="sfErr" class="sf-err" role="alert"></p>
    <button class="btn block" id="sfDone" onclick="finishSigning()">Sign and finish</button>
  </div></div>`;
  $("signRoot").classList.remove("hidden"); document.body.classList.add("signing"); document.querySelectorAll(".sf-pad").forEach(setupPad);
  $("signRoot").oninput=$("signRoot").onchange=countLeft; countLeft();
}
/* signature pad: strokes are kept as fractions of the pad so turning the iPad doesn't lose them */
const PAD_RATIO=.32;
let modalPads=null;   // signatures in an ordinary pop-up, such as approving a policy
const padStore=()=>signing?signing.pads:modalPads;
function setupPad(c){
  const k=c.dataset.k; let cur=null, active=null;
  const at=e=>{const r=c.getBoundingClientRect();return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height]};
  c.onpointerdown=e=>{if(active!==null)return;e.preventDefault();active=e.pointerId;try{c.setPointerCapture(e.pointerId)}catch(x){}if(document.activeElement)document.activeElement.blur();cur=[at(e)];padStore()[k].push(cur);if($("sfErr"))$("sfErr").textContent="";drawPad(c)};
  c.onpointermove=e=>{if(e.pointerId!==active||!cur)return;e.preventDefault();(e.getCoalescedEvents&&e.getCoalescedEvents().length?e.getCoalescedEvents():[e]).forEach(x=>cur.push(at(x)));drawPad(c)};
  c.onpointerup=c.onpointercancel=e=>{if(e.pointerId===active){cur=null;active=null;countLeft()}};
  c.addEventListener("touchmove",e=>e.preventDefault(),{passive:false});   // stops the page scrolling while signing
  drawPad(c);
}
function paintStrokes(c,k,w,h){
  c.width=w;c.height=h;const g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,w,h);g.strokeStyle=g.fillStyle="#14203f";g.lineWidth=w/260;g.lineCap=g.lineJoin="round";
  padStore()[k].forEach(s=>{g.beginPath();if(s.length===1){g.arc(s[0][0]*w,s[0][1]*h,w/400,0,7);g.fill();return}s.forEach(([x,y],i)=>i?g.lineTo(x*w,y*h):g.moveTo(x*w,y*h));g.stroke()});
}
function drawPad(c){if(!c||!padStore()||!c.clientWidth)return;const w=c.clientWidth,d=Math.min(window.devicePixelRatio||1,2);paintStrokes(c,c.dataset.k,Math.round(w*d),Math.round(w*PAD_RATIO*d))}
addEventListener("resize",()=>{if(padStore())document.querySelectorAll(".sf-pad").forEach(drawPad)});
function clearPad(k){if(padStore()){padStore()[k]=[];drawPad($("sfPad_"+k));countLeft()}}
function inkLength(k){let n=0;padStore()[k].forEach(s=>{for(let i=1;i<s.length;i++)n+=Math.hypot(s[i][0]-s[i-1][0],(s[i][1]-s[i-1][1])*PAD_RATIO)});return n}
function signatureImage(k){const c=document.createElement("canvas");paintStrokes(c,k,800,Math.round(800*PAD_RATIO));return c.toDataURL("image/png")}

const sfVal=id=>$(id).value.trim().replace(/\s+/g," "), sfPick=n=>document.querySelector(`input[name="${n}"]:checked`)?.value;
// a GP is required, so "none", "n/a", "not registered" and similar don't count
const realGp=v=>v.length>=3&&/[a-z0-9]{2}/i.test(v)&&!/^(none|nil|null|nope|unknown|not (known|sure|registered|applicable)|n\W*a\W*|(i )?(have |do(n.?t| not) have |haven.?t got )?(no|a|any)? ?(gp|doctor|surgery)|no|don.?t know)\b[\s.]*(yet|at the moment|registered)?[\s.]*$/i.test(v);
function ukPostcode(v){const c=v.toUpperCase().replace(/\s+/g,"");return /^[A-Z]{1,2}[0-9][A-Z0-9]?[0-9][A-Z]{2}$/.test(c)?c.slice(0,-3)+" "+c.slice(-3):""}
// everything still to do, in the order it appears: [message, field]. The form can't be saved until this is empty.
function stillToDo(){
  const l=[], need=(ok,t,sel)=>{if(!ok)l.push([t,sel])};
  need(sfVal("sfPhone").replace(/\D/g,"").length>=10,"Please enter a private phone number we can reach you on.","#sfPhone");
  need(sfPick("sfVm"),"Please choose Yes or No for voicemail.",'input[name="sfVm"]');
  need(sfPick("sfOk")==="yes","Please choose whether you consent to these tests.",'input[name="sfOk"]');
  need(sfVal("sfName").length>=3,"Please type your full name.","#sfName");
  need(inkLength("main")>=.12,"Please sign in section 5.","#sfPad_main");
  need(sfPick("sfGp")==="yes","Please choose whether you consent to us contacting your GP.",'input[name="sfGp"]');
  need(realGp(sfVal("sfGpName")),"Please enter the name of the GP you are registered with. We cannot do these tests without it.","#sfGpName");
  need(realGp(sfVal("sfGpStreet")),"Please enter the building and street of your GP.","#sfGpStreet");
  need(realGp(sfVal("sfGpTown")),"Please enter your GP's town or city.","#sfGpTown");
  need(ukPostcode(sfVal("sfGpPc")),"Please enter your GP's full postcode, such as DN11 8JN.","#sfGpPc");
  need(sfVal("sfGpContact").replace(/\D/g,"").length>=10,"Please enter your GP's contact number, including the area code.","#sfGpContact");
  need(inkLength("gp")>=.12,"Please sign in section 6.","#sfPad_gp");
  return l;
}
function countLeft(){const b=$("sfDone");if(!b||!signing)return;const n=stillToDo().length;b.classList.toggle("sf-wait",n>0);b.textContent=n?`Complete every field to finish (${n} left)`:"Sign and finish"}
function consentRow(s,o){   // the wording is saved with the answers, so a later change to the form can't alter what was agreed or refused
  const p=db.patients.find(x=>x.id===s.pid),f=s.form;
  return {id:s.id,patient_id:s.pid,form_key:f.key,form_title:f.title,form_version:f.version,content:{...f,patient:{name:p.name,dob:p.dob,no:p.no}},taken_by:s.by,...o};
}
async function saveConsentRow(row){const {error}=await sb.from("signed_consents").insert(row); if(error&&error.code!=="23505") throw error}   // 23505: an earlier try did save, only the reply was lost
async function finishSigning(){
  const s=signing; if(!s||s.done||s.saving) return;
  const err=(t,sel)=>{$("sfErr").textContent=t;const el=sel&&document.querySelector(sel);if(el){el.scrollIntoView({block:"center"});toastPatient(t)}};
  const left=stillToDo(); if(left.length) return err(...left[0]);
  err(""); s.saving=true; busy(true,"Saving…");
  try{
    await saveConsentRow(consentRow(s,{outcome:"consented",answers:{tests:s.tests,phone:sfVal("sfPhone"),voicemail:sfPick("sfVm"),gp:sfPick("sfGp"),gpPractice:sfVal("sfGpName"),gpAddress:[sfVal("sfGpStreet"),sfVal("sfGpTown"),ukPostcode(sfVal("sfGpPc"))].join(", "),gpContact:sfVal("sfGpContact")},signed_name:sfVal("sfName"),signature:signatureImage("main"),gp_signature:signatureImage("gp")}));
    s.done=true;
  }catch(e){console.error("signed consent",e);err("This couldn't be saved. Your signature is still here. Please ask a member of staff to check the internet connection and try again.")}
  finally{s.saving=false;busy(false)}
  if(s.done) handBack("Thank you","Your consent form has been signed and saved.");
}
function toastPatient(t){const e=$("sfTip")||$("signRoot").appendChild(Object.assign(document.createElement("div"),{id:"sfTip"}));e.textContent=t;e.className="on";clearTimeout(e._t);e._t=setTimeout(()=>e.className="",3500)}   // shows beside the field that needs attention
/* the patient says no: explain, confirm, and record the refusal */
function askDecline(why){
  if(!signing||signing.saving||$("sfDecline")) return;
  const gp=why==="gp"; signing.why=gp?"gp":"tests";
  const d=document.createElement("div"); d.id="sfDecline"; d.setAttribute("role","alertdialog"); d.setAttribute("aria-label","Decline these tests");
  d.innerHTML=`<div><h2>We cannot do these tests without your consent${gp?" to contact your GP":""}</h2><p>If you do not consent${gp?" to us contacting your GP if needed":""}, we will not test you for: <b>${esc(signing.tests.join(", "))}</b>.</p><p>We will record that you declined. You can change your mind later and complete a new form.</p><p id="sfDecErr" class="sf-err" role="alert"></p>
    <button class="btn block" onclick="declineSigning()">I do not consent</button><button class="btn ghost block" onclick="cancelDecline()">Go back to the form</button></div>`;
  $("signRoot").appendChild(d); d.querySelector("button").focus();
}
function cancelDecline(){$("sfDecline")?.remove();document.querySelectorAll('input[name="sfOk"][value="no"],input[name="sfGp"][value="no"]').forEach(n=>n.checked=false);countLeft()}
async function declineSigning(){
  const s=signing; if(!s||s.done||s.saving) return; s.saving=true; busy(true,"Saving…");
  try{await saveConsentRow(consentRow(s,{id:s.noId,outcome:"declined",answers:{tests:s.tests,reason:s.why}}));s.done=true}
  catch(e){console.error("declined consent",e);$("sfDecErr").textContent="This couldn't be saved. Please ask a member of staff to check the internet connection and try again."}
  finally{s.saving=false;busy(false)}
  if(s.done) handBack("We cannot do these tests",`You have not given consent${s.why==="gp"?" for us to contact your GP":""}, so we will not test you for: ${s.tests.join(", ")}. Your decision has been recorded. If you change your mind, please tell us. NHS sexual health clinics also offer free, confidential testing.`);
}
/* ---------- step 3: hand the iPad back. The record stays hidden until staff press and hold ---------- */
function handBack(t,body){
  $("signRoot").innerHTML=`<div class="sf-page sf-end"><div><img src="logo.png" alt="Prime Life Diagnostics"><h1>${esc(t)}</h1><p>${esc(body)}</p><p><b>Please hand the iPad back to a member of staff.</b></p>
    <button class="btn ghost sf-hold" id="sfHold"><span>Staff: press and hold to return to the record</span></button></div></div>`;
  const b=$("sfHold"); let t1; const stop=()=>{clearTimeout(t1);b.classList.remove("on")};
  $("signRoot").oninput=$("signRoot").onchange=null; b.onpointerdown=e=>{e.preventDefault();b.classList.add("on");t1=setTimeout(endSigning,2000)};
  b.onpointerup=b.onpointerleave=b.onpointercancel=stop; b.oncontextmenu=e=>e.preventDefault();
  b.onkeydown=e=>{if(!e.repeat&&(e.key==="Enter"||e.key===" ")){e.preventDefault();b.classList.add("on");t1=setTimeout(endSigning,2000)}}; b.onkeyup=stop;
}
function closeSigning(){signing=null;$("signRoot").innerHTML="";$("signRoot").classList.add("hidden");document.body.classList.remove("signing")}
async function endSigning(){
  const s=signing; if(!s) return; closeSigning(); resetZoom();
  await guard(async()=>{await reloadPatient(s.pid);render()},"Opening record…");
}

/* ---------- open, print or withdraw a signed form ---------- */
async function openSignedForm(id){
  const c=await guard(async()=>must(await sb.from("signed_consents").select("*").eq("id",id).single(),"Opening form"),"Opening…"); if(!c) return;
  audit("opened_signed_consent",{patient_id:c.patient_id,details:{form:c.form_title}});
  const f=c.content, a=c.answers, no=c.outcome==="declined", img=x=>/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(x)?`<img src="${x}" alt="Signature of ${esc(c.signed_name)}">`:"";
  const sig=x=>`<div class="sf-sig"><div class="small muted">Patient signature</div>${img(x)}<b>${esc(c.signed_name)}</b><div class="small muted">Signed on screen, ${stampTxt(c.signed_at)}</div></div>`;
  $("modalRoot").innerHTML=`<div class="modal-bg sf-view" onclick="if(event.target===this)closeModal()"><div class="modal">
    <div class="row sf-noprint" style="margin-bottom:16px"><button class="btn ghost" onclick="closeModal()">Close</button>${c.withdrawn_at||no?"":`<button class="btn ghost" style="color:var(--red)" onclick="withdrawFormModal('${c.id}','${c.patient_id}')">Withdraw consent</button>`}<button class="btn right" onclick="window.print()">Print or save as PDF</button></div>
    <img src="logo.png" alt="Prime Life Diagnostics" style="width:150px"><h3 style="font-size:22px;margin-top:12px">${esc(c.form_title)}</h3>
    ${no?`<p class="sf-wd"><b>Consent declined ${stampTxt(c.signed_at)}</b><br>${a.reason==="gp"?"The patient did not consent to us contacting their GP, which is required for: ":"The patient did not consent to: "}${esc(a.tests.join(", "))}. These tests must not be done. The form they were shown is below.</p>`:""}${c.withdrawn_at?`<p class="sf-wd"><b>Consent withdrawn ${stampTxt(c.withdrawn_at)}</b><br>${esc(c.withdrawn_reason||"")} Recorded by ${esc(c.withdrawn_by_name)}.</p>`:""}
    <p>${esc(f.subtitle)}</p><p><b>${esc(f.patient.name)}</b> · ${esc(f.patient.no)} · Date of birth ${esc(f.patient.dob)}</p>${f.intro.map(t=>`<p>${esc(t)}</p>`).join("")}<p>${esc(f.important)}</p><p>${esc(f.gpNotice)}</p>
    ${f.sections.map(x=>`<h4>${esc(x.h)}</h4>${sectionHtml(x)}${x.showTests?`<p><b>Tests requested: ${esc(a.tests.join(", "))}</b></p>`:""}${x.contact&&!no?`<p>${esc(f.phone)}: <b>${esc(a.phone)}</b><br>${esc(f.voicemail)} <b>${esc(a.voicemail)}</b></p>`:""}`).join("")}
    <h4>${esc(f.consent.h)}</h4>${sectionHtml(f.consent)}<p>${esc(f.consent.ask)} <b>${no&&a.reason==="gp"?"Not completed":esc(no?f.consent.no:f.consent.yes)}</b></p>${no?"":`${sig(c.signature)}
    <h4>${esc(f.gp.h)}</h4><p class="sf-ok"><b>Explicit consent given to contact GP: Yes</b><br>${esc(f.gp.yes)}</p><p>GP name: <b>${esc(a.gpPractice||"Not given")}</b><br>${a.gpAddress?`GP address: <b>${esc(a.gpAddress)}</b><br>GP contact number`:"GP contact details"}: <b>${esc(a.gpContact||"Not given")}</b></p>${sig(c.gp_signature)}`}
    <h4>Clinician's checks</h4><ul>${f.staffChecks.map(t=>`<li>${esc(t)}</li>`).join("")}</ul><p>${no?"Discussed with":"Consent taken by"} <b>${esc(c.taken_by)}</b></p>
    <p class="small muted">Form version ${esc(c.form_version)} · Reference ${esc(c.id.slice(0,8).toUpperCase())}</p></div></div>`;
}
function withdrawFormModal(id,pid){
  modal(`<h3>Withdraw consent</h3><p>Use this if the patient changes their mind. The signed form is kept and marked as withdrawn. If the sample has already been taken or sent, contact the laboratory straight away.</p>
   <form onsubmit="event.preventDefault();withdrawForm('${id}','${pid}')"><div class="field"><label for="wdBy">Recorded by</label><select class="inp" id="wdBy" required>${authorOptions()}</select></div>
   <div class="field"><label for="wdWhy">Note (optional)</label><textarea class="inp" id="wdWhy" rows="3" maxlength="1000"></textarea></div>
   <div class="row"><button type="button" class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn right" style="background:var(--red)">Mark as withdrawn</button></div></form>`);
}
async function withdrawForm(id,pid){
  const by=$("wdBy").value, why=$("wdWhy").value.trim()||null; if(!by) return toast("Please choose who is recording this.");
  await guard(async()=>{const r=must(await sb.from("signed_consents").update({withdrawn_by_name:by,withdrawn_reason:why}).eq("id",id).select("id"),"Couldn't save");
    if(!r.length) throw new Error("This form is already marked as withdrawn.");
    await reloadPatient(pid);closeModal();toast("Consent marked as withdrawn.");render()});
}
