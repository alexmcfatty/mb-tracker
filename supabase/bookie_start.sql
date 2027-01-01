-- Run once in the Supabase SQL editor (after bookies.sql).
-- "Start here" on the bookie list: which bookies matter most, and a suggested rating for a coach to say yes to or change.
-- It sits with the research because only coaches can read that table. The figures themselves are not kept in this public repo.
alter table public.bookie_research
  add column if not exists rank      smallint check (rank > 0),
  add column if not exists sug_stars smallint check (sug_stars between 1 and 5),
  add column if not exists sug_why   text check (length(sug_why) <= 300),
  add column if not exists worth     text check (length(worth) <= 300);
