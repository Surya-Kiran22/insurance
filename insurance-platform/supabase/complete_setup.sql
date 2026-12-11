-- =====================================================================
-- COMPLETE SETUP: all tables, functions, security rules, storage bucket and DEMO DATA.
-- Safe to re-run: step 0 wipes the public schema first. Use on a project with no data of yours: SQL editor > New query > paste all > Run.
-- The DEMO DATA section at the very end is optional: delete it if you do not want test accounts.
-- =====================================================================

-- ---------------------------------------------------------------------
-- STEP 0: clean slate. A failed earlier run leaves half-made objects (e.g. type "staff_role"),
-- which causes "already exists" errors. This removes everything in the PUBLIC schema only
-- (your Supabase login accounts are not touched). Safe on a project with no data of yours.
-- ---------------------------------------------------------------------
drop schema if exists public cascade;
create schema public;
grant usage on schema public to postgres, anon, authenticated, service_role;
grant all on schema public to postgres, service_role;
alter default privileges in schema public grant all on tables to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to postgres, anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to postgres, anon, authenticated, service_role;
commit;

-- ---------------------------------------------------------------------
-- PART 1: foundation
-- ---------------------------------------------------------------------
-- Phase 1-2 foundation. Run once in the Supabase SQL editor.
create extension if not exists pgcrypto;

create type staff_role as enum ('super_admin','manager','supervisor','clerk');
create type user_kind as enum ('customer','agent','staff');
create type account_status as enum ('pending','active','blocked');
create type reg_status as enum (
  'DRAFT','SUBMITTED','CLERK_VERIFICATION_PENDING','CLERK_VERIFIED','L1_PENDING','L1_APPROVED',
  'L2_PENDING','APPROVED','KYC_PENDING','CHANGES_REQUESTED','USER_REVIEW_PENDING','REJECTED','BLOCKED'
);

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  kind user_kind not null,
  staff_role staff_role,
  status account_status not null default 'pending',
  reporting_manager_id uuid references profiles(id),
  supervisor_id uuid references profiles(id),
  created_at timestamptz not null default now()
);

create table app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into app_settings(key, value) values ('maintenance_mode', 'false'::jsonb) on conflict do nothing;

create sequence customer_app_seq;
create sequence agent_app_seq;

create table customer_registrations (
  id uuid primary key default gen_random_uuid(),
  application_no text unique not null default ('CUS-' || extract(year from now())::int || '-' || lpad(nextval('customer_app_seq')::text, 6, '0')),
  user_id uuid not null references auth.users(id) on delete cascade,
  status reg_status not null default 'SUBMITTED',
  title text not null, first_name text not null, last_name text not null, dob date not null,
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  email text not null unique,
  address text not null, pincode text not null check (pincode ~ '^[0-9]{6}$'),
  state text not null, district text not null, city text not null, place text not null,
  available_for_call boolean not null default false,
  call_preference text, call_date date, call_time text,
  consent_at timestamptz not null,
  version int not null default 1,
  created_at timestamptz not null default now()
);

create table agent_registrations (
  id uuid primary key default gen_random_uuid(),
  application_no text unique not null default ('AGT-' || extract(year from now())::int || '-' || lpad(nextval('agent_app_seq')::text, 6, '0')),
  user_id uuid not null references auth.users(id) on delete cascade,
  status reg_status not null default 'SUBMITTED',
  title text not null, first_name text not null, last_name text not null, dob date not null,
  mobile text not null check (mobile ~ '^[6-9][0-9]{9}$'),
  email text not null unique,
  address text not null, pincode text not null check (pincode ~ '^[0-9]{6}$'),
  state text not null, district text not null, city text not null, place text not null,
  pan_number text check (pan_number ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  aadhaar_last4 text check (aadhaar_last4 ~ '^[0-9]{4}$'),
  associations text[] not null default '{}',
  companies text[] not null default '{}',
  achievements text[] not null default '{}',
  bio text not null, experience text not null,
  available_for_work boolean not null default false, work_mode text,
  account_type text not null check (account_type in ('SB','Current')),
  account_number text not null, ifsc text not null,
  bank_name text not null, branch_name text not null,
  consent_at timestamptz not null,
  version int not null default 1,
  created_at timestamptz not null default now()
);

create table pincode_cache (pincode text primary key, data jsonb not null, cached_at timestamptz not null default now());
create table ifsc_cache (ifsc text primary key, data jsonb not null, cached_at timestamptz not null default now());

create index on customer_registrations(status, created_at desc);
create index on agent_registrations(status, created_at desc);

-- Duplicate-email check across both tables. Callable only with the service role.
create function email_exists(p_email text) returns boolean
language sql security definer set search_path = public, auth as $$
  select exists(select 1 from auth.users where lower(email) = lower(p_email));
$$;
revoke all on function email_exists(text) from public, anon, authenticated;

-- Append-only, hash-chained audit log.
create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor_id uuid,
  actor_role text,
  action text not null,
  target text,
  old_value jsonb,
  new_value jsonb,
  ip text,
  prev_hash text,
  hash text not null
);

create function audit_log_chain() returns trigger language plpgsql set search_path = public, extensions as $$
declare last_hash text;
begin
  perform pg_advisory_xact_lock(727001);
  -- take the id only AFTER the lock, so id order always equals chain order even under concurrent writes
  new.id := nextval(pg_get_serial_sequence('public.audit_log', 'id'));
  select hash into last_hash from audit_log order by id desc limit 1;
  new.prev_hash := last_hash;
  new.hash := encode(digest(
    coalesce(last_hash,'') || extract(epoch from new.at)::text || coalesce(new.actor_id::text,'') || new.action ||
    coalesce(new.target,'') || coalesce(new.old_value::text,'') || coalesce(new.new_value::text,''),
    'sha256'), 'hex');
  return new;
end $$;
create trigger audit_log_chain_t before insert on audit_log for each row execute function audit_log_chain();

create function audit_log_immutable() returns trigger language plpgsql as $$
begin raise exception 'audit_log is append-only'; end $$;
create trigger audit_log_no_update before update or delete on audit_log for each row execute function audit_log_immutable();

-- Audit every registration insert/update.
create function audit_registration() returns trigger language plpgsql security definer as $$
begin
  insert into audit_log(actor_id, action, target, old_value, new_value)
  values (new.user_id, tg_op || ' ' || tg_table_name, new.application_no,
          case when tg_op = 'UPDATE' then to_jsonb(old) - 'consent_at' else null end,
          to_jsonb(new) - 'consent_at');
  return new;
end $$;
create trigger customer_audit after insert or update on customer_registrations for each row execute function audit_registration();
create trigger agent_audit after insert or update on agent_registrations for each row execute function audit_registration();

-- RLS: default deny. The API uses the service role (bypasses RLS).
alter table profiles enable row level security;
alter table app_settings enable row level security;
alter table customer_registrations enable row level security;
alter table agent_registrations enable row level security;
alter table pincode_cache enable row level security;
alter table ifsc_cache enable row level security;
alter table audit_log enable row level security;

-- Users may read only their own registration row.
create policy own_customer_read on customer_registrations for select using (auth.uid() = user_id);
create policy own_agent_read on agent_registrations for select using (auth.uid() = user_id);
create policy own_profile_read on profiles for select using (auth.uid() = id);
-- No insert/update/delete policies: all writes go through the API.

-- ---------------------------------------------------------------------
-- PART 2: staff, hierarchy, approvals
-- ---------------------------------------------------------------------
-- Phase 3: staff authentication, hierarchy, approvals and permissions.
-- Run AFTER 001_init.sql, in its own SQL editor run.

alter type account_status add value if not exists 'rejected';
commit; -- a new enum value must be committed before later statements run

alter table profiles
  add column if not exists full_name text,
  add column if not exists email text,
  add column if not exists mfa_enabled boolean not null default false,
  add column if not exists mfa_secret_enc text,
  add column if not exists mfa_pending_enc text,
  add column if not exists must_change_password boolean not null default true,
  add column if not exists created_by uuid references profiles(id),
  add column if not exists approved_by uuid references profiles(id),
  add column if not exists approved_at timestamptz;

create unique index if not exists profiles_email_key on profiles(lower(email));
create index if not exists profiles_reporting_manager_idx on profiles(reporting_manager_id);
create index if not exists profiles_supervisor_idx on profiles(supervisor_id);
create index if not exists profiles_role_status_idx on profiles(staff_role, status);

create table if not exists staff_approvals (
  id bigserial primary key,
  staff_id uuid not null references profiles(id) on delete cascade,
  level text not null check (level in ('super_admin','reporting_manager')),
  decision text not null default 'pending' check (decision in ('pending','approved','rejected')),
  decided_by uuid references profiles(id),
  decided_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists staff_approvals_staff_idx on staff_approvals(staff_id);

create table if not exists user_permissions (
  id bigserial primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  module text not null check (module in ('registrations','verification','staff','offers','videos','audit','exports')),
  action text not null check (action in ('view','create','edit','approve','export','publish')),
  granted_by uuid references profiles(id),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, module, action)
);
create index if not exists user_permissions_user_idx on user_permissions(user_id);

create table if not exists login_attempts (
  id bigserial primary key,
  email text not null,
  ip text,
  success boolean not null,
  at timestamptz not null default now()
);
create index if not exists login_attempts_email_at_idx on login_attempts(email, at desc);

alter table staff_approvals enable row level security;
alter table user_permissions enable row level security;
alter table login_attempts enable row level security;

-- Staff may read only their own permissions. All writes go through the API (service role).
create policy own_permissions_read on user_permissions for select using (auth.uid() = user_id);
create policy own_approvals_read on staff_approvals for select using (auth.uid() = staff_id);

-- ---------------------------------------------------------------------
-- PART 3: workflow, documents, audit, security
-- ---------------------------------------------------------------------
-- Phases 4-9: documents, verification workflow, tickets, grants, offers/videos, email queue.
-- Run AFTER 002_staff_auth.sql, in its own SQL editor run.

-- ---------- columns shared by both registration tables ----------
do $$
declare t text;
begin
  foreach t in array array['customer_registrations','agent_registrations'] loop
    execute format($f$
      alter table %I
        add column if not exists clerk_id uuid references profiles(id),
        add column if not exists clerk_locked_until timestamptz,
        add column if not exists l1_by uuid references profiles(id),
        add column if not exists l1_at timestamptz,
        add column if not exists l2_by uuid references profiles(id),
        add column if not exists l2_at timestamptz,
        add column if not exists prev_status reg_status,
        add column if not exists edit_allowed_fields text[] not null default '{}',
        add column if not exists rejection_reason text,
        add column if not exists status_updated_at timestamptz not null default now()
    $f$, t);
    execute format('alter table %I alter column status set default ''CLERK_VERIFICATION_PENDING''', t);
  end loop;
end $$;

-- ---------- agent columns: sensitive numbers are stored encrypted (AES-256-GCM) ----------
alter table agent_registrations
  add column if not exists pan_enc text,
  add column if not exists pan_last4 text,
  add column if not exists aadhaar_enc text,
  add column if not exists account_enc text,
  add column if not exists account_last4 text,
  add column if not exists education_qualification text,
  add column if not exists education_roll_no text,
  add column if not exists bank_proof_type text,
  alter column account_number drop not null,   -- legacy plaintext column, no longer written
  alter column bio drop not null,              -- bio / experience may be supplied as an uploaded file instead
  alter column experience drop not null;

-- ---------- documents ----------
create table if not exists registration_documents (
  id uuid primary key default gen_random_uuid(),
  kind text check (kind in ('agent','customer')),
  registration_id uuid,
  draft_id uuid,
  owner_id uuid references auth.users(id) on delete set null,
  doc_type text not null check (doc_type in ('aadhaar','pan','bank_proof','education','profile_pic','signature','bio_file','experience_file')),
  storage_path text not null,
  mime text not null,
  size_bytes int not null,
  blur_score numeric,
  verified boolean not null default false,
  created_at timestamptz not null default now(),
  check (registration_id is not null or draft_id is not null)
);
create index if not exists reg_docs_draft_idx on registration_documents(draft_id) where draft_id is not null;
create index if not exists reg_docs_reg_idx on registration_documents(registration_id) where registration_id is not null;

-- Private bucket: no policies, so only the service role (our API) can touch it.
insert into storage.buckets (id, name, public) values ('registration-docs', 'registration-docs', false) on conflict (id) do nothing;

-- ---------- workflow ----------
create table if not exists registration_status_history (
  id bigserial primary key,
  application_no text not null,
  from_status text,
  to_status text not null,
  actor_id uuid,
  note text,
  at timestamptz not null default now()
);
create index if not exists reg_hist_app_idx on registration_status_history(application_no, id);

create table if not exists clerk_flags (
  id bigserial primary key,
  application_no text not null,
  field text not null,               -- a column name, or doc:<type>
  message text not null,
  raised_by uuid references profiles(id),
  resolved boolean not null default false,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists clerk_flags_app_idx on clerk_flags(application_no, resolved);

create table if not exists edit_tickets (
  id bigserial primary key,
  application_no text not null,
  raised_by uuid not null references profiles(id),
  reason text not null,
  status text not null default 'open' check (status in ('open','approved','rejected','edited','completed')),
  editable_fields text[] not null default '{}',
  approved_by uuid references profiles(id),
  decided_at timestamptz,
  manager_note text,
  user_rejection_reason text,
  created_at timestamptz not null default now()
);
create index if not exists edit_tickets_app_idx on edit_tickets(application_no);
create index if not exists edit_tickets_status_idx on edit_tickets(status);

create table if not exists registration_changes (
  id bigserial primary key,
  application_no text not null,
  field text not null,
  old_value text,
  new_value text,
  changed_by uuid,
  ticket_id bigint references edit_tickets(id),
  review_status text not null check (review_status in ('pending','accepted','rejected')),
  review_reason text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index if not exists reg_changes_app_idx on registration_changes(application_no, review_status);

-- Time-boxed rights to approve (any application, or one) and to view one approved application.
create table if not exists application_grants (
  id bigserial primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  purpose text not null check (purpose in ('view','approve')),
  scope text not null check (scope in ('day','month','year','application')),
  application_no text,
  expires_at timestamptz not null,
  granted_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  check (purpose <> 'view' or application_no is not null)
);
create index if not exists app_grants_user_idx on application_grants(user_id, expires_at);

create table if not exists consent_records (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  purpose text not null,
  version text not null,
  ip text,
  at timestamptz not null default now()
);

create table if not exists data_requests (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('export','deletion')),
  status text not null default 'open' check (status in ('open','done')),
  created_at timestamptz not null default now(),
  done_at timestamptz
);

-- ---------- offers and videos (one table) ----------
create table if not exists site_content (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('offer','video')),
  manager_id uuid not null references profiles(id),
  title text,
  body text,                 -- offers: plain text
  video_id text,             -- videos: 11-char YouTube id
  status text not null default 'pending' check (status in ('pending','enabled','disabled')),
  admin_status text not null default 'pending' check (admin_status in ('pending','approved','rejected')),
  admin_note text,
  ever_enabled boolean not null default false,
  approved_by uuid references profiles(id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists site_content_public_idx on site_content(kind, status, admin_status);

-- ---------- email queue (Brevo free tier is ~300/day, so everything goes through a throttled queue) ----------
create table if not exists email_queue (
  id bigserial primary key,
  to_email text not null,
  subject text not null,
  body_text text not null,
  body_html text,
  priority int not null default 5,        -- 0 = verification mails, sent first and allowed past the soft quota
  status text not null default 'queued' check (status in ('queued','sending','sent','failed')),
  attempts int not null default 0,
  run_after timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists email_queue_pick_idx on email_queue(status, run_after, priority, id);

-- ---------- audit: record only CHANGED fields, never ciphertext or secrets ----------
create or replace function audit_registration() returns trigger language plpgsql security definer as $$
declare
  skip text[] := array['consent_at','pan_enc','aadhaar_enc','account_enc','pan_number','account_number','version','status_updated_at','clerk_locked_until'];
  o jsonb; n jsonb; k text; od jsonb := '{}'; nd jsonb := '{}';
begin
  if tg_op = 'INSERT' then
    insert into audit_log(actor_id, action, target, new_value)
    values (new.user_id, 'registration.create', new.application_no, jsonb_build_object('status', new.status));
    return new;
  end if;
  o := to_jsonb(old) - skip; n := to_jsonb(new) - skip;
  for k in select jsonb_object_keys(n) loop
    if (n -> k) is distinct from (o -> k) then
      od := od || jsonb_build_object(k, o -> k);
      nd := nd || jsonb_build_object(k, n -> k);
    end if;
  end loop;
  if nd <> '{}'::jsonb then
    insert into audit_log(actor_id, action, target, old_value, new_value)
    values (null, 'registration.update', new.application_no, od, nd);
  end if;
  return new;
end $$;

-- Tamper check: returns the ids of rows whose hash or link no longer matches.
create or replace function verify_audit_chain(p_limit int default 5000) returns table(bad_id bigint)
language sql stable set search_path = public, extensions as $$
  with recent as (select * from audit_log order by id desc limit p_limit),
  chained as (
    select r.*, lag(r.hash) over (order by r.id) as expected_prev from recent r
  )
  select id from chained c
  where c.hash <> encode(digest(
      coalesce(c.prev_hash,'') || extract(epoch from c.at)::text || coalesce(c.actor_id::text,'') || c.action ||
      coalesce(c.target,'') || coalesce(c.old_value::text,'') || coalesce(c.new_value::text,''), 'sha256'), 'hex')
     or (c.expected_prev is not null and c.prev_hash is distinct from c.expected_prev)
  order by id;
$$;
revoke all on function verify_audit_chain(int) from public, anon, authenticated;

-- ---------- RLS: default deny everywhere; the API (service role) does all reads and writes ----------
alter table registration_documents enable row level security;
alter table registration_status_history enable row level security;
alter table clerk_flags enable row level security;
alter table edit_tickets enable row level security;
alter table registration_changes enable row level security;
alter table application_grants enable row level security;
alter table consent_records enable row level security;
alter table data_requests enable row level security;
alter table site_content enable row level security;
alter table email_queue enable row level security;

-- ---------------------------------------------------------------------
-- PART 4: optional KYC and bank fields
-- ---------------------------------------------------------------------
-- PAN, Aadhaar and the whole bank block are optional for agents.
-- (pan_enc, aadhaar_enc, account_enc and bank_proof_type were already nullable.)
alter table agent_registrations
  alter column account_type drop not null,
  alter column ifsc drop not null,
  alter column bank_name drop not null,
  alter column branch_name drop not null;

-- ---------------------------------------------------------------------
-- DEMO DATA (optional, for testing only; delete before going live)
-- Logins:  admin.demo@example.com    / Admin@Demo2026!   -> /staff-login
--          customer.demo@example.com / User@Demo2026!    -> /login
--          agent.demo@example.com    / Agent@Demo2026!   -> /login
-- ---------------------------------------------------------------------
do $$
declare
  admin_id uuid := '11111111-1111-4111-8111-111111111111';
  cust_id  uuid := '22222222-2222-4222-8222-222222222222';
  agent_id uuid := '33333333-3333-4333-8333-333333333333';
  rec record;
begin
  for rec in
    select * from (values
      (admin_id, 'admin.demo@example.com',    'Admin@Demo2026!', '{"provider":"email","providers":["email"],"kind":"staff","role":"super_admin"}'::jsonb),
      (cust_id,  'customer.demo@example.com', 'User@Demo2026!',  '{"provider":"email","providers":["email"],"kind":"customer"}'::jsonb),
      (agent_id, 'agent.demo@example.com',    'Agent@Demo2026!', '{"provider":"email","providers":["email"],"kind":"agent"}'::jsonb)
    ) as t(id, email, pw, meta)
  loop
    if not exists (select 1 from auth.users where id = rec.id or lower(email) = rec.email) then
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change, email_change_token_new)
      values ('00000000-0000-0000-0000-000000000000', rec.id, 'authenticated', 'authenticated', rec.email,
        crypt(rec.pw, gen_salt('bf')), now(), rec.meta, '{}'::jsonb, now(), now(), '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), rec.id, rec.id::text, 'email',
        jsonb_build_object('sub', rec.id::text, 'email', rec.email, 'email_verified', true), now(), now(), now());
    end if;
  end loop;

  insert into profiles (id, kind, staff_role, status, email, full_name, must_change_password, approved_at)
  values (admin_id, 'staff', 'super_admin', 'active', 'admin.demo@example.com', 'Demo Admin', false, now())
  on conflict (id) do nothing;
  insert into profiles (id, kind, status, email, full_name, must_change_password)
  values (cust_id, 'customer', 'active', 'customer.demo@example.com', 'Ravi Teja', false),
         (agent_id, 'agent', 'active', 'agent.demo@example.com', 'Sita Lakshmi', false)
  on conflict (id) do nothing;

  insert into customer_registrations (user_id, status, title, first_name, last_name, dob, mobile, email, address, pincode,
      state, district, city, place, available_for_call, call_preference, call_date, call_time, consent_at)
  select cust_id, 'CLERK_VERIFICATION_PENDING', 'Mr', 'Ravi', 'Teja', date '1992-05-14', '9876543210', 'customer.demo@example.com',
      '12-3-45, Benz Circle Road', '520010', 'Andhra Pradesh', 'NTR', 'Vijayawada', 'Benz Circle', true, 'day_time', date '2027-01-15', '11:30', now()
  where not exists (select 1 from customer_registrations where user_id = cust_id);

  insert into agent_registrations (user_id, status, title, first_name, last_name, dob, mobile, email, address, pincode,
      state, district, city, place, associations, companies, achievements, bio, experience, available_for_work, work_mode,
      education_qualification, education_roll_no, bank_proof_type, account_type, ifsc, bank_name, branch_name, consent_at)
  select agent_id, 'CLERK_VERIFICATION_PENDING', 'Ms', 'Sita', 'Lakshmi', date '1990-08-21', '9123456780', 'agent.demo@example.com',
      '12-3-45, Benz Circle Road', '520010', 'Andhra Pradesh', 'NTR', 'Vijayawada', 'Benz Circle',
      array['LI','Health'], '{}', '{}',
      'Insurance advisor with eight years of experience helping families in Krishna district choose term, health and savings plans, handling claims paperwork and renewals, and explaining how policies work.',
      'Worked as a field advisor for a life insurer for five years, then as an independent health insurance agent for three years. Handled more than four hundred policies, claim support and yearly renewal reviews.',
      true, 'full_time', 'Graduate', 'DEMO-2012-0457', 'cancelled_cheque', 'SB', 'SBIN0000001', 'State Bank of India', 'Vijayawada Main', now()
  where not exists (select 1 from agent_registrations where user_id = agent_id);

  insert into registration_status_history (application_no, from_status, to_status, actor_id, note)
  select application_no, null, 'CLERK_VERIFICATION_PENDING', user_id, 'Submitted (demo data)'
  from (select application_no, user_id from customer_registrations where user_id = cust_id
        union all select application_no, user_id from agent_registrations where user_id = agent_id) x
  where not exists (select 1 from registration_status_history h where h.application_no = x.application_no);
end $$;
