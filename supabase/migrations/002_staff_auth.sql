-- Phase 3: staff authentication, hierarchy, approvals and permissions.
-- Run AFTER 001_init.sql, in its own SQL editor run.

alter type account_status add value if not exists 'rejected';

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
