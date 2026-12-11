-- Exactly one verified email may hold effective operator permissions.
-- Check live Auth data, not editable user_metadata or stale JWT email claims.
create or replace function trainer_private.require_admin() returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=trainer_private.require_user();
begin
 if not exists(select 1 from trainer_private.admins a join auth.users p on p.id=a.user_id
  where a.user_id=u and lower(p.email)='withkyobody@gmail.com'
  and p.email_confirmed_at is not null and coalesce(p.is_anonymous,false)=false) then
  raise exception 'withkyobody@gmail.com 운영자 계정만 검수·수정할 수 있습니다.' using errcode='42501';
 end if;
 return u;
end $$;
create or replace function trainer_private.content_require_admin() returns uuid
language sql security invoker set search_path='' as $$select trainer_private.require_admin()$$;
create or replace function trainer_private.account_info() returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=trainer_private.require_user(); email text; allowed boolean;
begin
 select p.email into email from auth.users p where p.id=u;
 allowed:=lower(email)='withkyobody@gmail.com' and exists(select 1 from trainer_private.admins where user_id=u);
 return jsonb_build_object('userId',u,'email',email,'isAdmin',coalesce(allowed,false));
end $$;
revoke all on function trainer_private.require_admin(),trainer_private.content_require_admin() from public,anon,authenticated;

CREATE OR REPLACE FUNCTION trainer_private.admin_minimum(p_minimum integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=trainer_private.require_admin();
begin
 if p_minimum not between 5 and 10000 then raise exception '최소 응답자 수는 5~10,000명으로 입력해 주세요.'; end if;
 update trainer_private.settings set min_sample=p_minimum where id;return p_minimum;
end $function$;

CREATE OR REPLACE FUNCTION trainer_private.admin_stats(p_exam text, p_subject text, p_year integer, p_type text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid:=trainer_private.require_admin(); rows jsonb; threshold integer;
begin
 select min_sample into threshold from trainer_private.settings where id;
 select coalesce(jsonb_agg(to_jsonb(r) order by r.first_rate nulls last,r.question_id),'[]') into rows from (
  select c.id question_id,c.exam,c.subject,c.year,c.question_type,c.difficulty,c.bank_version,
   count(t.attempt_id) filter(where t.is_first) respondents,
   round(100.0*count(*) filter(where t.is_first and t.correct)/nullif(count(*) filter(where t.is_first),0),1) first_rate,
   jsonb_build_array(count(*) filter(where t.is_first and choice=1),count(*) filter(where t.is_first and choice=2),count(*) filter(where t.is_first and choice=3),count(*) filter(where t.is_first and choice=4)) choices,
   percentile_cont(0.5) within group(order by t.elapsed_ms) filter(where t.is_first and t.elapsed_ms>0) median_ms,
   count(*) filter(where not t.is_first) repeat_count,
   round(100.0*count(*) filter(where not t.is_first and t.correct)/nullif(count(*) filter(where not t.is_first),0),1) repeat_rate
  from trainer_private.catalog c left join public.trainer_attempts t on t.question_id=c.id and t.bank_version=c.bank_version and t.eligible
  where (p_exam is null or c.exam=p_exam) and (p_subject is null or c.subject=p_subject) and (p_year is null or c.year=p_year) and (p_type is null or c.question_type=p_type)
  group by c.id
 ) r;
 return jsonb_build_object('minimum',threshold,'rows',rows,'generatedAt',clock_timestamp());
end $function$;
