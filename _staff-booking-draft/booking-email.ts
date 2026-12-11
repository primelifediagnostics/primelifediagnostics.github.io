// Supabase Edge Function: booking-email
// Sends booking emails through the clinic's Namecheap Private Email account.
// A database trigger adds a row to booking_email_queue whenever a booking is
// created / confirmed / moved / cancelled, then calls this function with that
// row's id. The function reads everything itself with the service key, so a
// forged call can't send anything, and each queue row is only sent once.
//
// Patient emails carry a private "Cancel appointment" link
// (cancel.html?ref=…&t=<bookings.cancel_token>). When a patient cancels through it,
// the clinic gets an email + phone alert as well as the patient's confirmation.
//
// New-booking emails also carry a results-portal box: every booking is attached to a
// patient record (bookings.patient_id, set by a database trigger). If that patient has
// no portal login yet, the email has a private "Set up your results portal" link
// (portal/?setup=<portal_setup_tokens.token>, valid 90 days, used by the portal-setup function).
//
// Festive offer: bookings with offer = "festive_free_home" are free South Yorkshire home visits
// (home_fee 0) – their emails say so and leave out the non-refundable home visit fee wording.
//
// Staff bookings (source = "staff", made from the bookings dashboard): may include miscellaneous
// tests typed in by staff. If staff chose "email a payment link", the patient's emails carry a
// "Pay online now" button (pay.html?ref=…&t=<cancel_token>) until the booking is paid. When it is paid,
// the queue gets a "paid" job: the patient gets a receipt-style email and staff get a phone alert
// (home collections also get a "now paid – please arrange" email to the clinic).
//
// Secrets (Supabase → Edge Functions → Secrets):
//   SMTP_PASS     the info@ mailbox password            (required)
//   SMTP_USER     defaults to info@primelifediagnostics.co.uk
//   CLINIC_EMAIL  where new-booking alerts go; defaults to SMTP_USER
//   VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY  (already set for the patient portal) – phone alerts to staff
import nodemailer from "npm:nodemailer@6.9.16";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const CLINIC = {
  name: "Prime Life Diagnostics",
  address: "105 Scrooby Road, Bircotes, Doncaster, DN11 8JN",
  phone: "01302 203565",
  site: "https://www.primelifediagnostics.co.uk",
  maps: "https://www.google.com/maps/search/?api=1&query=Prime+Life+Diagnostics+105+Scrooby+Road+Bircotes+DN11+8JN",
};
const SMTP_USER = Deno.env.get("SMTP_USER") || "info@primelifediagnostics.co.uk";
const transporter = nodemailer.createTransport({
  host: "mail.privateemail.com", port: 465, secure: true,
  auth: { user: SMTP_USER, pass: Deno.env.get("SMTP_PASS")! },
});

type Booking = Record<string, any>;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const money = (n: number) => "£" + Number(n).toFixed(2).replace(/\.00$/, "");
const niceDate = (d: string) => { const [y, m, dd] = d.split("-").map(Number); return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }); };
const ampm = (t?: string) => { if (!t) return ""; const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")}${h < 12 ? "am" : "pm"}`; };
const isFestive = (b: Booking) => b.offer === "festive_free_home";
const isStaff = (b: Booking) => b.source === "staff";
// staff booking where the patient was sent a payment link and hasn't paid yet
const needsPayLink = (b: Booking) => isStaff(b) && b.payment_method === "online" && !b.paid && b.status !== "cancelled" && Number(b.total) > 0;
const when = (b: Booking) => b.appt_date && b.appt_time ? `${niceDate(b.appt_date)} at ${ampm(b.appt_time)}`
  : b.appt_date ? niceDate(b.appt_date) : isFestive(b) ? "To be arranged – we'll contact you" : "To be arranged – a nurse will contact you";
const where = (b: Booking) => b.mode === "home" ? `${isFestive(b) ? "Home visit (FREE festive offer)" : "Home collection"} – ${[b.address_line1, b.address_line2, b.town, b.postcode].filter(Boolean).join(", ")}` : `${CLINIC.name}, ${CLINIC.address}`;
const linkQs = (b: Booking) => `?ref=${encodeURIComponent(b.ref)}&t=${encodeURIComponent(b.cancel_token)}`;
const cancelUrl = (b: Booking) => `${CLINIC.site}/cancel.html${linkQs(b)}`;
const changeUrl = (b: Booking) => `${CLINIC.site}/reschedule.html${linkQs(b)}`;
const payUrl = (b: Booking) => `${CLINIC.site}/pay.html${linkQs(b)}`;

// brand header: logo + PRIME LIFE DIAGNOSTICS wordmark in the website colours
// (ink #2f3660, LIFE blue #1495ce, DIAGNOSTICS grey #9397a2) – same as the patient-email function
const HEADER = `<table cellpadding="0" cellspacing="0"><tr>
  <td style="vertical-align:middle;padding-right:12px"><img src="${CLINIC.site}/portal/logo-icon.png" width="39" height="50" alt="" style="display:block;border:0"></td>
  <td style="vertical-align:middle;font-family:Montserrat,Arial,Helvetica,sans-serif;line-height:1.1">
    <div style="font-size:20px;font-weight:bold;letter-spacing:1px;color:#2f3660">PRIME <span style="color:#1495ce">LIFE</span></div>
    <div style="font-size:11px;letter-spacing:4px;color:#9397a2;margin-top:3px">DIAGNOSTICS</div></td></tr></table>`;

function layout(title: string, body: string, footer = `Need to change your appointment? Call <a href="tel:01302203565" style="color:#1495ce">${CLINIC.phone}</a> or reply to this email.`) {
  return `<!doctype html><html><body style="margin:0;background:#f5f7fb;font-family:Arial,Helvetica,sans-serif;color:#1e2440">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e6eaf1;border-top:4px solid #1495ce;border-radius:12px">
  <tr><td style="padding:20px 24px 16px;border-bottom:1px solid #e6eaf1">${HEADER}</td></tr>
  <tr><td style="padding:24px"><h1 style="margin:0 0 12px;font-size:21px;color:#2f3660">${title}</h1>${body}
  <p style="margin-top:24px;font-size:14px;color:#6b7187">${footer}<br>
  ${CLINIC.name} · ${CLINIC.address} · <a href="${CLINIC.site}" style="color:#1495ce">primelifediagnostics.co.uk</a></p></td></tr></table></td></tr></table></body></html>`;
}
// "Pay online now" box for staff bookings sent a payment link
function payBox(b: Booking) {
  if (!needsPayLink(b)) return "";
  const text = b.mode === "home"
    ? `Please pay <b>${money(b.total)}</b> securely online by card. Once your payment is received, we'll be in touch to arrange your blood draw.`
    : `You can pay <b>${money(b.total)}</b> securely online by card before your appointment. If you'd rather, you can still pay at the clinic on the day.`;
  return `<table width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 4px;border:1px solid #cfe3f3;border-radius:8px;background:#eef6fc"><tr><td style="padding:14px 16px 10px">
    <p style="margin:0 0 10px;font-size:15px"><b>Payment</b><br>${text}</p>
    <a href="${esc(payUrl(b))}" style="display:inline-block;margin:0 0 6px;background:#1495ce;color:#ffffff;padding:10px 18px;border-radius:6px;font-size:14px;font-weight:bold;text-decoration:none">Pay online now</a>
    <p style="margin:6px 0 4px;font-size:12px;color:#6b7187">Payments are processed securely by Square.</p></td></tr></table>`;
}
// "Can't make it?" box. Clinic bookings: private change / cancel links.
// Home collections: no online cancellation – the patient contacts the clinic (phone, email or WhatsApp).
const WHATSAPP = { label: "07356 212742", link: "https://wa.me/447356212742" };
function cancelBox(b: Booking) {
  if (!b.cancel_token) return "";
  const box = (inner: string) => `<table width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 4px;border:1px solid #e6eaf1;border-radius:8px;background:#f8fafc"><tr><td style="padding:14px 16px 10px">${inner}</td></tr></table>`;
  if (b.mode === "home") {
    const fee = money(Number(b.home_fee) || 59);
    const feeLine = isFestive(b) || !Number(b.home_fee)
      ? `Please give at least 24 hours' notice before your agreed visit. See our <a href="${CLINIC.site}/booking-cancellation-policy.html" style="color:#1495ce">cancellation policy</a>.`
      : `Please give at least 24 hours' notice before your agreed visit. If you cancel within 24 hours of the agreed visit, the ${fee} home visit fee is non-refundable. See our <a href="${CLINIC.site}/booking-cancellation-policy.html" style="color:#1495ce">cancellation policy</a>.`;
    return box(`<p style="margin:0 0 8px;font-size:15px"><b>Need to cancel or change your home visit?</b> Please contact us:</p>
    <p style="margin:0 0 10px;font-size:15px">📞 <a href="tel:01302203565" style="color:#1495ce">${CLINIC.phone}</a><br>✉️ <a href="mailto:${SMTP_USER}" style="color:#1495ce">${SMTP_USER}</a><br>💬 WhatsApp <a href="${WHATSAPP.link}" style="color:#1495ce">${WHATSAPP.label}</a></p>
    <p style="margin:0 0 4px;font-size:13px;color:#6b7187">${feeLine}</p>`);
  }
  const btn = (href: string, label: string, primary: boolean) => `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 6px 0;background:${primary ? "#1495ce" : "#ffffff"};color:${primary ? "#ffffff" : "#b42318"};border:1px solid ${primary ? "#1495ce" : "#b42318"};padding:9px 16px;border-radius:6px;font-size:14px;font-weight:bold;text-decoration:none">${label}</a>`;
  return box(`<p style="margin:0 0 10px;font-size:15px"><b>Can't make it?</b> You can move your appointment to another free time, or cancel it. Please let us know at least 24 hours before if you can.</p>
    ${btn(changeUrl(b), "Change appointment", true)}${btn(cancelUrl(b), "Cancel appointment", false)}`);
}
function payNote(b: Booking) {
  if (b.paid) return " – paid, thank you";
  if (needsPayLink(b)) return b.mode === "home" ? " – please pay online (button below)" : " – pay online (button below), or at your appointment";
  if (b.payment_method === "online") return b.mode === "home" ? " – awaiting payment" : " – to pay online, or at your appointment";
  return " – pay at your appointment";
}
function details(b: Booking) {
  const row = (k: string, v: string) => `<tr><td style="padding:8px 10px;color:#6b7187;font-size:14px;border-bottom:1px solid #e6eaf1;width:120px;vertical-align:top">${k}</td><td style="padding:8px 10px;font-size:15px;border-bottom:1px solid #e6eaf1">${v}</td></tr>`;
  const testLine = (s: any) => isStaff(b) ? `${esc(s.name)} <span style="color:#6b7187">${money(s.price)}</span>` : esc(s.name);
  return `<table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e6eaf1;border-radius:8px;margin:14px 0">
    ${row("Reference", `<b>${esc(b.ref)}</b>`)}${row("When", esc(when(b)))}${row("Where", esc(where(b)) + (b.mode === "clinic" ? ` – <a href="${CLINIC.maps}" style="color:#1495ce">map</a>` : ""))}
    ${row("Tests", (b.services ?? []).map(testLine).join("<br>"))}
    ${isFestive(b) ? row("Home visit", `<b style="color:#15803d">FREE</b> – festive offer`) : (isStaff(b) && Number(b.home_fee) ? row("Home visit", money(b.home_fee)) : "")}
    ${Number(b.discount) ? row("Promo", `${esc(b.discount_code)} – you save ${money(b.discount)}`) : ""}
    ${row("Total", `<b>${money(b.total)}</b>${payNote(b)}`)}</table>`;
}
const prepHome = `<p style="font-size:15px"><b>Before your blood draw</b><br>• Keep your phone nearby – the nurse will call from a number you may not recognise.<br>• Drink plenty of water beforehand – it makes the blood draw easier.<br>• If you're unsure whether your test needs fasting, just reply to this email and we'll let you know.</p>`;
const prepFestive = `<p style="font-size:15px"><b>Before your blood draw</b><br>• Keep your phone nearby – we may call from a number you don't recognise.<br>• Drink plenty of water beforehand – it makes the blood draw easier.<br>• If you're unsure whether your test needs fasting, just reply to this email and we'll let you know.</p>`;
const prep = `<p style="font-size:15px"><b>Before your appointment</b><br>• Drink plenty of water beforehand – it makes the blood draw easier.<br>• Wear a top with sleeves that roll up easily.<br>• For hormone tests, a morning appointment is usually best.<br>• If you're unsure whether your test needs fasting, just reply to this email and we'll let you know.</p>`;

function ics(b: Booking) {
  if (!b.appt_time) return undefined;
  const dt = (d: string, t: string) => d.replaceAll("-", "") + "T" + t.slice(0, 5).replace(":", "") + "00";
  const [h, m] = b.appt_time.split(":").map(Number); const e = h * 60 + m + 30; const end = `${String(Math.floor(e / 60)).padStart(2, "0")}:${String(e % 60).padStart(2, "0")}`;
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Prime Life Diagnostics//Booking//EN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:${b.id}@primelifediagnostics.co.uk`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;TZID=Europe/London:${dt(b.appt_date, b.appt_time)}`, `DTEND;TZID=Europe/London:${dt(b.appt_date, end)}`,
    `SUMMARY:Blood test – ${CLINIC.name}`, `LOCATION:${b.mode === "home" ? "Home visit" : CLINIC.address.replace(/,/g, "\\,")}`,
    `DESCRIPTION:Booking ref ${b.ref}. Questions? Call ${CLINIC.phone}.`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
}

async function send(to: string, subject: string, html: string, b?: Booking, withIcs = false) {
  const cal = withIcs && b ? ics(b) : undefined;
  await transporter.sendMail({
    from: `"${CLINIC.name}" <${SMTP_USER}>`, to, subject, html, replyTo: SMTP_USER,
    attachments: cal ? [{ filename: "appointment.ics", content: cal, contentType: "text/calendar" }] : [],
  });
}

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// ---- results portal box for new-booking emails ----
// Returns the patient email box, plus a one-line note for the clinic's copy.
async function portalInfo(b: Booking): Promise<{ box: string; note: string }> {
  try {
    if (!b.patient_id) return { box: "", note: "" };
    const { data: p } = await db.from("patients").select("id, patient_no, user_id").eq("id", b.patient_id).maybeSingle();
    if (!p) return { box: "", note: "" };
    const box = (inner: string) => `<table width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 4px;border:1px solid #cfe3f3;border-radius:8px;background:#eef6fc"><tr><td style="padding:14px 16px 10px">${inner}</td></tr></table>`;
    const btn = (href: string, label: string) => `<a href="${esc(href)}" style="display:inline-block;margin:0 0 6px;background:#2f3660;color:#ffffff;padding:10px 18px;border-radius:6px;font-size:14px;font-weight:bold;text-decoration:none">${label}</a>`;
    if (p.user_id) {
      return {
        box: box(`<p style="margin:0 0 10px;font-size:15px"><b>Your results portal</b><br>Once a doctor has reviewed your results, you'll be able to view them – with the doctor's comments – in your secure patient portal.</p>${btn(`${CLINIC.site}/portal/`, "Open your portal")}`),
        note: `Patient record ${esc(p.patient_no)} · portal account already active`,
      };
    }
    // reuse a valid link, or make a fresh one (90 days)
    let { data: t } = await db.from("portal_setup_tokens").select("token, expires_at").eq("patient_id", p.id).maybeSingle();
    if (!t || new Date(t.expires_at).getTime() < Date.now() + 14 * 864e5) {
      if (t) await db.from("portal_setup_tokens").delete().eq("patient_id", p.id);
      const r = await db.from("portal_setup_tokens").insert({ patient_id: p.id }).select("token, expires_at").single();
      t = r.data;
    }
    if (!t) return { box: "", note: `Patient record ${esc(p.patient_no)}` };
    return {
      box: box(`<p style="margin:0 0 10px;font-size:15px"><b>Set up your results portal</b><br>Your results will be in your own secure online portal, reviewed by a doctor. It only takes a minute – just choose a password. You can do it now or any time before your results are ready.</p>${btn(`${CLINIC.site}/portal/?setup=${encodeURIComponent(t.token)}`, "Set up your results portal")}
        <p style="margin:6px 0 4px;font-size:12px;color:#6b7187">This link is personal to you – please don't share it.</p>`),
      note: `Patient record ${esc(p.patient_no)} · portal set-up link sent`,
    };
  } catch (e) {
    console.error("portal box failed", e);
    return { box: "", note: "" };
  }
}

// Phone notification to every active staff member's devices that turned on "Booking alerts".
// Deliberately minimal: reference, date/time and type only – no names or test details.
async function staffAlert(title: string, body: string, tag: string) {
  const pub = Deno.env.get("VAPID_PUBLIC_KEY"), priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) return 0;
  webpush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:info@primelifediagnostics.co.uk", pub, priv);
  const { data: staff } = await db.from("staff").select("user_id").eq("active", true);
  const ids = (staff || []).map((s: any) => s.user_id);
  if (!ids.length) return 0;
  const { data: subs } = await db.from("web_push_subscriptions").select("endpoint,p256dh,auth,device").in("user_id", ids);
  let n = 0;
  for (const s of subs || []) {
    if (!String(s.device || "").startsWith("Bookings")) continue;     // only devices switched on from the bookings dashboard
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title, body, tag, url: "/bookings/" }), { TTL: 60 * 60 * 24, urgency: "high" });
      n++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.from("web_push_subscriptions").delete().eq("endpoint", s.endpoint);
      console.error("staff push error", e?.statusCode, e?.body || e?.message);
    }
  }
  return n;
}

const shortWhen = (b: Booking) => b.appt_date && b.appt_time
  ? new Date(`${b.appt_date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) + " at " + ampm(b.appt_time)
  : "";
// hours between cancellation and the appointment (null for home bookings with no time yet)
const noticeHours = (b: Booking) => {
  if (!b.appt_date || !b.appt_time) return null;
  const appt = new Date(`${b.appt_date}T${b.appt_time.slice(0, 5)}:00Z`).getTime();          // London wall-clock as UTC
  const nowLondon = new Date(new Date().toLocaleString("sv-SE", { timeZone: "Europe/London" }).replace(" ", "T") + "Z").getTime();
  return (appt - nowLondon) / 36e5;
};

// ---- the new-booking emails (patient + clinic copy); exported shape used by the preview script ----
function newBookingEmails(b: Booking, portal: { box: string; note: string }) {
  const first = esc(b.first_name), festive = isFestive(b), unpaidHome = b.mode === "home" && !b.paid;
  const thanksHome = unpaidHome ? "Thank you – your booking is confirmed." : festive ? "Thank you – we've received your booking and payment for your tests." : "Thank you – we've received your booking and payment.";
  const nextHome = unpaidHome
    ? `<p><b>What happens next:</b> please pay using the button below. Once your payment is received, ${festive ? "we'll" : "a nurse from our home collection service will"} contact you by phone to agree a date and time for your blood draw at your address.</p>`
    : festive ? `<p><b>What happens next:</b> we'll contact you by phone shortly to agree a date and time for your blood draw at your address.</p>`
    : `<p><b>What happens next:</b> a nurse from our home collection service will contact you by phone shortly to agree a date and time for your blood draw at your address.</p>`;
  let patient: { subject: string; html: string; ics: boolean };
  if (b.mode === "home" && festive) {
    patient = { subject: `Free home visit booked – ${b.ref}`, ics: false, html: layout("Your free home visit is booked 🎄",
      `<p>Hi ${first},</p><p>${thanksHome} Your home visit is <b>free of charge</b> under our festive offer.</p>
      ${nextHome}${details(b)}${payBox(b)}${prepFestive}${portal.box}${cancelBox(b)}`) };
  } else if (b.mode === "home") {
    patient = { subject: `Home collection booked – ${b.ref}`, ics: false, html: layout("Your home blood collection is booked",
      `<p>Hi ${first},</p><p>${thanksHome}</p>
      ${nextHome}${details(b)}${payBox(b)}${prepHome}${portal.box}${cancelBox(b)}`) };
  } else {
    patient = { subject: `Booking confirmed – ${when(b)}`, ics: true, html: layout("Your blood test is booked",
      `<p>Hi ${first},</p><p>You're all booked in. We look forward to seeing you.</p>${details(b)}${payBox(b)}${prep}${portal.box}${cancelBox(b)}`) };
  }
  const paidTag = b.mode === "home" ? (b.paid ? " (paid)" : " (payment link sent)") : (b.paid ? " (paid online)" : needsPayLink(b) ? " (payment link sent)" : "");
  const by = isStaff(b) ? " – booked by staff" : "";
  const clinic = {
    subject: festive ? `New FREE FESTIVE HOME VISIT${paidTag}: ${b.first_name} ${b.last_name} – ${b.postcode || ""} – please arrange${by}`
      : b.mode === "home" ? `New HOME COLLECTION${paidTag}: ${b.first_name} ${b.last_name} – arrange with collection service${by}`
      : `New booking: ${b.first_name} ${b.last_name} – ${when(b)}${paidTag}${by}`,
    html: layout(festive ? "New free festive home visit – please arrange" : b.mode === "home" ? "New home collection booking – please arrange" : isStaff(b) ? "New booking (made by staff)" : "New online booking",
      `${unpaidHome ? `<p style="background:#fff4e5;border:1px solid #f5d38a;border-radius:8px;padding:10px 12px;font-size:14px"><b>Not paid yet:</b> the patient has been emailed a payment link. Arrange the blood draw once it shows as paid in the bookings dashboard.</p>` : ""}` +
      `${festive ? `<p style="background:#fff4e5;border:1px solid #f5d38a;border-radius:8px;padding:10px 12px;font-size:14px"><b>Action:</b> festive offer booking – free home visit (South Yorkshire, no home visit fee charged). Contact the patient to arrange the blood draw at their address.</p>`
        : b.mode === "home" ? `<p style="background:#fff4e5;border:1px solid #f5d38a;border-radius:8px;padding:10px 12px;font-size:14px"><b>Action:</b> pass this patient to the home collection service so a nurse can contact them to arrange the blood draw.</p>` : ""}${details(b)}<p style="font-size:14px">Patient: ${esc(b.first_name)} ${esc(b.last_name)} · ${esc(b.phone)} · ${esc(b.email)}` +
      `<br>Address: ${esc([b.address_line1, b.address_line2, b.town, b.postcode].filter(Boolean).join(", "))}` +
      `${portal.note ? `<br>Portal: ${portal.note}` : ""}` +
      `${isStaff(b) ? `<br>Booked by staff${b.staff_notes ? ` – note: ${esc(b.staff_notes)}` : ""}` : ""}` +
      `${b.referral_code ? `<br><b>Referral code: ${esc(b.referral_code)}</b>` : ""}` +
      `${b.discount_code ? `<br>Promo code: ${esc(b.discount_code)} (−${money(b.discount)})` : ""}` +
      `${b.patient_notes ? `<br>Note: ${esc(b.patient_notes)}` : ""}</p>`),
  };
  return { patient, clinic };
}

Deno.serve(async (req) => {
  let qid: number;
  try { qid = Number((await req.json()).queue_id); } catch { return new Response("bad request", { status: 400 }); }
  if (!Number.isInteger(qid) || qid <= 0) return new Response("bad request", { status: 400 });

  // claim the job (only once)
  const { data: job } = await db.from("booking_email_queue")
    .update({ sent_at: new Date().toISOString(), attempts: 1 })
    .eq("id", qid).is("sent_at", null).select("*").maybeSingle();
  if (!job) return new Response("nothing to do");

  const { data: b } = await db.from("bookings").select("*").eq("id", job.booking_id).single();
  if (!b) return new Response("booking gone");
  const clinicEmail = Deno.env.get("CLINIC_EMAIL") || SMTP_USER;
  const first = esc(b.first_name);
  const festive = isFestive(b);
  const byPatient = job.kind === "cancelled" && b.cancelled_by === "patient";
  const movedByPatient = job.kind === "moved" && job.actor === "patient";
  const oldWhen = job.details?.old_date ? when({ appt_date: job.details.old_date, appt_time: job.details.old_time }) : "";
  const hrs = noticeHours(b);
  const late = hrs !== null && hrs < 24;

  // phone alert first, so it arrives even if an email has a problem
  if (job.kind === "new" || job.kind === "staff_test") {
    try {
      const paid = b.paid ? " (paid)" : " (not paid yet)";
      await staffAlert(
        job.kind === "staff_test" ? "Booking alerts are working ✅" : festive ? `New FREE festive home visit${paid} 🎄` : b.mode === "home" ? `New home collection${paid}` : isStaff(b) ? "New booking (by staff)" : "New booking",
        job.kind === "staff_test" ? "You'll get a notification like this for every new online booking."
          : festive ? `${b.ref} · ${b.postcode || ""} · Arrange the home visit`
          : b.mode === "home" ? `${b.ref} · Arrange with the home collection service`
          : `${b.ref} · ${shortWhen(b)} · In clinic${b.paid ? " · Paid online" : ""}`,
        "booking-" + b.ref);
    } catch (e) { console.error("staff alert failed", e); }
    if (job.kind === "staff_test") return new Response("test alert sent");
  }
  if (byPatient) {
    try {
      await staffAlert("Patient cancelled ❌",
        `${b.ref} · ${b.mode === "home" ? (festive ? "Free festive home visit" : "Home collection") : shortWhen(b) + " · In clinic"}${b.paid ? " · Paid online – refund to review" : ""}${late ? " · under 24h notice" : ""}`,
        "booking-" + b.ref);
    } catch (e) { console.error("staff alert failed", e); }
  }
  if (movedByPatient) {
    try {
      const oldShort = job.details?.old_date ? shortWhen({ appt_date: job.details.old_date, appt_time: job.details.old_time }) : "";
      await staffAlert("Patient changed their time 🔁", `${b.ref} · ${oldShort} → ${shortWhen(b)}`, "booking-" + b.ref);
    } catch (e) { console.error("staff alert failed", e); }
  }

  try {
    if (job.kind === "new") {
      const { patient, clinic } = newBookingEmails(b, await portalInfo(b));
      await send(b.email, patient.subject, patient.html, b, patient.ics);
      await send(clinicEmail, clinic.subject, clinic.html);
    } else if (job.kind === "cancelled") {
      const what = b.mode === "home" ? `Your ${festive ? "home visit" : "home collection"} booking (ref ${esc(b.ref)}) has been cancelled.` : `Your appointment on ${esc(when(b))} (ref ${esc(b.ref)}) has been cancelled.`;
      const fee = Number(b.home_fee) || 0;
      const refund = b.paid ? (byPatient
        ? (b.mode === "home" && fee
          ? ` The ${money(fee)} home visit fee is non-refundable. We'll be in touch about refunding the remaining ${money(Math.max(0, Number(b.total) - fee))}, in line with our <a href="${CLINIC.site}/booking-cancellation-policy.html" style="color:#1495ce">cancellation policy</a>.`
          : " As you paid online, we'll be in touch about your refund in line with our <a href=\"" + CLINIC.site + "/booking-cancellation-policy.html\" style=\"color:#1495ce\">cancellation policy</a>.")
        : " If you paid online and have any questions about a refund, just reply to this email.") : "";
      await send(b.email, `Appointment cancelled – ${b.ref}`, layout(byPatient ? "Your cancellation is confirmed" : "Your appointment has been cancelled",
        `<p>Hi ${first},</p><p>${byPatient ? "Thanks for letting us know. " : ""}${what}${refund} If this is a mistake or you'd like to rebook, visit <a href="${CLINIC.site}/appointment.html" style="color:#1495ce">our booking page</a> or call us.</p>`,
        `Questions? Call <a href="tel:01302203565" style="color:#1495ce">${CLINIC.phone}</a> or reply to this email.`));
      if (byPatient) {
        await send(clinicEmail, `CANCELLED by patient: ${b.first_name} ${b.last_name} – ${b.mode === "home" ? (festive ? "free festive home visit" : "home collection") : when(b)}${b.paid ? " (paid online – refund to review)" : ""}`,
          layout("A patient cancelled online",
          `${b.paid ? `<p style="background:#fff4e5;border:1px solid #f5d38a;border-radius:8px;padding:10px 12px;font-size:14px"><b>Action:</b> this booking was paid online – review the refund in Square in line with the cancellation policy.${b.mode === "home" && fee ? ` The ${money(fee)} home visit fee is non-refundable, so the most to refund is <b>${money(Math.max(0, Number(b.total) - fee))}</b> (total ${money(b.total)}). Also let the home collection service know.` : ""}</p>`
            : b.mode === "home" && !festive ? `<p style="background:#fff4e5;border:1px solid #f5d38a;border-radius:8px;padding:10px 12px;font-size:14px"><b>Action:</b> let the home collection service know.</p>` : ""}` +
          `<p style="font-size:14px">${hrs === null ? "" : late ? `<b>Late cancellation:</b> ${hrs < 0 ? "after" : `about ${Math.max(0, Math.round(hrs))} hours before`} the appointment (policy asks for 24 hours).` : `Notice given: about ${Math.round(hrs / 24) >= 1 ? Math.round(hrs / 24) + " day(s)" : Math.round(hrs) + " hours"}. The slot is free again for online booking.`}</p>` +
          `${details(b)}<p style="font-size:14px">Patient: ${esc(b.first_name)} ${esc(b.last_name)} · ${esc(b.phone)} · ${esc(b.email)}` +
          `${b.cancel_reason ? `<br><b>Reason given:</b> ${esc(b.cancel_reason)}` : ""}</p>`, "Sent automatically by the booking system."));
      }
    } else if (job.kind === "paid") {
      // staff booking paid through the emailed payment link
      try { await staffAlert("Payment received 💳", `${b.ref} · ${money(b.total)} · ${b.mode === "home" ? "Home collection – ready to arrange" : shortWhen(b) + " · In clinic"}`, "booking-" + b.ref); }
      catch (e) { console.error("staff alert failed", e); }
      await send(b.email, `Payment received – ${b.ref}`, layout("Thank you – payment received",
        `<p>Hi ${first},</p><p>We've received your payment of <b>${money(b.total)}</b> for booking <b>${esc(b.ref)}</b>.${b.mode === "home" ? ` We'll be in touch by phone shortly to arrange your blood draw at your address.` : ` We look forward to seeing you.`}</p>${details(b)}${cancelBox(b)}`), b);
      if (b.mode === "home") await send(clinicEmail, `PAID – please arrange: ${b.first_name} ${b.last_name} – ${b.ref}`,
        layout("Home collection now paid – please arrange", `<p style="font-size:14px">The patient has paid online. Please arrange the blood draw${festive ? "" : " with the home collection service"}.</p>${details(b)}<p style="font-size:14px">Patient: ${esc(b.first_name)} ${esc(b.last_name)} · ${esc(b.phone)} · ${esc(b.email)}<br>Address: ${esc([b.address_line1, b.address_line2, b.town, b.postcode].filter(Boolean).join(", "))}</p>`, "Sent automatically by the booking system."));
    } else if (job.kind === "home_confirmed") {
      await send(b.email, `Home visit confirmed – ${when(b)}`, layout("Your home visit is confirmed",
        `<p>Hi ${first},</p><p>Good news – your home visit is confirmed.</p>${details(b)}${payBox(b)}${prep}${cancelBox(b)}`), b, true);
    } else if (job.kind === "moved") {
      await send(b.email, `Appointment changed – ${when(b)}`, layout(movedByPatient ? "Your new appointment time is confirmed" : "Your appointment has been updated",
        `<p>Hi ${first},</p><p>Your appointment has moved to <b>${esc(when(b))}</b>${oldWhen ? ` (previously ${esc(oldWhen)})` : ""}.${movedByPatient ? " Your previous time has been released." : ""}</p>${details(b)}${payBox(b)}${cancelBox(b)}`), b, true);
      if (movedByPatient) {
        const h = noticeHours({ appt_date: job.details?.old_date, appt_time: job.details?.old_time });
        await send(clinicEmail, `RESCHEDULED by patient: ${b.first_name} ${b.last_name} – now ${when(b)}`,
          layout("A patient changed their appointment online",
          `<p style="font-size:15px"><b>From:</b> ${esc(oldWhen)}<br><b>To:</b> ${esc(when(b))}</p>` +
          `${h !== null && h < 24 ? `<p style="font-size:14px"><b>Late change:</b> made less than 24 hours before the original time.</p>` : ""}` +
          `${details(b)}<p style="font-size:14px">Patient: ${esc(b.first_name)} ${esc(b.last_name)} · ${esc(b.phone)} · ${esc(b.email)}` +
          `<br>Times changed online: ${Number(b.reschedule_count) || 1} of 3</p>`, "Sent automatically by the booking system."));
      }
    }
    return new Response("sent");
  } catch (e) {
    console.error(e);
    await db.from("booking_email_queue").update({ sent_at: null, error: String((e as Error).message).slice(0, 500) }).eq("id", qid);
    return new Response("email failed", { status: 500 });
  }
});
