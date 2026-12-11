// Supabase Edge Function: square
// Card payments for bookings through Square's hosted checkout (payment links).
//
//   POST {action:"checkout", booking_id, return_path}  -> {url}   create/reuse the Square checkout page
//   POST {action:"confirm",  booking_id}               -> {paid, status, ...}  check payment on return
//   POST {action:"sync"}                               -> background check (run every 5 min by pg_cron)
//   POST {action:"health"}                             -> read-only connection check
//
// The amount always comes from the bookings table (never from the browser), and a booking is only
// marked paid after Square reports a COMPLETED payment for the full amount on that booking's order.
//
// Staff bookings (source = "staff") paid through the emailed "Pay online now" link (pay.html):
// the link works until the appointment date (or for 60 days for home collections), instead of the
// 48 hours allowed for online bookings, and the background sync keeps checking them until then.
//
// Secrets (Supabase -> Edge Functions -> Secrets):
//   SQUARE_ACCESS_TOKEN   Production access token from the Square Developer Console   (required)
//   SQUARE_LOCATION_ID    optional - defaults to your first active Square location
//   SQUARE_ENV            optional - "sandbox" for testing; default is live (production)
//   SITE_URL              optional - default https://www.primelifediagnostics.co.uk
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const SQ = Deno.env.get("SQUARE_ENV") === "sandbox" ? "https://connect.squareupsandbox.com" : "https://connect.squareup.com";
const SITE = (Deno.env.get("SITE_URL") || "https://www.primelifediagnostics.co.uk").replace(/\/$/, "");
const RETURN_PATHS = ["/appointment.html", "/appointment-new.html", "/pay.html"];
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

async function square(path: string, init: RequestInit = {}) {
  const token = Deno.env.get("SQUARE_ACCESS_TOKEN");
  if (!token) throw new Error("Square is not connected yet");
  const r = await fetch(SQ + path, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error("Square error", path, r.status, JSON.stringify(d.errors || d).slice(0, 500));
    throw new Error("Square: " + (d.errors?.[0]?.detail || r.status));
  }
  return d;
}

let locationCache: string | null = null;
async function locationId() {
  if (locationCache) return locationCache;
  const fixed = Deno.env.get("SQUARE_LOCATION_ID");
  if (fixed) return (locationCache = fixed);
  const { locations = [] } = await square("/v2/locations");
  const loc = locations.find((l: any) => l.status === "ACTIVE" && l.currency === "GBP") || locations.find((l: any) => l.status === "ACTIVE");
  if (!loc) throw new Error("No active Square location found");
  return (locationCache = loc.id);
}

// Paid = COMPLETED Square payments on the order add up to the booking total.
async function orderPaid(orderId: string, totalPence: number) {
  const { order } = await square(`/v2/orders/${orderId}`);
  let paid = 0;
  for (const t of order?.tenders || []) {
    const pid = t.payment_id || t.id;
    if (!pid) continue;
    const { payment } = await square(`/v2/payments/${pid}`);
    if (payment?.status === "COMPLETED") paid += Number(payment.amount_money?.amount || 0);
  }
  return paid >= totalPence;
}

async function markPaid(b: any) {
  const patch: Record<string, unknown> = { paid: true, paid_at: new Date().toISOString() };
  if (b.status === "awaiting_payment") patch.status = "requested"; // home collection now complete
  await db.from("bookings").update(patch).eq("id", b.id).eq("paid", false);
}

const pence = (b: any) => Math.round(Number(b.total) * 100);
const publicView = (b: any, paid: boolean) => ({
  paid, ref: b.ref, mode: b.mode, total: Number(b.total), payment_method: b.payment_method,
  status: paid && b.status === "awaiting_payment" ? "requested" : b.status,
  appt_date: b.appt_date, appt_time: b.appt_time,
});

async function getBooking(id: unknown) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return null;
  const { data } = await db.from("bookings").select("*").eq("id", id).maybeSingle();
  return data;
}

const londonToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
// how long the payment page can be opened for this booking
function linkStillValid(b: any) {
  if (b.source === "staff") {
    if (b.appt_date) return b.appt_date >= londonToday();                           // until the appointment day
    return Date.now() - new Date(b.created_at).getTime() < 1000 * 60 * 60 * 24 * 60; // home: 60 days
  }
  return Date.now() - new Date(b.created_at).getTime() <= 1000 * 60 * 60 * 48;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let body: any = {};
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  try {
    // ---------------------------------------------------------------- health (read-only)
    if (body.action === "health") {
      const { locations = [] } = await square("/v2/locations");
      const id = await locationId();
      const loc = locations.find((l: any) => l.id === id) || {};
      return json({ mode: SQ.includes("sandbox") ? "sandbox (test)" : "production (live)", location: loc.name || id,
        currency: loc.currency, status: loc.status, card_processing: (loc.capabilities || []).includes("CREDIT_CARD_PROCESSING") });
    }

    // ---------------------------------------------------------------- checkout
    if (body.action === "checkout") {
      const b = await getBooking(body.booking_id);
      if (!b) return json({ error: "Booking not found" }, 404);
      if (b.paid) return json({ error: "This booking has already been paid" }, 400);
      if (b.status === "cancelled" || b.payment_method !== "online") return json({ error: "Online payment isn't available for this booking" }, 400);
      if (!linkStillValid(b)) return json({ error: "This payment link has expired – please call us on 01302 203565" }, 400);

      // reuse an existing checkout for this booking unless it's already paid
      if (b.square_checkout_url && b.square_order_id) {
        if (await orderPaid(b.square_order_id, pence(b))) { await markPaid(b); return json({ error: "This booking has already been paid" }, 400); }
        return json({ url: b.square_checkout_url });
      }

      const path = RETURN_PATHS.includes(body.return_path) ? body.return_path : "/appointment.html";
      const tests = (b.services || []).map((s: any) => s.name).join(", ");
      const name = b.mode === "home" ? `Home collection blood test (${b.ref})` : `Clinic blood test (${b.ref})`;
      const req2 = {
        idempotency_key: crypto.randomUUID(),
        order: {
          location_id: await locationId(),
          reference_id: b.ref,
          line_items: [{
            name: name.slice(0, 500),
            note: (tests + (Number(b.home_fee) ? " + home collection" : "") + (Number(b.discount) ? ` (promo ${b.discount_code})` : "")).slice(0, 500),
            quantity: "1",
            base_price_money: { amount: pence(b), currency: "GBP" },
          }],
        },
        checkout_options: {
          redirect_url: `${SITE}${path}?payment=done&booking=${b.id}`,
          ask_for_shipping_address: false,
          merchant_support_email: "info@primelifediagnostics.co.uk",
        },
        pre_populated_data: { buyer_email: b.email },
        payment_note: `Prime Life Diagnostics booking ${b.ref}`,
      };
      const { payment_link } = await square("/v2/online-checkout/payment-links", { method: "POST", body: JSON.stringify(req2) });
      await db.from("bookings").update({
        square_order_id: payment_link.order_id, square_link_id: payment_link.id,
        square_checkout_url: payment_link.long_url || payment_link.url,
      }).eq("id", b.id);
      return json({ url: payment_link.long_url || payment_link.url });
    }

    // ---------------------------------------------------------------- confirm
    if (body.action === "confirm") {
      const b = await getBooking(body.booking_id);
      if (!b) return json({ error: "Booking not found" }, 404);
      if (b.paid) return json(publicView(b, true));
      if (!b.square_order_id) return json(publicView(b, false));
      const ok = await orderPaid(b.square_order_id, pence(b));
      if (ok) await markPaid(b);
      return json(publicView(b, ok));
    }

    // ---------------------------------------------------------------- sync
    if (body.action === "sync") {
      const since = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
      const staffSince = new Date(Date.now() - 120 * 24 * 3600 * 1000).toISOString();
      const base = () => db.from("bookings").select("*").eq("payment_method", "online").eq("paid", false).neq("status", "cancelled")
        .not("square_order_id", "is", null);
      const [a, s] = await Promise.all([
        base().gte("created_at", since).limit(50),
        base().eq("source", "staff").gte("created_at", staffSince).limit(100),   // staff bookings: until they're paid or cancelled
      ]);
      const seen = new Set<string>(); const list = [...(a.data || []), ...(s.data || [])].filter((b: any) => !seen.has(b.id) && seen.add(b.id));
      let marked = 0;
      for (const b of list) {
        try { if (await orderPaid(b.square_order_id, pence(b))) { await markPaid(b); marked++; } }
        catch (e) { console.error("sync", b.ref, (e as Error).message); }
      }
      return json({ checked: list.length, marked });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error(e);
    const msg = (e as Error).message;
    return json({ error: msg.includes("not connected") ? "Card payment isn't set up yet – please call us on 01302 203565." : "Card payment is unavailable right now – please try again or call us on 01302 203565." }, 500);
  }
});
