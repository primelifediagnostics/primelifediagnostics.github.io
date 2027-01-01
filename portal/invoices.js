/* =====================================================================
   CLINIC: supplier invoices, e.g. Inuvi (staff only). Loaded before app.js.
   Staff add each one when it arrives by email, then mark it as paid with the date.
   Paid with no date = paid before the portal kept the dates.
   ===================================================================== */
let invoices=null, invShow="all";      // null = not loaded yet
async function loadInvoices(){
  invoices=must(await sb.from("invoices").select("*").is("removed_at",null).order("invoice_month",{ascending:false}).order("created_at",{ascending:false}),"Loading invoices");
}
const invOwed=()=>(invoices||[]).filter(i=>!i.paid), invGet=id=>invoices.find(i=>i.id===id);
const invSum=l=>l.reduce((a,i)=>a+Math.round(i.amount*100),0)/100;
const gbp=n=>"£"+Number(n).toLocaleString("en-GB",{minimumFractionDigits:2,maximumFractionDigits:2});
const invLate=i=>!i.paid&&!!i.due_on&&i.due_on<ukToday();
function invMonth(iso){return new Date(iso.slice(0,10)+"T12:00:00").toLocaleDateString("en-GB",{month:"short",year:"numeric"})}

function cInvoices(V){
  V.innerHTML=`<div class="top"><div><h1>Invoices</h1><p class="sub">Add each invoice when it arrives, then mark it as paid.</p></div><button class="btn" onclick="invoiceModal()">+ Add invoice</button></div><div id="invBox"><p class="muted">Loading…</p></div>`;
  drawInvoices();
  loadInvoices().then(()=>{if(page==="invoices"){drawInvoices();renderNav()}}).catch(e=>{console.error("invoices",e);if($("invBox")&&!invoices)$("invBox").innerHTML=`<div class="card"><p style="margin:0 0 12px">The invoices couldn't be loaded. Please check the internet connection.</p><button class="btn ghost" onclick="render()">Try again</button></div>`});
}
function drawInvoices(){
  const box=$("invBox"); if(!box||!invoices) return;
  const owed=invOwed(), paid=invoices.filter(i=>i.paid), late=owed.filter(invLate), show=invShow==="owed"?owed:invShow==="paid"?paid:invoices;
  const tab=(k,t,n)=>`<button class="${invShow===k?"on":""}" onclick="invShow='${k}';drawInvoices()">${t} (${n})</button>`;
  box.innerHTML=`<div class="grid g3 inv-stats">
    <div class="card stat ${late.length?"red":owed.length?"amber":"green"}"><span class="k">Outstanding</span><span class="v">${gbp(invSum(owed))}</span><span class="small muted">${owed.length?`${owed.length} to pay${late.length?`, ${late.length} overdue`:""}`:"Nothing to pay"}</span></div>
    <div class="card stat"><span class="k">Paid</span><span class="v">${gbp(invSum(paid))}</span><span class="small muted">${paid.length} invoice${paid.length===1?"":"s"}</span></div>
    <div class="card stat"><span class="k">Total</span><span class="v">${gbp(invSum(invoices))}</span><span class="small muted">${invoices.length} invoice${invoices.length===1?"":"s"}</span></div></div>
   <div class="filters" style="margin:16px 0">${tab("all","All",invoices.length)}${tab("owed","Outstanding",owed.length)}${tab("paid","Paid",paid.length)}</div>
   <div class="card">${show.length?`<table class="inv-tbl"><tr><th>Month</th><th>Supplier</th><th>Invoice number</th><th class="inv-r">Amount</th><th>Status</th><th></th></tr>${show.map(invRow).join("")}</table>`:`<p class="muted" style="margin:0">${invShow==="owed"?"No outstanding invoices.":"No invoices here yet."}</p>`}</div>`;
}
function invRow(i){
  const st=i.paid?`<span class="chip green">Paid</span>${i.paid_on?`<div class="small muted">${dt(i.paid_on)}</div>`:""}`
    :`<span class="chip ${invLate(i)?"red":"amber"}">${invLate(i)?"Overdue":"Outstanding"}</span>${i.due_on?`<div class="small muted">Due ${dt(i.due_on)}</div>`:""}`;
  return `<tr><td><b>${invMonth(i.invoice_month)}</b></td><td>${esc(i.supplier)}</td><td class="inv-no">${esc(i.invoice_no)}${i.notes?`<div class="small muted">${esc(i.notes)}</div>`:""}</td><td class="inv-r"><b>${gbp(i.amount)}</b></td><td>${st}</td>
    <td class="inv-act">${i.paid?"":`<button class="btn" onclick="payModal('${i.id}')">Mark as paid</button>`}<button class="btn ghost" aria-label="Edit invoice ${esc(i.invoice_no)}" onclick="invoiceModal('${i.id}')">Edit</button></td></tr>`;
}

/* ---------- add or edit ---------- */
function invMonthOptions(cur){      // next month back to two years ago, plus the saved month if it is older
  const [y,m]=ukToday().split("-").map(Number), l=[];
  for(let k=1;k>=-24;k--) l.push(new Date(Date.UTC(y,m-1+k,1)).toISOString().slice(0,10));
  if(!l.includes(cur)) l.push(cur);
  return l.map(v=>`<option value="${v}" ${v===cur?"selected":""}>${invMonth(v)}</option>`).join("");
}
function invoiceModal(id){
  if(!invoices) return toast("Still loading. Please try again in a moment.");
  const i=id?invGet(id):null, names=[...new Set(["Inuvi",...invoices.map(x=>x.supplier)])];
  modal(`<h3>${i?"Edit invoice":"Add invoice"}</h3><form onsubmit="event.preventDefault();saveInvoice('${id||""}')">
   <div class="field"><label for="ivSup">Supplier</label><input class="inp" id="ivSup" maxlength="120" list="ivNames" autocomplete="off" value="${esc(i?i.supplier:"Inuvi")}"><datalist id="ivNames">${names.map(n=>`<option value="${esc(n)}">`).join("")}</datalist></div>
   <div class="field"><label for="ivNo">Invoice number</label><input class="inp" id="ivNo" maxlength="60" autocomplete="off" value="${i?esc(i.invoice_no):""}"></div>
   <div class="field"><label for="ivMonth">Month</label><select class="inp" id="ivMonth">${invMonthOptions(i?i.invoice_month:ukToday().slice(0,8)+"01")}</select></div>
   <div class="field"><label for="ivAmt">Amount (£)</label><input class="inp" id="ivAmt" inputmode="decimal" maxlength="12" autocomplete="off" value="${i?Number(i.amount).toFixed(2):""}" placeholder="0.00"></div>
   <div class="field"><label for="ivDue">Payment due by (optional)</label><input class="inp" id="ivDue" type="date" value="${i&&i.due_on||""}"></div>
   <label class="sf-tick"><input type="checkbox" id="ivPaid" ${i&&i.paid?"checked":""} onchange="$('ivOnBox').classList.toggle('hidden',!this.checked);if(this.checked&&!$('ivOn').value)$('ivOn').value=ukToday()"><span>This invoice has been paid</span></label>
   <div class="field ${i&&i.paid?"":"hidden"}" id="ivOnBox"><label for="ivOn">Date paid${i&&i.paid&&!i.paid_on?" (optional)":""}</label><input class="inp" id="ivOn" type="date" max="${ukToday()}" value="${i&&i.paid_on||""}"></div>
   <div class="field"><label for="ivNote">Notes (optional)</label><input class="inp" id="ivNote" maxlength="500" value="${i?esc(i.notes||""):""}"></div>
   <div class="row"><button type="button" class="btn ghost" onclick="askCloseModal()">Cancel</button>${i?`<button type="button" class="btn ghost" style="color:var(--red)" onclick="removeInvoice('${id}')">Remove</button>`:""}<button class="btn right">Save</button></div></form>`);
}
function invAmount(s){      // "£1,234.50" -> 1234.5
  const t=s.replace(/[£\s]/g,""); return /^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(t)?Number(t.replace(/,/g,"")):NaN;
}
async function saveInvoice(id){
  const was=id?invGet(id):null, paid=$("ivPaid").checked;
  const v={supplier:$("ivSup").value.trim().replace(/\s+/g," "),invoice_no:$("ivNo").value.trim(),invoice_month:$("ivMonth").value,amount:invAmount($("ivAmt").value),due_on:$("ivDue").value||null,paid,paid_on:paid?$("ivOn").value||null:null,notes:$("ivNote").value.trim()||null};
  if(!v.supplier) return toast("Please enter the supplier.");
  if(!v.invoice_no) return toast("Please enter the invoice number.");
  if(!(v.amount>0&&v.amount<1e8)) return toast("Please enter the amount, for example 92.57.");
  if(paid&&!v.paid_on&&!(was&&was.paid&&!was.paid_on)) return toast("Please enter the date it was paid.");
  if(v.paid_on&&v.paid_on>ukToday()) return toast("The date paid can't be in the future.");
  const same=(a,b)=>a.trim().toLowerCase()===b.trim().toLowerCase();
  if(invoices.some(x=>x.id!==id&&same(x.supplier,v.supplier)&&same(x.invoice_no,v.invoice_no))) return toast("That invoice number has already been added.");
  await guard(async()=>{
    const r=await (id?sb.from("invoices").update(v).eq("id",id):sb.from("invoices").insert(v)).select("id");
    if(r.error&&r.error.code==="23505") throw new Error("That invoice number has already been added.");
    invSaved(must(r,"Saving invoice")); await invDone("Invoice saved.");
  });
}
function invSaved(rows){if(!rows.length)throw new Error("This invoice has been removed. Please reload the page.")}
async function invDone(msg){await loadInvoices();closeModal();render();toast(msg)}
function payModal(id){
  const i=invGet(id);
  modal(`<h3>Mark as paid</h3><p>${esc(i.supplier)} invoice <b>${esc(i.invoice_no)}</b><br>${invMonth(i.invoice_month)} · <b>${gbp(i.amount)}</b></p><form onsubmit="event.preventDefault();payInvoice('${id}')">
   <div class="field"><label for="ivPayOn">Date paid</label><input class="inp" id="ivPayOn" type="date" max="${ukToday()}" value="${ukToday()}"></div>
   <div class="row"><button type="button" class="btn ghost" onclick="askCloseModal()">Cancel</button><button class="btn right">Mark as paid</button></div></form>`);
}
async function payInvoice(id){
  const on=$("ivPayOn").value;
  if(!on||on>ukToday()) return toast("Please enter the date it was paid. It can't be in the future.");
  await guard(async()=>{invSaved(must(await sb.from("invoices").update({paid:true,paid_on:on}).eq("id",id).select("id"),"Saving invoice")); await invDone("Marked as paid.")});
}
async function removeInvoice(id){
  const i=invGet(id);
  if(!await confirmBox(`Remove ${i.supplier} invoice ${i.invoice_no}? Use this if it was added by mistake.`)) return;
  await guard(async()=>{must(await sb.from("invoices").update({removed_at:new Date().toISOString()}).eq("id",id).select("id"),"Couldn't remove"); await invDone("Invoice removed.")});
}
