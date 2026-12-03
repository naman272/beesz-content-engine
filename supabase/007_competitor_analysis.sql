-- Competitor analysis (3 Dec 2026, owner): the team analyses every tracked Reel (saved whether or not it's copied),
-- including what didn't work, and writes a per-creator summary of what wins and what flops.
alter table competitor_reels add column if not exists what_didnt_work text;
alter table competitor_reels add column if not exists analysed_by text;
alter table competitor_reels add column if not exists analysed_at timestamptz;

alter table creators add column if not exists wins text;        -- team: patterns that win across their Reels
alter table creators add column if not exists flops text;       -- team: patterns that flop
alter table creators add column if not exists summary_by text;
alter table creators add column if not exists summary_at timestamptz;
