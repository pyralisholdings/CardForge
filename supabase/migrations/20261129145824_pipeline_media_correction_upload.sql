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
  -- Receipts retain identities after the existing Trash owner purges a row.
  -- Restricting foreign keys here would strand a purge after Storage deletion.
  lineage_id uuid not null,
  parent_submission_id uuid not null,
  contributor_id text not null check (btrim(contributor_id) <> ''),
  reviewed_at timestamptz not null,
  parent_version text not null check (parent_version ~ '^[a-f0-9]{32}$'),
  descriptor jsonb not null check (jsonb_typeof(descriptor) = 'object'),
  expected_sha256 text not null check (expected_sha256 ~ '^[a-f0-9]{64}$'),
  upload_state text not null default 'pending' check (upload_state in ('pending','owned','cleanup_committed','cleanup_completed')),
  cleanup_token uuid,
  storage_path text not null unique,
  candidate_submission_id uuid,
  source_sha256 text check (source_sha256 is null or source_sha256 ~ '^[a-f0-9]{64}$'),
  registry_asset_id text,
  registry_version text,
  created_at timestamptz not null default now(),
  unique (contributor_id, id),
  check ((upload_state='pending' and candidate_submission_id is null and source_sha256 is null and cleanup_token is null)
    or (upload_state='owned' and candidate_submission_id is not null and source_sha256 is not null and source_sha256=expected_sha256 and cleanup_token is null)
    or (upload_state in ('cleanup_committed','cleanup_completed') and candidate_submission_id is null and source_sha256 is null and cleanup_token is not null)),
  check (storage_path = 'pipeline-revision-v1/' || id::text || '/source.' || (descriptor->>'transportExtension'))
);
-- Server commands are the only owner. No direct client table or bucket access.
alter table public.cardforge_pipeline_revision_uploads enable row level security;
revoke all on public.cardforge_pipeline_revision_uploads from public, anon, authenticated;
grant select, insert, update on public.cardforge_pipeline_revision_uploads to service_role;

create function public.cardforge_reserve_pipeline_media_correction_upload(
  p_actor text, p_attempt_id uuid, p_parent_id uuid, p_reviewed_at timestamptz,
  p_parent_version text, p_descriptor jsonb, p_expected_sha256 text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare parent public.cardforge_contributor_asset_submissions%rowtype;
  attempt public.cardforge_pipeline_revision_uploads%rowtype; object_exists boolean; path text; locked_lineage uuid;
begin
  if nullif(btrim(p_actor),'') is null or p_attempt_id is null or p_parent_id is null or p_reviewed_at is null
    or coalesce(p_parent_version,'') !~ '^[a-f0-9]{32}$' or coalesce(p_expected_sha256,'') !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_descriptor) is distinct from 'object'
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

  if parent.asset_type is distinct from p_descriptor->>'assetType'
    or parent.status not in ('submitted','voting','publish_candidate') or parent.published_at is not null
    or parent.trashed_at is not null or parent.purge_state is not null or parent.purge_claim_token is not null
    or parent.purge_claimed_at is not null or parent.owner_purge_requested_at is not null
    or parent.contributor_lifecycle_state is not null or parent.owner_status_override is not null
    or parent.editorial_review_status is distinct from 'revise' or parent.editorial_reviewed_at is distinct from p_reviewed_at
    or public.cardforge_media_parent_content_version(parent.id) is distinct from p_parent_version
    or not exists(select 1 from public.cardforge_pipeline_asset_lineages l where l.id=parent.lineage_id
      and l.revision_high_water=coalesce(parent.revision_number,0))
    or exists(select 1 from public.cardforge_contributor_asset_submissions s where s.lineage_id=parent.lineage_id
      and s.id<>parent.id and s.published_at is null and s.trashed_at is null and s.purge_state is null
      and s.status in ('draft','submitted','voting','publish_candidate'))
  then raise exception 'pipeline_upload_prior_commitment'; end if;

  select * into attempt from public.cardforge_pipeline_revision_uploads where id=p_attempt_id;
  if found then
    if attempt.contributor_id is distinct from p_actor or attempt.parent_submission_id is distinct from p_parent_id
      or attempt.reviewed_at is distinct from p_reviewed_at or attempt.parent_version is distinct from p_parent_version
      or attempt.descriptor is distinct from p_descriptor or attempt.expected_sha256 is distinct from p_expected_sha256
      or attempt.upload_state <> 'pending' then raise exception 'pipeline_upload_identity_conflict'; end if;
  else
    path := 'pipeline-revision-v1/' || p_attempt_id::text || '/source.' || (p_descriptor->>'transportExtension');
    if exists(select 1 from storage.objects where bucket_id='cardforge-pipeline-correction-sources' and name=path)
      then raise exception 'pipeline_upload_identity_conflict'; end if;
    insert into public.cardforge_pipeline_revision_uploads
      (id,lineage_id,parent_submission_id,contributor_id,reviewed_at,parent_version,descriptor,expected_sha256,storage_path)
    values (p_attempt_id,parent.lineage_id,p_parent_id,p_actor,p_reviewed_at,p_parent_version,p_descriptor,p_expected_sha256,path)
    returning * into attempt;
  end if;
  select exists(select 1 from storage.objects where bucket_id='cardforge-pipeline-correction-sources'
    and name=attempt.storage_path) into object_exists;
  return jsonb_build_object('storagePath',attempt.storage_path,'lineageId',attempt.lineage_id,'objectExists',object_exists);
end $$;
revoke all on function public.cardforge_reserve_pipeline_media_correction_upload(text,uuid,uuid,timestamptz,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.cardforge_reserve_pipeline_media_correction_upload(text,uuid,uuid,timestamptz,text,jsonb,text) to service_role;

-- Read-only exact receipt; a lost create response can be reconciled after the parent enters History.
create function public.cardforge_read_media_correction_upload(p_actor text,p_parent_id uuid,p_attempt_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.cardforge_pipeline_revision_uploads%rowtype;
begin
 select * into a from public.cardforge_pipeline_revision_uploads where id=p_attempt_id;
 if not found then return jsonb_build_object('state','absent','submissionId',null); end if;
 if a.contributor_id is distinct from p_actor or a.parent_submission_id is distinct from p_parent_id
   then raise exception 'pipeline_upload_not_permitted'; end if;
 if a.upload_state='cleanup_completed' then return jsonb_build_object('state','discarded','submissionId',null); end if;
 if a.upload_state='cleanup_committed' then return jsonb_build_object('state','cleanup_pending','submissionId',null); end if;
 if a.candidate_submission_id is not null then
   if not exists(select 1 from public.cardforge_contributor_asset_submissions where id=a.candidate_submission_id
      and contributor_id=p_actor and lineage_id=a.lineage_id and author_resubmission_parent_id=a.parent_submission_id
      and source_storage_bucket='cardforge-pipeline-correction-sources' and source_storage_path=a.storage_path)
     then raise exception 'pipeline_upload_identity_conflict'; end if;
   return jsonb_build_object('state','owned','submissionId',a.candidate_submission_id);
 end if;
 return jsonb_build_object('state',case when exists(select 1 from storage.objects where bucket_id='cardforge-pipeline-correction-sources'
   and name=a.storage_path) then 'uploaded' else 'pending' end,'submissionId',null);
end $$;
revoke all on function public.cardforge_read_media_correction_upload(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cardforge_read_media_correction_upload(text,uuid,uuid) to service_role;

-- A discard first fences creation under the lineage lock; an uncertain delete is never replayed.
create function public.cardforge_claim_media_correction_cleanup(p_actor text,p_parent_id uuid,p_attempt_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.cardforge_pipeline_revision_uploads%rowtype; t uuid;
begin
 select * into a from public.cardforge_pipeline_revision_uploads where id=p_attempt_id;
 if not found or a.contributor_id is distinct from p_actor or a.parent_submission_id is distinct from p_parent_id
   then raise exception 'pipeline_upload_not_permitted'; end if;
 perform 1 from public.cardforge_pipeline_asset_lineages where id=a.lineage_id for update nowait;
 if not found then raise exception 'pipeline_upload_prior_commitment'; end if;
 select * into a from public.cardforge_pipeline_revision_uploads where id=p_attempt_id for update nowait;
 if not found or a.contributor_id is distinct from p_actor or a.parent_submission_id is distinct from p_parent_id
   then raise exception 'pipeline_upload_not_permitted'; end if;
 if a.upload_state<>'pending' or a.candidate_submission_id is not null
   or exists(select 1 from public.cardforge_contributor_asset_submissions where source_storage_bucket='cardforge-pipeline-correction-sources' and source_storage_path=a.storage_path)
   then raise exception 'pipeline_upload_cleanup_blocked'; end if;
 t:=gen_random_uuid();
 update public.cardforge_pipeline_revision_uploads set upload_state='cleanup_committed',cleanup_token=t where id=a.id;
 return jsonb_build_object('token',t,'storagePath',a.storage_path);
end $$;
create function public.cardforge_finalize_media_correction_cleanup(p_attempt_id uuid,p_token uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
declare a public.cardforge_pipeline_revision_uploads%rowtype;
begin
 select * into a from public.cardforge_pipeline_revision_uploads where id=p_attempt_id for update nowait;
 if not found or p_token is null or a.cleanup_token is distinct from p_token or a.upload_state not in ('cleanup_committed','cleanup_completed')
   then raise exception 'pipeline_upload_identity_conflict'; end if;
 update public.cardforge_pipeline_revision_uploads set upload_state='cleanup_completed' where id=a.id;
 return true;
end $$;
revoke all on function public.cardforge_claim_media_correction_cleanup(text,uuid,uuid) from public,anon,authenticated;
revoke all on function public.cardforge_finalize_media_correction_cleanup(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cardforge_claim_media_correction_cleanup(text,uuid,uuid) to service_role;
grant execute on function public.cardforge_finalize_media_correction_cleanup(uuid,uuid) to service_role;

create function public.cardforge_guard_pipeline_revision_upload_source() returns trigger
language plpgsql security invoker set search_path='' as $$
declare a public.cardforge_pipeline_revision_uploads%rowtype;
  l public.cardforge_pipeline_asset_lineages%rowtype; r public.cardforge_asset_registry%rowtype;
begin
 if tg_op='UPDATE' and old.source_storage_bucket='cardforge-pipeline-correction-sources' then
   if row(new.id,new.lineage_id,new.contributor_id,new.asset_type,new.source_storage_bucket,new.source_storage_path,
          new.source_url,new.source_file_size_bytes,new.source_mime_type,new.source_content_sha256,new.author_resubmission_parent_id)
      is distinct from row(old.id,old.lineage_id,old.contributor_id,old.asset_type,old.source_storage_bucket,old.source_storage_path,
          old.source_url,old.source_file_size_bytes,old.source_mime_type,old.source_content_sha256,old.author_resubmission_parent_id)
   then raise exception 'pipeline_upload_identity_conflict'; end if;
   -- A correction may be published only against its captured live base. The
   -- current candidate itself is an idempotent already-published case. The
   -- existing Owner override and automatic first-publication policy remain in charge.
   if new.status='published' or new.owner_status_override='published' then
     select * into a from public.cardforge_pipeline_revision_uploads where candidate_submission_id=new.id;
     if not found or a.upload_state<>'owned' or a.lineage_id is distinct from new.lineage_id
       then raise exception 'pipeline_upload_identity_conflict'; end if;
     select * into l from public.cardforge_pipeline_asset_lineages where id=a.lineage_id for share nowait;
     if not found or l.purge_state is not null or l.catalog_trashed_at is not null
       then raise exception 'pipeline_upload_prior_commitment'; end if;
     if l.registry_asset_id is not null then
       select * into r from public.cardforge_asset_registry where asset_id=l.registry_asset_id for share nowait;
     end if;
     if r.contributor_submission_id is distinct from new.id then
       if l.registry_asset_id is distinct from a.registry_asset_id
         or (a.registry_asset_id is not null and (r.asset_id is null or r.status<>'published'
           or public.cardforge_media_registry_content_version(a.registry_asset_id) is distinct from a.registry_version
           or new.editorial_review_status is distinct from 'approved'))
         then raise exception 'pipeline_upload_prior_commitment'; end if;
     end if;
   end if;
   return new;
 end if;
 if new.source_storage_bucket='cardforge-pipeline-correction-sources' then
   if tg_op<>'INSERT' or not exists(select 1 from public.cardforge_pipeline_revision_uploads commitment
      where commitment.id=new.id and commitment.lineage_id=new.lineage_id and commitment.parent_submission_id=new.author_resubmission_parent_id
        and commitment.contributor_id=new.contributor_id and commitment.storage_path=new.source_storage_path
        and new.asset_type=commitment.descriptor->>'assetType'
        and new.source_url='/api/pipeline/'||new.id::text||'/source?format='||(commitment.descriptor->>'transportExtension')
        and new.source_file_size_bytes=(commitment.descriptor->>'fileSizeBytes')::bigint
        and new.source_mime_type=commitment.descriptor->>'mimeType')
     then raise exception 'pipeline_upload_identity_conflict'; end if;
 end if;
 return new;
end $$;
create trigger zz_pipeline_revision_upload_source_guard before insert or update on public.cardforge_contributor_asset_submissions
 for each row execute function public.cardforge_guard_pipeline_revision_upload_source();
-- Commit the validated private source and preserve the exact reviewed parent.
-- The attempt identity supplies the candidate id, so a lost response is observed
-- by the same actor and attempt rather than allocating a second revision.
create function public.cardforge_create_media_author_revision_draft(
 p_actor text, p_attempt_id uuid, p_source_sha256 text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare attempt public.cardforge_pipeline_revision_uploads%rowtype;
 parent public.cardforge_contributor_asset_submissions%rowtype; lineage public.cardforge_pipeline_asset_lineages%rowtype;
 next_revision integer; live_asset_id text; live_version text; live_revision integer;
begin
 if nullif(btrim(p_actor),'') is null or p_attempt_id is null or coalesce(p_source_sha256,'') !~ '^[a-f0-9]{64}$'
   then raise exception 'pipeline_upload_invalid'; end if;
 select * into attempt from public.cardforge_pipeline_revision_uploads where id=p_attempt_id;
 if not found or attempt.contributor_id is distinct from p_actor then raise exception 'pipeline_upload_not_permitted'; end if;
 select * into lineage from public.cardforge_pipeline_asset_lineages where id=attempt.lineage_id and purge_state is null
   and catalog_trashed_at is null and catalog_destructive_uncertainty is null for update nowait;
 if not found then raise exception 'pipeline_upload_prior_commitment'; end if;
 select * into attempt from public.cardforge_pipeline_revision_uploads where id=p_attempt_id for update nowait;
 if not found or attempt.contributor_id is distinct from p_actor then raise exception 'pipeline_upload_not_permitted'; end if;
 if attempt.upload_state in ('cleanup_committed','cleanup_completed') then raise exception 'pipeline_upload_cleanup_committed'; end if;
 if attempt.expected_sha256 is distinct from p_source_sha256 then raise exception 'pipeline_upload_identity_conflict'; end if;
 if attempt.candidate_submission_id is not null then
   if attempt.source_sha256 is distinct from p_source_sha256 or not exists (
     select 1 from public.cardforge_contributor_asset_submissions s where s.id=attempt.candidate_submission_id
       and s.contributor_id=p_actor and s.lineage_id=attempt.lineage_id and s.author_resubmission_parent_id=attempt.parent_submission_id
       and s.source_storage_bucket='cardforge-pipeline-correction-sources' and s.source_storage_path=attempt.storage_path
   ) then raise exception 'pipeline_upload_identity_conflict'; end if;
   return attempt.candidate_submission_id;
 end if;
 select * into parent from public.cardforge_contributor_asset_submissions where id=attempt.parent_submission_id for update nowait;
 if not found or parent.contributor_id is distinct from p_actor or parent.lineage_id is distinct from attempt.lineage_id
   or parent.asset_type is distinct from attempt.descriptor->>'assetType'
   or parent.status not in ('submitted','voting','publish_candidate') or parent.published_at is not null
   or parent.trashed_at is not null or parent.purge_state is not null or parent.purge_claim_token is not null
   or parent.purge_claimed_at is not null or parent.owner_purge_requested_at is not null
   or parent.contributor_lifecycle_state is not null or parent.owner_status_override is not null
   or parent.editorial_review_status is distinct from 'revise' or parent.editorial_reviewed_at is distinct from attempt.reviewed_at
   or public.cardforge_media_parent_content_version(parent.id) is distinct from attempt.parent_version
   or not exists(select 1 from public.cardforge_pipeline_asset_lineages l where l.id=parent.lineage_id and l.revision_high_water=coalesce(parent.revision_number,0))
   or exists(select 1 from public.cardforge_contributor_asset_submissions s where s.lineage_id=parent.lineage_id and s.id<>parent.id
     and s.published_at is null and s.trashed_at is null and s.purge_state is null and s.status in ('draft','submitted','voting','publish_candidate'))
   or not exists(select 1 from storage.objects where bucket_id='cardforge-pipeline-correction-sources' and name=attempt.storage_path)
 then raise exception 'pipeline_upload_prior_commitment'; end if;
 live_asset_id:=lineage.registry_asset_id;
 if live_asset_id is not null then
   perform 1 from public.cardforge_asset_registry where asset_id=live_asset_id and status='published' for share nowait;
   if not found then raise exception 'pipeline_upload_prior_commitment'; end if;
   live_version:=public.cardforge_media_registry_content_version(live_asset_id);
   select coalesce(revision_number,1) into live_revision from public.cardforge_contributor_asset_submissions
     where id=(select contributor_submission_id from public.cardforge_asset_registry where asset_id=live_asset_id)
       and lineage_id=attempt.lineage_id and contributor_id=p_actor;
   if live_version is null or live_revision is null then raise exception 'pipeline_upload_prior_commitment'; end if;
 end if;
 -- Older ordinary media submissions have no stored ordinal; they are the
 -- conceptual first revision and retain their exact original row unchanged.
 next_revision := greatest(coalesce(parent.revision_number,1),lineage.revision_high_water) + 1;
 update public.cardforge_contributor_asset_submissions set status='archived',automated_status='archived',
   calculated_access_tier='hidden',automated_access_tier='hidden',decision_reason='superseded_revision',
   tier_decision_reason='superseded_revision',author_review_history=jsonb_build_object(
     'reviewStatus',parent.editorial_review_status,'authorNote',nullif(parent.author_review_note,''),'reviewedAt',parent.editorial_reviewed_at)
   where id=parent.id;
 update public.cardforge_pipeline_asset_lineages set revision_high_water=next_revision where id=attempt.lineage_id;
 insert into public.cardforge_contributor_asset_submissions (
   id,lineage_id,contributor_id,contributor_email,asset_type,name,description,preview_url,source_url,
   source_file_size_bytes,source_mime_type,source_storage_bucket,source_storage_path,source_content_sha256,
   requested_studio_destination,specialty_tags,use_case_tags,semantic_role,visual_family,variant_kind,variant_label,compatibility_tags,source_notes,
   status,automated_status,calculated_access_tier,automated_access_tier,target_registry_asset_id,base_revision_number,revision_number,submission_key,
   editorial_review_status,editorial_review_note,editorial_reviewed_by,editorial_reviewed_at,published_at,
   author_resubmission_parent_id,author_resubmission_fingerprint,author_resubmission_parent_reviewed_at,author_resubmission_parent_version
 ) values (
   attempt.id,parent.lineage_id,parent.contributor_id,parent.contributor_email,parent.asset_type,parent.name,parent.description,
   '/api/pipeline/'||attempt.id::text||'/source?format='||(attempt.descriptor->>'transportExtension'),
   '/api/pipeline/'||attempt.id::text||'/source?format='||(attempt.descriptor->>'transportExtension'), (attempt.descriptor->>'fileSizeBytes')::bigint,attempt.descriptor->>'mimeType',
   'cardforge-pipeline-correction-sources',attempt.storage_path,null,
   parent.requested_studio_destination,parent.specialty_tags,parent.use_case_tags,parent.semantic_role,parent.visual_family,parent.variant_kind,parent.variant_label,parent.compatibility_tags,parent.source_notes,
   'draft','voting','contributor','contributor',coalesce(live_asset_id,parent.target_registry_asset_id),coalesce(live_revision,parent.base_revision_number),next_revision,attempt.id::text,
   'pending','',null,null,null,parent.id,p_source_sha256,attempt.reviewed_at,attempt.parent_version
 );
 update public.cardforge_pipeline_revision_uploads set candidate_submission_id=attempt.id,source_sha256=p_source_sha256,upload_state='owned',
   registry_asset_id=live_asset_id,registry_version=live_version where id=attempt.id;
 return attempt.id;
end $$;
revoke all on function public.cardforge_create_media_author_revision_draft(text,uuid,text) from public,anon,authenticated;
grant execute on function public.cardforge_create_media_author_revision_draft(text,uuid,text) to service_role;
-- Recheck the retained parent, exact source and live registry before resubmitting.
create function public.cardforge_submit_media_author_revision_draft(p_actor text,p_submission_id uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare attempt public.cardforge_pipeline_revision_uploads%rowtype;
 child public.cardforge_contributor_asset_submissions%rowtype; parent public.cardforge_contributor_asset_submissions%rowtype;
 lineage public.cardforge_pipeline_asset_lineages%rowtype;
begin
 select * into attempt from public.cardforge_pipeline_revision_uploads where candidate_submission_id=p_submission_id;
 if not found or attempt.contributor_id is distinct from p_actor then raise exception 'pipeline_upload_not_permitted'; end if;
 select * into lineage from public.cardforge_pipeline_asset_lineages where id=attempt.lineage_id
   and purge_state is null and catalog_trashed_at is null and catalog_destructive_uncertainty is null for update nowait;
 if not found then raise exception 'pipeline_upload_prior_commitment'; end if;
 select * into attempt from public.cardforge_pipeline_revision_uploads where id=attempt.id for update nowait;
 select * into child from public.cardforge_contributor_asset_submissions where id=p_submission_id for update nowait;
 if not found or child.contributor_id is distinct from p_actor or child.lineage_id is distinct from attempt.lineage_id
   or child.author_resubmission_parent_id is distinct from attempt.parent_submission_id
   or child.source_storage_bucket is distinct from 'cardforge-pipeline-correction-sources'
   or child.source_storage_path is distinct from attempt.storage_path or attempt.source_sha256 is null
   then raise exception 'pipeline_upload_identity_conflict'; end if;
 if child.status in ('submitted','voting','publish_candidate') and child.submitted_at is not null then return child.id; end if;
 if child.status<>'draft' or child.trashed_at is not null or child.purge_state is not null
   or lineage.revision_high_water is distinct from child.revision_number
   or not exists(select 1 from storage.objects where bucket_id='cardforge-pipeline-correction-sources' and name=attempt.storage_path)
   then raise exception 'pipeline_upload_prior_commitment'; end if;
 select * into parent from public.cardforge_contributor_asset_submissions where id=attempt.parent_submission_id for update nowait;
 if not found or parent.contributor_id is distinct from p_actor or parent.lineage_id is distinct from child.lineage_id
   or parent.status<>'archived' or parent.decision_reason<>'superseded_revision'
   or parent.trashed_at is not null or parent.purge_state is not null or parent.published_at is not null
   or parent.purge_claim_token is not null or parent.purge_claimed_at is not null or parent.owner_purge_requested_at is not null
   or parent.owner_status_override is not null or parent.contributor_lifecycle_state is not null
   or parent.editorial_review_status is distinct from 'revise' or parent.editorial_reviewed_at is distinct from attempt.reviewed_at
   or public.cardforge_media_parent_content_version(parent.id) is distinct from attempt.parent_version
   then raise exception 'pipeline_upload_prior_commitment'; end if;
 if lineage.registry_asset_id is distinct from attempt.registry_asset_id
   or (attempt.registry_asset_id is not null and (public.cardforge_media_registry_content_version(attempt.registry_asset_id) is distinct from attempt.registry_version
     or not exists(select 1 from public.cardforge_asset_registry where asset_id=attempt.registry_asset_id and status='published')))
   then raise exception 'pipeline_upload_prior_commitment'; end if;
 update public.cardforge_contributor_asset_submissions set status='submitted',automated_status='voting',
   decision_reason='media_submitted_for_review',submitted_at=pg_catalog.now() where id=child.id;
 return child.id;
end $$;
revoke all on function public.cardforge_submit_media_author_revision_draft(text,uuid) from public,anon,authenticated;
grant execute on function public.cardforge_submit_media_author_revision_draft(text,uuid) to service_role;
commit;
