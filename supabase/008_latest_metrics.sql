-- Website speed (3 Dec 2026): each post's latest metrics row in one query (the nightly job adds a row per post per night)
create or replace view latest_metrics with (security_invoker = true) as
select distinct on (post_id) post_id, views, skip_rate, shares, saves, follows, captured_at
from metrics
order by post_id, captured_at desc;
