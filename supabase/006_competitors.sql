-- Competitor research (3 Dec 2026): creators we track and their viral Reels. The team reviews the Reels on the website,
-- notes what each is about / what worked / what to copy and picks accounts; the engine remakes marked Reels.
create table if not exists creators (
  handle        text primary key,                 -- Instagram username, lowercase, no @
  name          text,
  followers     bigint,
  why           text,                             -- why it was added (AI discovery note or team note)
  added_by      text not null default 'ai',       -- 'ai' or the team member's email
  status        text not null default 'active',   -- active | removed | invalid (not a creator/business account)
  error         text,
  last_checked  timestamptz,
  created_at    timestamptz not null default now()
);

create table if not exists competitor_reels (
  id             text primary key,                -- Instagram media id
  handle         text not null references creators(handle),
  permalink      text not null,
  caption        text,
  views          bigint,
  likes          bigint,
  comments       bigint,
  median_views   bigint,                          -- the creator's median Reel views when we last checked
  ratio          numeric,                         -- views / median
  posted_at      timestamptz,
  thumb_url      text,                            -- copy of the cover on R2 (Instagram's own links expire)
  status         text not null default 'new',     -- new | copy | building | built | skipped | failed
  about          text,                            -- team: what the Reel is about
  what_worked    text,                            -- team: why it worked
  what_to_copy   text,                            -- team: what to copy exactly
  account_ids    text[] not null default '{}',    -- team: accounts that post our version
  marked_by      text,
  marked_at      timestamptz,
  transcript     text,
  post_ids       text[] not null default '{}',
  error          text,
  first_seen     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists competitor_reels_status on competitor_reels (status, views desc);
create index if not exists competitor_reels_handle on competitor_reels (handle);

alter table creators enable row level security;
alter table competitor_reels enable row level security;
