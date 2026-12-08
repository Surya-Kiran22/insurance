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
