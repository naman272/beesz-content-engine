-- Media library (3 Dec 2026, owner): the team uploads backgrounds, music, reaction face clips and hook video clips from the
-- website; the engine prepares them (sizes, loudness, format) and mixes them into renders with the bundled library.
create table if not exists media_items (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  added_by    text not null,
  kind        text not null,                     -- background | music | reaction | hook_clip
  category    text not null,                     -- background category, music mood, reaction emotion, hook clip category
  name        text,                              -- original file name
  description text,                              -- hook clips: what happens in it (the writer matches hook lines to it)
  raw_key     text not null,                     -- R2 upload (library/raw/...), deleted once prepared
  file_key    text,                              -- prepared file on R2 (library/...)
  file_v_key  text,                              -- backgrounds: the 1080x1920 version for video scenes
  meta        jsonb not null default '{}',       -- brightness, seconds, title...
  status      text not null default 'processing', -- processing | ready | failed | removed
  error       text
);
create index if not exists media_items_ready on media_items (kind, status);
alter table media_items enable row level security;
