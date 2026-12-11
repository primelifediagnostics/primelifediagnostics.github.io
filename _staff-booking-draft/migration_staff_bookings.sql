-- DRAFT – not applied. Staff-only bookings from the bookings dashboard, with miscellaneous tests.
--
-- * create_booking_staff(p): only signed-in staff can call it. Same checks as online bookings, except:
--     - any time within opening hours (no minimum-notice rule, up to 12 months ahead); full slots still blocked
--     - tests can come from the price list (live or hidden) AND/OR be typed in as miscellaneous items with their own price
--     - staff must choose the payment: 'clinic' (pay on the day) or 'online' (patient is emailed a Square payment link);
--       home collections must use 'online'
--     - home visit fee defaults to the normal fee but staff can change it (e.g. £0)
--     - staff confirm the patient agreed to the terms (phone/email) instead of the online tick box
-- * bookings.source = 'staff' and bookings.booked_by = the staff login, so they show as "Booked by staff"
-- * get_booking_for_payment(ref, token): used by pay.html (the "Pay online now" button in the email)
-- * when a staff booking becomes paid, a 'paid' email job is queued (receipt to patient + alert to staff)

alter table public.bookings add column if not exists booked_by uuid;

create or replace function public.create_booking_staff(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  s          booking_settings%rowtype;
  h          opening_hours%rowtype;
  v_mode     text := p->>'mode';
  v_date     date;
  v_time     time;
  v_now      timestamp := now() at time zone 'Europe/London';
  v_ids      text[];
  v_list     jsonb := '[]'::jsonb;
  v_misc     jsonb := '[]'::jsonb;
  v_count    int := 0;
  v_subtotal numeric(10,2) := 0;
  v_discount numeric(10,2) := 0;
  v_home_fee numeric(10,2) := 0;
  v_code     text := upper(trim(coalesce(p->>'discount_code','')));
  v_dob      date;
  v_email    text := lower(trim(coalesce(p->>'email','')));
  v_ref      text;
  v_taken    int;
  v_pay      text := nullif(p->>'payment_method','');
  v_id       uuid;
  v_ref_code text := nullif(left(upper(regexp_replace(trim(coalesce(p->>'referral_code','')), '\s+', '', 'g')), 40), '');
  v_pct      numeric;
  m          jsonb;
  v_name     text;
  v_price    numeric;
  i          int := 0;
begin
  if not public.is_staff() then raise exception 'Only clinic staff can make bookings here'; end if;
  select * into s from booking_settings where id = 1;

  if v_mode not in ('clinic','home') then raise exception 'Please choose clinic or home collection'; end if;
  if v_pay is null or v_pay not in ('clinic','online') then raise exception 'Please choose how the patient will pay'; end if;
  if v_mode = 'home' and v_pay <> 'online' then raise exception 'Home collections are paid online – please choose "Email a payment link"'; end if;
  if v_pay = 'online' and not s.online_payments_enabled then raise exception 'Online payments are switched off in Hours & settings'; end if;

  if coalesce(trim(p->>'first_name'),'') = '' or coalesce(trim(p->>'last_name'),'') = '' then raise exception 'Please enter the patient''s full name'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Please enter a valid email address'; end if;
  if length(regexp_replace(coalesce(p->>'phone',''), '\D', '', 'g')) < 10 then raise exception 'Please enter a valid phone number'; end if;
  if coalesce((p->>'consent_terms')::boolean, false) is not true then
    raise exception 'Please confirm the patient has agreed to the terms and privacy policy'; end if;
  if coalesce(trim(p->>'address_line1'),'') = '' or coalesce(trim(p->>'town'),'') = '' then raise exception 'Please enter the patient''s address'; end if;
  if upper(trim(coalesce(p->>'postcode',''))) !~ '^[A-Z]{1,2}[0-9][A-Z0-9]? ?[0-9][A-Z]{2}$' then raise exception 'Please enter a valid UK postcode'; end if;
  begin v_dob := (p->>'dob')::date; exception when others then raise exception 'Please enter the date of birth'; end;
  if v_dob is null or v_dob > (v_now::date - interval '18 years') then raise exception 'Our service is for adults aged 18 and over'; end if;

  if v_mode = 'clinic' then
    begin v_date := (p->>'appt_date')::date; exception when others then raise exception 'Please choose a date'; end;
    if v_date is null or v_date < v_now::date or v_date > v_now::date + 366 then raise exception 'Please choose a date within the next 12 months'; end if;
    if exists (select 1 from blocked_dates where day = v_date) then raise exception 'The clinic is closed on that date (see Closed dates)'; end if;
    begin v_time := (p->>'appt_time')::time; exception when others then raise exception 'Please choose a time'; end;
    select * into h from opening_hours where weekday = extract(dow from v_date);
    if h is null or not h.is_open then raise exception 'The clinic is closed on that day'; end if;
    if v_time < h.open_time or v_time + make_interval(mins => s.slot_minutes) > h.close_time
       or (extract(epoch from (v_time - h.open_time))::int / 60) % s.slot_minutes <> 0 then raise exception 'That time is outside opening hours'; end if;
    if (v_date + v_time) < v_now then raise exception 'That time has already passed'; end if;
  end if;

  -- tests from the price list (hidden ones allowed for staff)
  select array_agg(distinct x) into v_ids from jsonb_array_elements_text(coalesce(p->'service_ids','[]'::jsonb)) x;
  if v_ids is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'price', price) order by sort_order), '[]'::jsonb), count(*), coalesce(sum(price),0)
      into v_list, v_count, v_subtotal from services where id = any(v_ids);
    if v_count <> array_length(v_ids,1) then raise exception 'One of the selected tests no longer exists – please refresh'; end if;
  end if;
  -- miscellaneous tests typed in by staff
  for m in select * from jsonb_array_elements(coalesce(p->'misc','[]'::jsonb)) loop
    v_name := left(trim(coalesce(m->>'name','')), 120);
    begin v_price := round((m->>'price')::numeric, 2); exception when others then v_price := null; end;
    if v_name = '' then raise exception 'Please give each miscellaneous test a name'; end if;
    if v_price is null or v_price < 0 or v_price > 5000 then raise exception 'Please enter a valid price for "%"', v_name; end if;
    i := i + 1;
    v_misc := v_misc || jsonb_build_array(jsonb_build_object('id', 'misc-' || i, 'name', v_name, 'price', v_price, 'misc', true));
    v_subtotal := v_subtotal + v_price;
  end loop;
  if jsonb_array_length(v_list) + jsonb_array_length(v_misc) = 0 then raise exception 'Please add at least one test'; end if;

  if v_code <> '' then
    select percent_off into v_pct from promo_codes
     where code = v_code and active and (applies_to = 'both' or applies_to = v_mode)
       and (valid_from is null or valid_from <= v_now::date) and (valid_until is null or valid_until >= v_now::date);
    if v_pct is null then raise exception 'Promo code % isn''t valid', v_code; end if;
    v_discount := round(v_subtotal * v_pct / 100, 2);
  else v_code := null; end if;

  if v_mode = 'home' then
    v_home_fee := coalesce(nullif(p->>'home_fee','')::numeric, s.home_visit_fee);
    if v_home_fee < 0 or v_home_fee > 1000 then raise exception 'Please enter a valid home visit fee'; end if;
  end if;

  if v_mode = 'clinic' then
    perform pg_advisory_xact_lock(hashtext('pld-slot-' || v_date || ' ' || v_time));
    select count(*) into v_taken from bookings where mode = 'clinic' and appt_date = v_date and appt_time = v_time and status in ('confirmed','requested');
    if v_taken >= s.clinic_capacity then raise exception 'That time is already booked – please choose another'; end if;
  end if;

  loop
    v_ref := 'PLD-' || upper(substr(translate(encode(gen_random_bytes(8),'base64'),'+/=0O1IL','XYZ23456'),1,6));
    exit when not exists (select 1 from bookings where ref = v_ref);
  end loop;

  insert into bookings (ref, mode, appt_date, appt_time, status, services, subtotal, discount, home_fee, total, discount_code,
      payment_method, first_name, last_name, dob, sex, email, phone, address_line1, address_line2, town, postcode,
      patient_notes, staff_notes, consent_terms, referral_code, source, booked_by)
  values (v_ref, v_mode, v_date, v_time, case when v_mode = 'home' then 'requested' else 'confirmed' end,
      v_list || v_misc, v_subtotal, v_discount, v_home_fee, v_subtotal - v_discount + v_home_fee, v_code,
      v_pay, trim(p->>'first_name'), trim(p->>'last_name'), v_dob, nullif(p->>'sex',''), v_email, trim(p->>'phone'),
      nullif(trim(p->>'address_line1'),''), nullif(trim(p->>'address_line2'),''), nullif(trim(p->>'town'),''),
      regexp_replace(upper(replace(trim(p->>'postcode'),' ','')), '^(.+)([0-9][A-Z]{2})$', '\1 \2'),
      left(nullif(trim(p->>'patient_notes'),''), 1000), left(nullif(trim(p->>'staff_notes'),''), 2000), true, v_ref_code, 'staff', auth.uid())
  returning id into v_id;

  insert into audit_log (action, user_id, details) values ('booking_created_by_staff', auth.uid(), jsonb_build_object('ref', v_ref, 'misc_items', jsonb_array_length(v_misc)));
  return jsonb_build_object('id', v_id, 'ref', v_ref, 'total', v_subtotal - v_discount + v_home_fee);
end $$;
revoke all on function public.create_booking_staff(jsonb) from public, anon;
grant execute on function public.create_booking_staff(jsonb) to authenticated;

-- pay.html: look up a booking from the private link in the email (same token as cancel/change links)
create or replace function public.get_booking_for_payment(p_ref text, p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b bookings%rowtype;
begin
  if coalesce(p_token,'') !~ '^[0-9a-f]{48}$' then return jsonb_build_object('found', false); end if;
  select * into b from bookings where ref = upper(trim(p_ref)) and cancel_token = p_token;
  if not found then return jsonb_build_object('found', false); end if;
  return jsonb_build_object('found', true, 'id', b.id, 'ref', b.ref, 'first_name', b.first_name, 'mode', b.mode,
    'appt_date', b.appt_date, 'appt_time', to_char(b.appt_time, 'HH24:MI'), 'status', b.status, 'paid', b.paid, 'total', b.total,
    'can_pay', b.payment_method = 'online' and not b.paid and b.status <> 'cancelled' and b.total > 0,
    'tests', (select coalesce(jsonb_agg(x->>'name'), '[]'::jsonb) from jsonb_array_elements(coalesce(b.services,'[]'::jsonb)) x));
end $$;
grant execute on function public.get_booking_for_payment(text, text) to anon, authenticated;

-- queue a 'paid' email when a staff booking gets paid (online payments for public bookings already send the 'new' email)
create or replace function public.booking_queue_email()
returns trigger language plpgsql security definer set search_path = public as $$
declare k text; v_actor text := nullif(current_setting('pld.actor', true), ''); v_det jsonb;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'awaiting_payment' then k := 'new'; end if;
  elsif old.status = 'awaiting_payment' and new.status in ('requested','confirmed') then k := 'new';
  elsif new.status = 'cancelled' and old.status not in ('cancelled','awaiting_payment') then k := 'cancelled';
  elsif new.source = 'staff' and new.paid and not old.paid and new.payment_method = 'online' and new.status <> 'cancelled' then k := 'paid';
  elsif new.mode = 'clinic' and new.status = 'confirmed'
        and (new.appt_date is distinct from old.appt_date or new.appt_time is distinct from old.appt_time) then
    k := 'moved';
    v_det := jsonb_build_object('old_date', old.appt_date, 'old_time', to_char(old.appt_time, 'HH24:MI'));
  end if;
  if k is not null then
    insert into booking_email_queue (booking_id, kind, actor, details) values (new.id, k, coalesce(v_actor, 'staff'), v_det);
  end if;
  return new;
end $$;
