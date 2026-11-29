-- Private correction sources extend the Pipeline upload commitment. Existing
-- lineage-owned public sources and their publication/cleanup guards are unchanged.
begin;
set local lock_timeout = '5s';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cardforge-pipeline-correction-sources', 'cardforge-pipeline-correction-sources', false, 52428800,
  array['image/png','image/jpeg','image/webp','application/octet-stream','font/woff2','font/woff',
    'font/ttf','font/otf','application/font-woff','application/x-font-ttf','application/x-font-otf',
    'application/vnd.cardforge.project+zip']::text[]);

create table public.cardforge_pipeline_revision_uploads (
  id uuid primary key,
  lineage_id uuid not null references public.cardforge_pipeline_asset_lineages(id),
  parent_submission_id uuid not null references public.cardforge_contributor_asset_submissions(id),
  contributor_id text not null check (btrim(contributor_id) <> ''),
  reviewed_at timestamptz not null,
  parent_version text not null check (parent_version ~ '^[a-f0-9]{32}$'),
  descriptor jsonb not null check (jsonb_typeof(descriptor) = 'object'),
  storage_path text not null unique,
  created_at timestamptz not null default now(),
  unique (contributor_id, id),
  check (storage_path = 'pipeline-revision-v1/' || id::text || '/source.' || (descriptor->>'transportExtension'))
);
-- Server commands are the only owner. No direct client table or bucket access.
alter table public.cardforge_pipeline_revision_uploads enable row level security;
revoke all on public.cardforge_pipeline_revision_uploads from public, anon, authenticated;
grant select, insert on public.cardforge_pipeline_revision_uploads to service_role;

create function public.cardforge_reserve_pipeline_media_correction_upload(
  p_actor text, p_attempt_id uuid, p_parent_id uuid, p_reviewed_at timestamptz,
  p_parent_version text, p_descriptor jsonb
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare parent public.cardforge_contributor_asset_submissions%rowtype;
  attempt public.cardforge_pipeline_revision_uploads%rowtype; object_exists boolean; path text; locked_lineage uuid;
begin
  if nullif(btrim(p_actor),'') is null or p_attempt_id is null or p_parent_id is null or p_reviewed_at is null
    or coalesce(p_parent_version,'') !~ '^[a-f0-9]{32}$' or jsonb_typeof(p_descriptor) is distinct from 'object'
    or coalesce(p_descriptor->>'assetType','') not in ('textures','dividers','icons','imageAssets','fonts','sets')
    or coalesce(p_descriptor->>'transportExtension','') not in ('png','jpg','webp','cfsvg','woff2','woff','ttf','otf','cardforge')
    or jsonb_typeof(p_descriptor->'fileSizeBytes') is distinct from 'number'
    or (p_descriptor->>'fileSizeBytes')::numeric not between 1 and 52428800
    or nullif(p_descriptor->>'fileName','') is null or nullif(p_descriptor->>'mimeType','') is null
  then raise exception 'pipeline_upload_invalid'; end if;

  select * into parent from public.cardforge_contributor_asset_submissions where id=p_parent_id;
  if not found or parent.contributor_id is distinct from p_actor or parent.lineage_id is null
    then raise exception 'pipeline_upload_not_permitted'; end if;
  locked_lineage := parent.lineage_id;
  perform 1 from public.cardforge_pipeline_asset_lineages where id=locked_lineage and purge_state is null
    and catalog_trashed_at is null and catalog_destructive_uncertainty is null for update nowait;
  if not found then raise exception 'pipeline_upload_prior_commitment'; end if;
  select * into parent from public.cardforge_contributor_asset_submissions where id=p_parent_id for update nowait;
  if not found or parent.contributor_id is distinct from p_actor or parent.lineage_id is distinct from locked_lineage
    then raise exception 'pipeline_upload_not_permitted'; end if;

  if parent.asset_type is distinct from p_descriptor->>'assetType' or parent.revision_number is null
    or parent.status not in ('submitted','voting','publish_candidate') or parent.published_at is not null
    or parent.trashed_at is not null or parent.purge_state is not null or parent.purge_claim_token is not null
    or parent.purge_claimed_at is not null or parent.owner_purge_requested_at is not null
    or parent.contributor_lifecycle_state is not null or parent.owner_status_override is not null
    or parent.editorial_review_status is distinct from 'revise' or parent.editorial_reviewed_at is distinct from p_reviewed_at
    or public.cardforge_media_parent_content_version(parent.id) is distinct from p_parent_version
    or not exists(select 1 from public.cardforge_pipeline_asset_lineages l where l.id=parent.lineage_id
      and l.revision_high_water=parent.revision_number)
    or exists(select 1 from public.cardforge_contributor_asset_submissions s where s.lineage_id=parent.lineage_id
      and s.id<>parent.id and s.published_at is null and s.trashed_at is null and s.purge_state is null
      and s.status in ('draft','submitted','voting','publish_candidate'))
  then raise exception 'pipeline_upload_prior_commitment'; end if;

  select * into attempt from public.cardforge_pipeline_revision_uploads where id=p_attempt_id;
  if found then
    if attempt.contributor_id is distinct from p_actor or attempt.parent_submission_id is distinct from p_parent_id
      or attempt.reviewed_at is distinct from p_reviewed_at or attempt.parent_version is distinct from p_parent_version
      or attempt.descriptor is distinct from p_descriptor then raise exception 'pipeline_upload_identity_conflict'; end if;
  else
    path := 'pipeline-revision-v1/' || p_attempt_id::text || '/source.' || (p_descriptor->>'transportExtension');
    if exists(select 1 from storage.objects where bucket_id='cardforge-pipeline-correction-sources' and name=path)
      then raise exception 'pipeline_upload_identity_conflict'; end if;
    insert into public.cardforge_pipeline_revision_uploads
      (id,lineage_id,parent_submission_id,contributor_id,reviewed_at,parent_version,descriptor,storage_path)
    values (p_attempt_id,parent.lineage_id,p_parent_id,p_actor,p_reviewed_at,p_parent_version,p_descriptor,path)
    returning * into attempt;
  end if;
  select exists(select 1 from storage.objects where bucket_id='cardforge-pipeline-correction-sources'
    and name=attempt.storage_path) into object_exists;
  return jsonb_build_object('storagePath',attempt.storage_path,'lineageId',attempt.lineage_id,'objectExists',object_exists);
end $$;
revoke all on function public.cardforge_reserve_pipeline_media_correction_upload(text,uuid,uuid,timestamptz,text,jsonb) from public,anon,authenticated;
grant execute on function public.cardforge_reserve_pipeline_media_correction_upload(text,uuid,uuid,timestamptz,text,jsonb) to service_role;
commit;
