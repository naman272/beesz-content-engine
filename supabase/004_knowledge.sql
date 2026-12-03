-- Knowledge bank, the posts that used it, and the engine activity log.
-- Paste into Supabase: SQL Editor -> New query -> Run.

-- Anything a founder needs: money open now, playbooks with real numbers, tools, free repos, news, ...
create table if not exists knowledge (
  id            bigint generated always as identity primary key,
  title         text not null,
  body          text not null,                       -- what it is and why it matters to a founder
  facts         jsonb not null default '[]',         -- [{"claim": "...", "quote": "exact text from the source"}]
  tags          text[] not null default '{}',        -- free-form: funding, playbook, tool, repo, news, india, ...
  source_url    text,
  source_name   text,
  region        text,                                -- india | global | us | ...
  added_by      text not null,                       -- 'ai' or the person's email
  verified      boolean not null default false,      -- AI items are used only once verified; human items are trusted
  verify_note   text,
  status        text not null default 'active',      -- active | rejected | deleted
  expires_at    timestamptz,                         -- deadlines etc.; expired items are never used
  used_count    int not null default 0,
  research_week date,                                -- which weekly research run added it
  created_at    timestamptz not null default now(),
  unique (source_url, title)
);
create index if not exists knowledge_created on knowledge (created_at desc);
create index if not exists knowledge_tags on knowledge using gin (tags);

-- Which bank items each post used (so we can see which facts get views)
create table if not exists post_knowledge (
  post_id       uuid not null references posts(id) on delete cascade,
  knowledge_id  bigint not null references knowledge(id) on delete cascade,
  primary key (post_id, knowledge_id)
);

-- What the engine did and when (website activity feed)
create table if not exists activity (
  id            bigint generated always as identity primary key,
  created_at    timestamptz not null default now(),
  kind          text not null,                       -- publish | render | plan | collect | research | nightly | ...
  status        text not null default 'ok',          -- ok | failed | info
  summary       text not null,
  account_id    text,
  post_id       uuid references posts(id) on delete set null,
  detail        jsonb
);
create index if not exists activity_created on activity (created_at desc);

alter table knowledge enable row level security;
alter table post_knowledge enable row level security;
alter table activity enable row level security;
