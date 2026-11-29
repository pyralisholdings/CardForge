-- Only the existing verified disposable native runner; no Storage I/O.
begin;
set local role service_role;
set local lock_timeout='5s';
set local statement_timeout='30s';
create function pg_temp.upload_request(actor text,path text) returns jsonb language sql as $$
 select jsonb_build_object('contributor_id',actor,'contributor_email',null,'asset_type','icons',
 'requested_studio_destination','element.icon','specialty_tags',jsonb_build_array('general'),'use_case_tags','[]'::jsonb,
 'semantic_role','icon','visual_family',null,'variant_kind','base','variant_label',null,'compatibility_tags','[]'::jsonb,
 'name','Native upload proof','description','','source_notes','','preview_url','https://example.invalid/storage/v1/object/public/cardforge-contributor-assets/'||path,
 'source_url','https://example.invalid/storage/v1/object/public/cardforge-contributor-assets/'||path,
 'source_file_size_bytes',100,'source_mime_type','image/svg+xml','source_storage_bucket','cardforge-contributor-assets','source_storage_path',path,
 'status','voting','automated_status','voting','owner_status_override',null,'calculated_access_tier','contributor','automated_access_tier','contributor',
 'owner_access_tier_override',null,'quality_score',0,'tier_decision_reason','needs_more_votes','positive_votes',0,'negative_votes',0);
$$;
do $$
declare
 descriptor jsonb:='{"assetType":"icons","fileName":"proof.svg","fileSizeBytes":100,"mimeType":"image/svg+xml","transportExtension":"cfsvg"}';
 reservation jsonb; path text; line uuid; request jsonb; commitment jsonb; token uuid; receipt uuid; sibling uuid; snapshot jsonb;
 cleanup_path text; cleanup_token uuid; second_path text; second_id uuid; claim uuid; legacy_line uuid:=gen_random_uuid();
begin
 if exists(select 1 from public.cardforge_asset_registry) then raise exception 'upload_fixture_requires_isolated_empty_catalog'; end if;
 if has_function_privilege('anon','public.cardforge_claim_pipeline_upload_cleanup(text,text)','EXECUTE')
   or has_function_privilege('authenticated','public.cardforge_reserve_pipeline_upload(text,jsonb)','EXECUTE') then raise exception 'upload_privilege_regression'; end if;
 reservation:=public.cardforge_reserve_pipeline_upload('upload-proof',descriptor); path:=reservation->>'storagePath';line:=(reservation->>'lineageId')::uuid;
 if path<>'pipeline-owned-v1/'||line::text||'/source.cfsvg' then raise exception 'raw_svg_transport_regression'; end if;
 request:=pg_temp.upload_request('upload-proof',path);
 begin
  perform public.cardforge_prepare_pipeline_upload_submission('different',path,descriptor,request,true);
  raise exception 'wrong_actor_admitted';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_not_permitted' then raise; end if; end;
 commitment:=public.cardforge_prepare_pipeline_upload_submission('upload-proof',path,descriptor,request,true); token:=(commitment->>'token')::uuid;
 begin
  perform public.cardforge_claim_pipeline_upload_cleanup('upload-proof',path); raise exception 'cleanup_crossed_submission';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_cleanup_blocked' then raise; end if; end;
 begin
  perform public.cardforge_prepare_pipeline_upload_submission('upload-proof',path,descriptor,request,true); raise exception 'second_normalization_authority';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_submission_uncertain' then raise; end if; end;
 receipt:=public.cardforge_commit_pipeline_upload_submission(path,token,request);
 if public.cardforge_commit_pipeline_upload_submission(path,token,request)<>receipt then raise exception 'lost_response_duplicate_receipt'; end if;
 if public.cardforge_prepare_pipeline_upload_submission('upload-proof',path,descriptor,request,false)->>'state'<>'owned' then raise exception 'committed_retry_unconfirmed'; end if;
 if (select count(*) from public.cardforge_contributor_asset_submissions where lineage_id=line)<>1 then raise exception 'duplicate_submission'; end if;
 begin
  perform public.cardforge_prepare_pipeline_upload_submission('upload-proof',path,descriptor,request||'{"name":"changed"}',false); raise exception 'changed_retry_admitted';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_identity_conflict' then raise; end if; end;
 begin
  update public.cardforge_contributor_asset_submissions set source_storage_path='other' where id=receipt; raise exception 'source_escaped_ownership';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_identity_conflict' then raise; end if; end;
 begin
  insert into public.cardforge_contributor_asset_submissions(contributor_id,asset_type,name,source_url)
   values('upload-proof','icons','URL-only bypass',request->>'source_url'); raise exception 'url_only_bypass';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_identity_conflict' then raise; end if; end;
 -- A same-lineage presentation revision may retain the source, but its expiry
 -- cannot delete the original revision's exact object.
 insert into public.cardforge_contributor_asset_submissions(lineage_id,contributor_id,asset_type,name,source_url,source_storage_bucket,source_storage_path,
  status,trashed_at,purge_after,trash_reason)
 values(line,'upload-proof','icons','Shared source',request->>'source_url','cardforge-contributor-assets',path,'archived',now()-interval '32 days',now()-interval '1 day','expired') returning id into sibling;
 if exists(select 1 from public.cardforge_claim_pipeline_revision_purge_target(sibling)) then raise exception 'shared_source_purge_claimed'; end if;

 update public.cardforge_pipeline_asset_lineages set registry_asset_id='native-upload-proof',revision_high_water=1 where id=line;
 insert into public.cardforge_asset_registry(asset_id,name,asset_type,url,status,access_tier,library_source,contributor_submission_id)
 values('native-upload-proof','Native upload proof','icon',request->>'source_url','published','free','contributor',receipt);
 update public.cardforge_contributor_asset_submissions set status='published',editorial_review_status='approved',published_at=now(),revision_number=1,
  registry_asset_id='native-upload-proof',target_registry_asset_id='native-upload-proof' where id=receipt;
 snapshot:=public.cardforge_read_catalog_trash(receipt);
 if snapshot->'entryReasons'<>'[]'::jsonb then raise exception 'fresh_owned_source_not_eligible: %',snapshot; end if;
 snapshot:=public.cardforge_change_catalog_trash('upload-owner','trash',snapshot->'state');
 if snapshot->'reasons'='[]'::jsonb then raise exception 'upload_proof_enabled_expiry'; end if;
 perform public.cardforge_change_catalog_trash('upload-owner','restore',snapshot->'state');

 -- SQL finalization proof only: this synthetic database has no Storage bytes.
 -- Both automatic cleanup paths must retain the exact-source tombstone.
 perform public.cardforge_prepare_contributor_asset_purge(receipt,'Native upload proof');
 if not public.cardforge_finalize_contributor_asset_purge(receipt) then raise exception 'whole_lineage_finalizer_failed'; end if;
 if exists(select 1 from public.cardforge_contributor_asset_submissions where lineage_id=line)
   or exists(select 1 from public.cardforge_asset_registry where asset_id='native-upload-proof')
   or not exists(select 1 from public.cardforge_pipeline_asset_lineages where id=line and upload_source_path=path
     and catalog_destructive_uncertainty='lineage_purge_committed') then raise exception 'whole_lineage_source_history_lost'; end if;

 cleanup_path:=public.cardforge_reserve_pipeline_upload('upload-proof',descriptor)->>'storagePath';
 cleanup_token:=public.cardforge_claim_pipeline_upload_cleanup('upload-proof',cleanup_path);
 if not exists(select 1 from public.cardforge_pipeline_asset_lineages where upload_source_path=cleanup_path
   and upload_contributor_id='upload-proof' and upload_descriptor=descriptor
   and upload_state='cleanup_committed' and upload_operation_token=cleanup_token) then raise exception 'cleanup_commit_receipt_missing'; end if;
 -- Deliberately omit finalization: response loss, Storage uncertainty and failed
 -- finalization all retain the same committed exclusion, regardless of age.
 update public.cardforge_pipeline_asset_lineages set created_at=now()-interval '1 year' where upload_source_path=cleanup_path;
 begin
  perform public.cardforge_claim_pipeline_upload_cleanup('upload-proof',cleanup_path); raise exception 'lease_reissued';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_cleanup_blocked' then raise; end if; end;
 begin
  perform public.cardforge_prepare_pipeline_upload_submission('upload-proof',cleanup_path,descriptor,pg_temp.upload_request('upload-proof',cleanup_path),true); raise exception 'cleanup_source_reused';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_cleanup_committed' then raise; end if; end;
 perform public.cardforge_finalize_pipeline_upload_cleanup(cleanup_path,cleanup_token);
 if not exists(select 1 from public.cardforge_pipeline_asset_lineages where upload_source_path=cleanup_path
   and upload_contributor_id='upload-proof' and upload_descriptor=descriptor
   and upload_state='cleanup_completed' and upload_operation_token=cleanup_token) then raise exception 'completed_cleanup_receipt_missing'; end if;
 begin
  perform public.cardforge_prepare_pipeline_upload_submission('upload-proof',cleanup_path,descriptor,pg_temp.upload_request('upload-proof',cleanup_path),true); raise exception 'late_signed_upload_recycled_path';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_cleanup_committed' then raise; end if; end;
 begin
  delete from public.cardforge_pipeline_asset_lineages where upload_source_path=cleanup_path; raise exception 'commitment_erased';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_history_retained' then raise; end if; end;

 second_path:=public.cardforge_reserve_pipeline_upload('upload-proof',descriptor)->>'storagePath';
 request:=pg_temp.upload_request('upload-proof',second_path);
 token:=(public.cardforge_prepare_pipeline_upload_submission('upload-proof',second_path,descriptor,request,true)->>'token')::uuid;
 second_id:=public.cardforge_commit_pipeline_upload_submission(second_path,token,request);
 update public.cardforge_contributor_asset_submissions set status='archived',trashed_at=now()-interval '32 days',purge_after=now()-interval '1 day',trash_reason='expired' where id=second_id;
 select claim_token into claim from public.cardforge_claim_pipeline_revision_purge_target(second_id);
 if claim is null then raise exception 'existing_revision_claim_disabled'; end if;
 begin
  perform public.cardforge_prepare_pipeline_upload_submission('upload-proof',second_path,descriptor,request,false); raise exception 'prior_worker_ignored';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_prior_commitment' then raise; end if; end;
 begin
  perform public.cardforge_claim_pipeline_upload_cleanup('upload-proof',second_path); raise exception 'prior_worker_cleanup';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_cleanup_blocked' then raise; end if; end;
 if not public.cardforge_finalize_pipeline_revision_purge(second_id,claim) then raise exception 'owned_source_finalizer_failed'; end if;
 if exists(select 1 from public.cardforge_contributor_asset_submissions where id=second_id)
   or not exists(select 1 from public.cardforge_pipeline_asset_lineages where upload_source_path=second_path
     and upload_submission_id=second_id and catalog_destructive_uncertainty='revision_purge_committed') then
   raise exception 'finalizer_erased_durable_source_history'; end if;
 insert into public.cardforge_pipeline_asset_lineages(id,catalog_destructive_uncertainty) values(legacy_line,'legacy_destructive_history_unverified');
 begin
  update public.cardforge_pipeline_asset_lineages set upload_source_path='pipeline-owned-v1/'||legacy_line::text||'/source.cfsvg',
   upload_contributor_id='upload-proof',upload_descriptor=descriptor,upload_state='pending' where id=legacy_line; raise exception 'legacy_cohort_fabricated';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_legacy_uncertainty' then raise; end if; end;
 raise notice 'PASS exact-source upload reservation, response-loss receipt, cleanup commitment, shared source retention, positive new cohort, legacy and prior worker fences';
end $$;

-- Uses only the disposable transaction's Storage metadata stub; real file I/O
-- and browser recovery are proved separately, never inferred from this fixture.
do $$
declare descriptor jsonb:='{"assetType":"icons","fileName":"proof.svg","fileSizeBytes":100,"mimeType":"image/svg+xml","transportExtension":"cfsvg"}';
  parent uuid; child uuid:=gen_random_uuid(); attempt uuid:=child; path text; request jsonb; token uuid;
  review_time timestamptz:=now(); version text; draft_lineage uuid; prior_high_water integer; digest text:=repeat('a',64); reservation jsonb; cleanup jsonb;
  abandoned uuid:=gen_random_uuid(); unreserved uuid:=gen_random_uuid(); claim uuid; evidence jsonb; facts jsonb:='{"technicalTrace":"Exact file inspected","creatorFacts":null,"rightsFacts":"Original rights","aiFacts":null}'::jsonb;
begin
 if has_function_privilege('anon','public.cardforge_create_media_author_revision_draft(text,uuid,text)','EXECUTE')
   or has_function_privilege('authenticated','public.cardforge_reserve_pipeline_media_correction_upload(text,uuid,uuid,timestamptz,text,jsonb,text)','EXECUTE')
   then raise exception 'private_correction_privilege_regression'; end if;
 path:=public.cardforge_reserve_pipeline_upload('media-author',descriptor)->>'storagePath';
 request:=pg_temp.upload_request('media-author',path);
 token:=(public.cardforge_prepare_pipeline_upload_submission('media-author',path,descriptor,request,true)->>'token')::uuid;
 parent:=public.cardforge_commit_pipeline_upload_submission(path,token,request);
 update public.cardforge_contributor_asset_submissions set editorial_review_status='revise',editorial_reviewed_at=review_time where id=parent;
 update public.cardforge_contributor_asset_submissions set author_review_note='Author-facing feedback' where id=parent;
 version:=public.cardforge_media_parent_content_version(parent);
 reservation:=public.cardforge_reserve_pipeline_media_correction_upload('media-author',attempt,parent,review_time,version,descriptor,digest);
 if public.cardforge_reserve_pipeline_media_correction_upload('media-author',attempt,parent,review_time,version,descriptor,digest) is distinct from reservation
   then raise exception 'private_attempt_retry_changed'; end if;
 begin
   perform public.cardforge_reserve_pipeline_media_correction_upload('other',attempt,parent,review_time,version,descriptor,digest);
   raise exception 'private_attempt_wrong_actor';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_not_permitted' then raise; end if; end;
 insert into storage.objects(bucket_id,name) values('cardforge-pipeline-correction-sources',reservation->>'storagePath');
 if public.cardforge_create_media_author_revision_draft('media-author',attempt,digest)<>child then raise exception 'private_draft_wrong_id'; end if;
 if public.cardforge_create_media_author_revision_draft('media-author',attempt,digest)<>child then raise exception 'private_draft_retry_changed'; end if;
 if not exists(select 1 from public.cardforge_contributor_asset_submissions where id=parent and status='archived'
   and source_storage_path=path and author_review_history->>'authorNote'='Author-facing feedback') then raise exception 'private_draft_parent_changed'; end if;
 if not exists(select 1 from public.cardforge_contributor_asset_submissions where id=child and status='draft'
   and revision_number=2 and lineage_id=(select lineage_id from public.cardforge_contributor_asset_submissions where id=parent)
   and source_storage_bucket='cardforge-pipeline-correction-sources') then raise exception 'private_draft_wrong_lineage'; end if;
 begin
   update public.cardforge_contributor_asset_submissions set source_storage_path='changed' where id=child;
   raise exception 'private_source_mutable';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_identity_conflict' then raise; end if; end;
 -- A retained draft superseded by a later lineage revision stays private.
 select lineage_id into draft_lineage from public.cardforge_contributor_asset_submissions where id=child;
 select revision_high_water into prior_high_water from public.cardforge_pipeline_asset_lineages where id=draft_lineage;
 update public.cardforge_pipeline_asset_lineages set revision_high_water=prior_high_water+1 where id=draft_lineage;
 begin
   perform public.cardforge_submit_media_author_revision_draft('media-author',child);
   raise exception 'stale_parent_submitted';
 exception when raise_exception then if sqlerrm<>'pipeline_correction_base_changed' then raise; end if; end;
 update public.cardforge_pipeline_asset_lineages set revision_high_water=prior_high_water where id=draft_lineage;
 if public.cardforge_submit_media_author_revision_draft('media-author',child)<>child then raise exception 'private_submit_failed'; end if;
 if public.cardforge_submit_media_author_revision_draft('media-author',child)<>child then raise exception 'private_submit_retry_changed'; end if;
 if public.cardforge_read_media_correction_upload('media-author',parent,attempt)->>'state'<>'owned' then raise exception 'private_receipt_missing'; end if;
 begin
   perform public.cardforge_claim_media_correction_cleanup('media-author',parent,attempt); raise exception 'owned_candidate_cancelled';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_cleanup_blocked' then raise; end if; end;
 evidence:=public.cardforge_read_source_review_evidence(child);
 if evidence->>'canRecord'<>'true' then raise exception 'private_source_evidence_unavailable'; end if;
 evidence:=public.cardforge_record_source_review_evidence(child,facts,evidence->>'candidateVersion',0,'proof-reviewer');
 if evidence->'evidence'->>'version'<>'1' then raise exception 'private_source_evidence_not_saved'; end if;
 begin
   perform public.cardforge_set_contributor_asset_editorial_review(child,'approved','Reviewed exact file','proof-reviewer',0);
   raise exception 'stale_private_evidence_accepted';
 exception when raise_exception then if sqlerrm<>'editorial_review_evidence_conflict' then raise; end if; end;
 -- A retained receipt must not block the existing Storage-then-row purge.
 update public.cardforge_contributor_asset_submissions set status='archived',trashed_at=now()-interval '32 days',
   purge_after=now()-interval '1 day',trash_reason='expired' where id=child;
 select claim_token into claim from public.cardforge_claim_pipeline_revision_purge_target(child);
 if claim is null then raise exception 'private_revision_purge_not_claimed'; end if;
 -- Simulate the processor's successful Storage step without modifying Storage
 -- metadata; this transaction is rolled back and does not prove file deletion.
 if not public.cardforge_finalize_pipeline_revision_purge(child,claim) then raise exception 'private_revision_purge_blocked'; end if;
 if not exists(select 1 from public.cardforge_pipeline_revision_uploads where id=attempt and candidate_submission_id=child)
   then raise exception 'private_receipt_erased'; end if;
 -- A second exact upload can be fenced for discard without replaying deletion.
 path:=public.cardforge_reserve_pipeline_upload('cleanup-author',descriptor)->>'storagePath';
 request:=pg_temp.upload_request('cleanup-author',path);
 token:=(public.cardforge_prepare_pipeline_upload_submission('cleanup-author',path,descriptor,request,true)->>'token')::uuid;
 parent:=public.cardforge_commit_pipeline_upload_submission(path,token,request);
 update public.cardforge_contributor_asset_submissions set editorial_review_status='revise',editorial_reviewed_at=review_time where id=parent;
 version:=public.cardforge_media_parent_content_version(parent);
 if public.cardforge_fence_unreserved_media_correction('cleanup-author',unreserved,parent,review_time,version,descriptor,digest)->>'state'<>'discarded'
   then raise exception 'unreserved_attempt_not_fenced'; end if;
 begin
   perform public.cardforge_reserve_pipeline_media_correction_upload('cleanup-author',unreserved,parent,review_time,version,descriptor,digest);
   raise exception 'late_unreserved_attempt_minted_upload';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_identity_conflict' then raise; end if; end;
 begin
   perform public.cardforge_fence_unreserved_media_correction('other',unreserved,parent,review_time,version,descriptor,digest);
   raise exception 'unreserved_attempt_wrong_actor';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_not_permitted' then raise; end if; end;
 reservation:=public.cardforge_reserve_pipeline_media_correction_upload('cleanup-author',abandoned,parent,review_time,version,descriptor,digest);
 -- A completed ordinary upload remains private and retained on cancellation.
 -- This metadata stub does not exercise an already-issued URL after cancellation.
 insert into storage.objects(bucket_id,name) values('cardforge-pipeline-correction-sources',reservation->>'storagePath');
 cleanup:=public.cardforge_claim_media_correction_cleanup('cleanup-author',parent,abandoned);
 if cleanup is distinct from '{"cancelled":true,"cleanupPending":true}'::jsonb then raise exception 'cancellation_receipt_wrong'; end if;
 if public.cardforge_claim_media_correction_cleanup('cleanup-author',parent,abandoned) is distinct from cleanup then raise exception 'cancellation_retry_changed'; end if;
 if public.cardforge_read_media_correction_upload('cleanup-author',parent,abandoned)->>'state'<>'cancelled' then raise exception 'cancellation_fence_missing'; end if;
 if not exists(select 1 from public.cardforge_pipeline_revision_uploads where id=abandoned and upload_state='cleanup_committed')
   or not exists(select 1 from storage.objects where bucket_id='cardforge-pipeline-correction-sources' and name=reservation->>'storagePath')
   then raise exception 'cancellation_falsely_confirmed_removal'; end if;
 begin
   perform public.cardforge_create_media_author_revision_draft('cleanup-author',abandoned,digest); raise exception 'cleanup_fence_crossed';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_cleanup_committed' then raise; end if; end;
 raise notice 'PASS private correction source ownership, author history, resubmission, purge compatibility and cleanup receipt';
end $$;

-- A reviewed correction in a live lineage must not replace its published file.
do $$
declare line uuid:=gen_random_uuid(); live_id uuid:=gen_random_uuid(); parent uuid:=gen_random_uuid(); child uuid:=gen_random_uuid();
 asset text:='correction-live-'||line::text; reviewed timestamptz:=now(); version text; reservation jsonb; digest text:=repeat('b',64); old_metadata jsonb; evidence jsonb;
 descriptor jsonb:='{"assetType":"icons","fileName":"proof.svg","fileSizeBytes":100,"mimeType":"image/svg+xml","transportExtension":"cfsvg"}';
begin
 insert into public.cardforge_pipeline_asset_lineages(id,registry_asset_id,revision_high_water) values(line,asset,2);
 insert into public.cardforge_asset_registry(asset_id,name,asset_type,url,status,access_tier,library_source,metadata,studio_destinations,studio_routing_mode,studio_sort_order,studio_featured)
 values(asset,'Live correction proof','icon','https://example.invalid/live.svg','published','free','contributor',
   '{"tileMode":"stretch","seamless":false,"allowedTargets":["icon"],"defaultOpacity":37,"defaultScale":125}'::jsonb,
   array['element.icon']::text[],'owner',7,true);
 insert into public.cardforge_contributor_asset_submissions(id,lineage_id,contributor_id,asset_type,name,status,editorial_review_status,
   calculated_access_tier,registry_asset_id,target_registry_asset_id,revision_number,published_at,source_url)
 values(live_id,line,'live-correction-author','icons','Published original','published','approved','free',asset,asset,1,now(),'https://example.invalid/live.svg');
 update public.cardforge_asset_registry set contributor_submission_id=live_id where asset_id=asset;
 insert into public.cardforge_contributor_asset_submissions(id,lineage_id,contributor_id,asset_type,name,status,editorial_review_status,
   editorial_reviewed_at,author_review_note,calculated_access_tier,target_registry_asset_id,base_revision_number,revision_number,source_url)
 values(parent,line,'live-correction-author','icons','Reviewed correction','voting','revise',reviewed,'Review note','contributor',asset,1,2,'https://example.invalid/reviewed.svg');
 version:=public.cardforge_media_parent_content_version(parent);
 reservation:=public.cardforge_reserve_pipeline_media_correction_upload('live-correction-author',child,parent,reviewed,version,descriptor,digest);
 insert into storage.objects(bucket_id,name) values('cardforge-pipeline-correction-sources',reservation->>'storagePath');
 if public.cardforge_create_media_author_revision_draft('live-correction-author',child,digest)<>child then raise exception 'live_correction_draft_failed'; end if;
 if public.cardforge_submit_media_author_revision_draft('live-correction-author',child)<>child then raise exception 'live_correction_submit_failed'; end if;
 if not exists(select 1 from public.cardforge_asset_registry where asset_id=asset and contributor_submission_id=live_id and url='https://example.invalid/live.svg')
   or not exists(select 1 from public.cardforge_contributor_asset_submissions where id=live_id and status='published' and source_url='https://example.invalid/live.svg')
   then raise exception 'live_source_or_pointer_changed'; end if;
 if not exists(select 1 from public.cardforge_contributor_asset_submissions where id=child and status='submitted' and lineage_id=line and revision_number=3)
   then raise exception 'live_correction_wrong_revision'; end if;
 select metadata into old_metadata from public.cardforge_asset_registry where asset_id=asset;
 begin
   update public.cardforge_contributor_asset_submissions set status='published',owner_status_override='published',editorial_review_status='approved' where id=child;
   raise exception 'unreviewed_live_correction_published';
 exception when raise_exception then if sqlerrm<>'pipeline_upload_prior_commitment' then raise; end if; end;
 update public.cardforge_asset_registry set metadata=coalesce(metadata,'{}'::jsonb)||'{"fixtureBaseChanged":true,"tileMode":"unsupported"}'::jsonb where asset_id=asset;
 evidence:=public.cardforge_read_source_review_evidence(child);
 if not (evidence->'compatibilityIssues' ? 'published_base') then raise exception 'changed_base_not_visible_during_review'; end if;
 if not (evidence->'compatibilityIssues' ? 'metadata.tileMode') then raise exception 'incompatible_presentation_not_visible_during_review'; end if;
 update public.cardforge_contributor_asset_submissions set editorial_review_status='approved' where id=child;
 begin
   update public.cardforge_contributor_asset_submissions set status='published',owner_status_override='published',editorial_review_status='approved' where id=child;
   raise exception 'live_correction_ignored_changed_base';
 exception when raise_exception then if sqlerrm<>'pipeline_correction_incompatible' then raise; end if; end;
 if not exists(select 1 from public.cardforge_asset_registry where asset_id=asset and contributor_submission_id=live_id and url='https://example.invalid/live.svg')
   then raise exception 'live_correction_changed_pointer_on_conflict'; end if;
 update public.cardforge_asset_registry set metadata=old_metadata where asset_id=asset;
 update public.cardforge_contributor_asset_submissions set status='published',owner_status_override='published' where id=child;
 perform public.cardforge_sync_contributor_asset_registry(child);
 if not exists(select 1 from public.cardforge_asset_registry where asset_id=asset and contributor_submission_id=child
   and metadata->>'tileMode'='stretch' and metadata->>'seamless'='false' and metadata->>'defaultOpacity'='37'
   and metadata->>'defaultScale'='125' and studio_destinations=array['element.icon']::text[]
   and studio_routing_mode='owner' and studio_sort_order=7 and studio_featured) then raise exception 'replacement_changed_live_presentation_or_routing'; end if;
 -- A later ordinary sync must not restore type defaults either.
 perform public.cardforge_sync_contributor_asset_registry(child);
 if not exists(select 1 from public.cardforge_asset_registry where asset_id=asset and metadata->>'tileMode'='stretch'
   and metadata->>'defaultOpacity'='37' and studio_routing_mode='owner') then raise exception 'repeat_sync_changed_presentation'; end if;
end $$;
rollback;
