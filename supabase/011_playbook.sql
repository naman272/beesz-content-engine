-- Playbook (4 Dec 2026, owner): one place for the goal, focus, audience, writing style, rules and what's working.
-- Every AI prompt reads the latest version (engine/playbook.py; config/playbook.yaml is the fallback and first version).
-- Each save from the website adds a new version, so the history is the change log.
create table if not exists playbook_versions (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  created_by  text not null,               -- team email, or 'weekly review' for an accepted proposal
  note        text,                        -- what changed and why
  content     jsonb not null               -- the whole playbook (same shape as config/playbook.yaml)
);
alter table playbook_versions enable row level security;

-- Changes the Sunday review suggests from the week's data. The team accepts (a new version is saved) or rejects them.
create table if not exists playbook_proposals (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  week_start  date,
  section     text not null,               -- playbook key, e.g. 'reels', 'cta', 'hooks.winning.styles'
  current     text,                        -- the section's text when proposed
  proposed    text not null,               -- the new text (lists: one item per line)
  why         text not null,               -- the numbers behind it
  status      text not null default 'pending', -- pending | accepted | rejected
  decided_by  text,
  decided_at  timestamptz
);
create index if not exists playbook_proposals_status on playbook_proposals (status, created_at desc);
alter table playbook_proposals enable row level security;
