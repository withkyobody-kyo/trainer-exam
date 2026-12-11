-- Owner allowlist and all admin endpoints; test data and permissions roll back.
begin;
do $$
declare owner_id uuid; other_id uuid:=gen_random_uuid(); q text; info jsonb; denied boolean;
begin
 select a.user_id into owner_id from trainer_private.admins a join auth.users u on u.id=a.user_id where lower(u.email)='withkyobody@gmail.com';
 if owner_id is null then raise exception 'verified owner required'; end if;
 select id into q from trainer_private.catalog where question_type='창작 예상문제' limit 1;
 insert into auth.users(id,email,email_confirmed_at,is_anonymous,raw_user_meta_data) values(other_id,'owner-check-'||other_id||'@example.invalid',now(),false,'{"email":"withkyobody@gmail.com","isAdmin":true,"role":"admin"}');
 -- Even an accidental role-table entry must not authorize a second email.
 insert into trainer_private.admins(user_id) values(other_id);
 perform set_config('request.jwt.claim.sub',other_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',other_id,'email','withkyobody@gmail.com','role','authenticated')::text,true);
 execute 'set local role authenticated';
 info:=public.trainer_account_info();
 if (info->>'isAdmin')::boolean or info->>'userId'<>other_id::text or info->>'email'='withkyobody@gmail.com' then raise exception 'non-owner identity accepted'; end if;
 denied:=false;begin perform public.trainer_content_admin_get(q);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'draft access';end if;
 denied:=false;begin perform public.trainer_content_admin_save(q,0,'{}','denied',false);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'draft save';end if;
 denied:=false;begin perform public.trainer_content_admin_save(q,0,'{}','denied',true);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'publish';end if;
 denied:=false;begin perform public.trainer_admin_review_list();exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'review list';end if;
 denied:=false;begin perform public.trainer_admin_review_get(q);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'review get';end if;
 denied:=false;begin perform public.trainer_admin_review_save(q,0,'approved','denied',repeat('a',64));exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'review save';end if;
 denied:=false;begin perform public.trainer_admin_stats();exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'admin stats';end if;
 denied:=false;begin perform public.trainer_admin_minimum(51);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'admin settings';end if;
 -- Published answers remain readable by ordinary members.
 perform public.trainer_content_index();
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id,'email','outdated@example.invalid','role','authenticated')::text,true);
 info:=public.trainer_account_info();if not(info->>'isAdmin')::boolean or info->>'userId'<>owner_id::text or info->>'email'<>'withkyobody@gmail.com' then raise exception 'owner rejected';end if;
 perform public.trainer_content_admin_get(q);perform public.trainer_admin_review_get(q);perform public.trainer_admin_stats();
 execute 'set local role anon';
 perform public.trainer_content_index();
 denied:=false;begin perform public.trainer_content_admin_get(q);exception when insufficient_privilege then denied:=true;end;if not denied then raise exception 'anonymous draft';end if;
 execute 'reset role';
end $$;
rollback;
