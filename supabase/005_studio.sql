-- Post creator (website "Create post"): build jobs rendered by the Scheduler machine.
-- Paste into Supabase: SQL Editor -> New query -> Run.

create table if not exists studio_jobs (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  created_by    text,
  status        text not null default 'queued',     -- queued | rendering | done | failed
  format        text not null,                      -- reaction | flash | carousel | chat | myth_fact | checklist | animated | explainer | footage
  account_id    text not null,                      -- whose look and handle to use
  brief         text not null,                      -- the script agreed in the chat
  footage_key   text,                               -- R2 key of uploaded footage (format footage)
  post          jsonb,                              -- the post as rendered
  media_urls    text[],
  error         text,
  started_at    timestamptz,
  finished_at   timestamptz
);
create index if not exists studio_jobs_created on studio_jobs (created_at desc);
create index if not exists studio_jobs_status on studio_jobs (status, created_at);
alter table studio_jobs enable row level security;
