-- Clip stock (3 Dec 2026, owner): real people / founders talking, used after a hook or as the whole Reel.
-- Saved from competitor Reels (official API download) or uploaded by the team. Every use credits the source.
create table if not exists clips (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  added_by      text not null,
  file_key      text not null,                    -- R2 key, clips/<id>.mp4
  source_url    text,                             -- the Reel / episode it came from
  source_handle text,                             -- Instagram page it was saved from
  speaker       text,                             -- who is talking
  credit        text,                             -- caption credit, e.g. "Nikhil Kamath on WTF podcast"
  tags          text[] not null default '{}',
  transcript    text,                             -- filled by the engine (Whisper) within the hour
  seconds       numeric,
  start_s       numeric,                          -- trim: the part to use
  end_s         numeric,
  notes         text,
  status        text not null default 'active',   -- active | removed (complaint or not wanted)
  used_count    int not null default 0
);
create index if not exists clips_active on clips (status, created_at desc);
alter table clips enable row level security;
