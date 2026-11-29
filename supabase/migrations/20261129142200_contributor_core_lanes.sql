-- Existing retained profiles already have all three capabilities. New rows
-- start without them; hosted rollout must separately reconcile eligible
-- identities whose profiles have not yet been materialized.
alter table public.cardforge_contributor_profiles
  add column can_submit_assets boolean not null default false,
  add column can_submit_templates boolean not null default false,
  add column can_review_assets boolean not null default false;

update public.cardforge_contributor_profiles
set can_submit_assets = true, can_submit_templates = true, can_review_assets = true;
