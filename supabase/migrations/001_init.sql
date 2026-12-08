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
