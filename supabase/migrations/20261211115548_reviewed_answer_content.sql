-- Additive content workflow. Personal records and source question files are preserved.
create table trainer_private.content_edits (
 question_id text primary key references trainer_private.catalog(id),
 revision bigint not null default 0,
 draft jsonb not null,
 published jsonb,
 published_revision bigint not null default 0,
 note text not null default '',
 last_action text not null check(last_action in ('draft','publish')),
 updated_by uuid not null references auth.users(id),
 updated_at timestamptz not null default clock_timestamp(),
 published_at timestamptz
);
create table trainer_private.content_audit (
 question_id text not null references trainer_private.catalog(id),
 revision bigint not null,
 body jsonb not null,
 action text not null check(action in ('draft','publish')),
 note text not null,
 actor uuid not null references auth.users(id),
 created_at timestamptz not null default clock_timestamp(),
 primary key(question_id,revision)
);
alter table trainer_private.content_edits enable row level security;
alter table trainer_private.content_audit enable row level security;
revoke all on trainer_private.content_edits,trainer_private.content_audit from public,anon,authenticated;

create function trainer_private.content_require_admin() returns uuid
language plpgsql security definer set search_path='' as $$
declare u uuid:=trainer_private.require_user();
begin
 if not exists(select 1 from trainer_private.admins where user_id=u) then
  raise exception '운영자만 정답과 해설을 수정할 수 있습니다.' using errcode='42501';
 end if;
 return u;
end $$;

create function trainer_private.content_validate(b jsonb) returns void
language plpgsql security invoker set search_path='' as $$
declare e jsonb:=b->'explanation'; r jsonb;
begin
 if b is null or jsonb_typeof(b)<>'object' or octet_length(b::text)>150000 or not(b ?& array['answer','answerStatus','answerReference','explanation']) then
  raise exception '수정 내용의 형식과 크기를 확인해 주세요.' using errcode='22023';
 end if;
 if b->'answer'<>'null'::jsonb then
  if jsonb_typeof(b->'answer')<>'array' then raise exception '정답 번호 배열이 필요합니다.'; end if;
  if jsonb_array_length(b->'answer') not between 1 and 4 or exists(select 1 from jsonb_array_elements(b->'answer') x where x not in ('1','2','3','4')) or
   (select count(distinct x) from jsonb_array_elements(b->'answer') x)<>jsonb_array_length(b->'answer') then raise exception '정답 번호는 중복 없는 1~4번이어야 합니다.'; end if;
 end if;
 if coalesce(b->>'answerStatus','') not in ('final','preliminary','missing','created') or (b->'answer'='null'::jsonb)<>(b->>'answerStatus'='missing') then raise exception '정답 확인 상태가 올바르지 않습니다.'; end if;
 if jsonb_typeof(b->'answerReference') is distinct from 'string' or length(b->>'answerReference')>2000 then raise exception '정답 근거를 확인해 주세요.'; end if;
 if jsonb_typeof(e) is distinct from 'object' or jsonb_typeof(e->'summary') is distinct from 'string' or length(trim(e->>'summary'))=0 or length(e->>'summary')>20000 then raise exception '해설 요약은 1~20,000자여야 합니다.'; end if;
 if jsonb_typeof(e->'choices') is distinct from 'array' then raise exception '선택지 해설 배열이 필요합니다.'; end if;
 if jsonb_array_length(e->'choices') not in (0,4) or exists(select 1 from jsonb_array_elements(e->'choices') x where jsonb_typeof(x)<>'string' or length(x#>>'{}')>10000) then raise exception '선택지 해설을 확인해 주세요.'; end if;
 if e ? 'keyPoint' and (jsonb_typeof(e->'keyPoint')<>'string' or length(e->>'keyPoint')>5000) then raise exception '핵심 정리는 5,000자 이내여야 합니다.'; end if;
 if e ? 'kind' and coalesce(e->>'kind','') not in ('authored','provided','created') then raise exception '해설 종류를 확인해 주세요.'; end if;
 if e ? 'status' and coalesce(e->>'status','') not in ('draft','reviewed','needs_review') then raise exception '해설 상태를 확인해 주세요.'; end if;
 if e ? 'references' then
  if jsonb_typeof(e->'references')<>'array' then raise exception '참고 자료 배열이 필요합니다.'; end if;
  if jsonb_array_length(e->'references')>20 then raise exception '참고 자료는 20개 이내여야 합니다.'; end if;
  for r in select value from jsonb_array_elements(e->'references') loop
   if jsonb_typeof(r->'title') is distinct from 'string' or length(trim(r->>'title'))=0 or length(r->>'title')>500 or jsonb_typeof(r->'url') is distinct from 'string' or length(r->>'url')>2000 or r->>'url' !~ '^https?://[^/?#[:space:]@]+([/?#][^[:space:]]*)?$' then raise exception '참고 자료 제목과 HTTP/HTTPS 주소를 확인해 주세요.'; end if;
  end loop;
 end if;
 if e ? 'suggestedAnswer' then
  if jsonb_typeof(e->'suggestedAnswer')<>'array' then raise exception '추정 정답을 확인해 주세요.'; end if;
  if jsonb_array_length(e->'suggestedAnswer') not between 1 and 4 or exists(select 1 from jsonb_array_elements(e->'suggestedAnswer') x where x not in ('1','2','3','4')) or (select count(distinct x) from jsonb_array_elements(e->'suggestedAnswer') x)<>jsonb_array_length(e->'suggestedAnswer') then raise exception '추정 정답을 확인해 주세요.'; end if;
 end if;
end $$;

create function trainer_private.content_admin_get(p_question_id text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=trainer_private.content_require_admin(); r trainer_private.content_edits; history jsonb;
begin
 if not exists(select 1 from trainer_private.catalog where id=p_question_id) then raise exception '등록된 문항이 아닙니다.'; end if;
 select * into r from trainer_private.content_edits where question_id=p_question_id;
 select coalesce(jsonb_agg(to_jsonb(h)),'[]') into history from
  (select revision,action,note,created_at from trainer_private.content_audit where question_id=p_question_id order by revision desc limit 20) h;
 return jsonb_build_object('revision',coalesce(r.revision,0),'draft',r.draft,'published',r.published,'publishedRevision',coalesce(r.published_revision,0),'note',coalesce(r.note,''),'history',history);
end $$;

create function trainer_private.content_admin_save(p_question_id text,p_expected bigint,p_body jsonb,p_note text,p_publish boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=trainer_private.content_require_admin(); r trainer_private.content_edits; q trainer_private.catalog;
 b jsonb:=p_body; a integer[]; next_revision bigint; action text; changed_answer boolean;
begin
 if p_expected is null or p_expected<0 or p_publish is null or p_note is null or length(p_note)>10000 then raise exception '변경 번호와 검수 메모를 확인해 주세요.'; end if;
 perform trainer_private.content_validate(b);
 select * into q from trainer_private.catalog where id=p_question_id for update;
 if not found then raise exception '등록된 문항이 아닙니다.'; end if;
 if (q.question_type='창작 예상문제')<>(b->>'answerStatus'='created') then raise exception '문제 종류에 맞는 정답 상태를 선택해 주세요.'; end if;
 if b->'answer'<>'null'::jsonb then select array_agg(x::integer order by x::integer) into a from jsonb_array_elements_text(b->'answer') t(x); end if;
 b:=jsonb_set(b,'{answer}',coalesce(to_jsonb(a),'null'));
 action:=case when p_publish then 'publish' else 'draft' end;
 if p_publish then
  if length(trim(b->>'answerReference'))=0 or length(trim(p_note))=0 then raise exception '공개 전 확인 근거와 검수 메모를 입력해 주세요.'; end if;
  b:=jsonb_set(b,'{explanation,status}','"reviewed"');
 end if;
 select * into r from trainer_private.content_edits where question_id=p_question_id for update;
 if r.revision is not null and r.draft=b and r.note=p_note and r.last_action=action then
  return jsonb_build_object('status','saved','revision',r.revision,'publishedRevision',r.published_revision);
 end if;
 if coalesce(r.revision,0)<>p_expected then return jsonb_build_object('status','conflict','revision',coalesce(r.revision,0)); end if;
 next_revision:=coalesce(r.revision,0)+1;
 insert into trainer_private.content_edits(question_id,revision,draft,note,last_action,updated_by)
 values(p_question_id,next_revision,b,p_note,action,u)
 on conflict(question_id) do update set revision=excluded.revision,draft=excluded.draft,note=excluded.note,last_action=excluded.last_action,updated_by=u,updated_at=clock_timestamp();
 if p_publish then
  changed_answer:=q.answers is distinct from a;
  update trainer_private.content_edits set published=b,published_revision=next_revision,published_at=clock_timestamp() where question_id=p_question_id;
  update trainer_private.catalog set answers=a,bank_version=case when changed_answer then 'review:'||p_question_id||':'||next_revision else bank_version end where id=p_question_id;
 end if;
 insert into trainer_private.content_audit(question_id,revision,body,action,note,actor) values(p_question_id,next_revision,b,action,p_note,u);
 return jsonb_build_object('status','saved','revision',next_revision,'publishedRevision',case when p_publish then next_revision else coalesce(r.published_revision,0) end);
end $$;

create function trainer_private.content_index() returns jsonb
language sql security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('question_id',question_id,'revision',published_revision,'published_at',published_at,'body',published-'explanation') order by question_id),'[]') from trainer_private.content_edits where published is not null
$$;
create function trainer_private.content_get(p_question_id text,p_revision bigint) returns jsonb
language sql security definer set search_path='' as $$
 select jsonb_build_object('question_id',question_id,'revision',revision,'body',body,'published_at',created_at) from trainer_private.content_audit where question_id=p_question_id and revision=p_revision and action='publish'
$$;
create function public.trainer_content_index() returns jsonb language sql security invoker set search_path='' as $$select trainer_private.content_index()$$;
create function public.trainer_content_get(p_question_id text,p_revision bigint) returns jsonb language sql security invoker set search_path='' as $$select trainer_private.content_get(p_question_id,p_revision)$$;
create function public.trainer_content_admin_get(p_question_id text) returns jsonb language sql security invoker set search_path='' as $$select trainer_private.content_admin_get(p_question_id)$$;
create function public.trainer_content_admin_save(p_question_id text,p_expected bigint,p_body jsonb,p_note text,p_publish boolean) returns jsonb language sql security invoker set search_path='' as $$select trainer_private.content_admin_save(p_question_id,p_expected,p_body,p_note,p_publish)$$;

-- Public wrappers expose only published bodies; drafts and audit notes require an administrator.
grant usage on schema trainer_private to anon;
revoke all on function trainer_private.content_require_admin(),trainer_private.content_validate(jsonb),trainer_private.content_admin_get(text),trainer_private.content_admin_save(text,bigint,jsonb,text,boolean),trainer_private.content_index(),trainer_private.content_get(text,bigint),public.trainer_content_index(),public.trainer_content_get(text,bigint),public.trainer_content_admin_get(text),public.trainer_content_admin_save(text,bigint,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function trainer_private.content_admin_get(text),trainer_private.content_admin_save(text,bigint,jsonb,text,boolean),public.trainer_content_admin_get(text),public.trainer_content_admin_save(text,bigint,jsonb,text,boolean) to authenticated;
grant execute on function trainer_private.content_index(),trainer_private.content_get(text,bigint),public.trainer_content_index(),public.trainer_content_get(text,bigint) to anon,authenticated;

-- Preserve actual submission verdicts and completed summaries after answer corrections.
create or replace function trainer_private.summarize(p_ids jsonb,p_answers jsonb,p_session text) returns jsonb
language sql security invoker set search_path='' as $$
with rows as (
 select c.id,c.subject,case when a.attempt_id is not null then a.correct is not null else c.answers is not null end as known,(p_answers->>c.id)::integer as choice,
 case when a.attempt_id is not null then a.correct when c.answers is null then null else (p_answers->>c.id)::integer=any(c.answers) end as correct
 from jsonb_array_elements_text(p_ids) i(id) join trainer_private.catalog c using(id) left join public.trainer_attempts a on a.question_id=c.id and a.user_id=auth.uid() and a.session_id=p_session
), counts as (
 select subject,count(*) total,count(*) filter(where correct) correct,count(*) filter(where known and choice is not null and not correct) wrong,
 count(*) filter(where choice is null) unanswered,count(*) filter(where not known and choice is not null) ungraded,count(*) filter(where known) gradeable
 from rows group by subject
), total as (
 select sum(total) total,sum(correct) correct,sum(wrong) wrong,sum(unanswered) unanswered,sum(ungraded) ungraded,sum(gradeable) gradeable,
 jsonb_object_agg(subject,to_jsonb(counts)-'subject') subjects from counts
)
select jsonb_build_object('summary',to_jsonb(total)||jsonb_build_object('rate',round(100.0*correct/nullif(gradeable,0))),
 'serverVerdicts',(select coalesce(jsonb_object_agg(id,correct) filter(where choice is not null),'{}') from rows),'serverVerified',true) from total
$$;
revoke all on function trainer_private.summarize(jsonb,jsonb,text) from public,anon,authenticated;
create or replace function trainer_private.put_item(p_operation uuid,p_key text,p_expected bigint,p_body jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=trainer_private.require_user(); old public.trainer_items; op trainer_private.operations;
 b jsonb:=p_body; fp text; rev bigint; now_ms bigint:=floor(extract(epoch from clock_timestamp())*1000);
 submitted record; phase integer; oldphase integer; budget bigint; deadline bigint; sid text;
begin
 perform pg_advisory_xact_lock(hashtextextended(u::text,0));
 if p_key is null or length(p_key)>240 or p_key !~ '^(session|bookmark|note):[A-Za-z0-9_.:-]+$' or p_operation is null or p_expected is null or p_expected<0 or b is null or jsonb_typeof(b)<>'object' or octet_length(b::text)>2000000 then raise exception '저장 자료의 형식이나 크기를 확인해 주세요.'; end if;
 fp:=encode(sha256(convert_to(jsonb_build_object('key',p_key,'body',p_body,'expected',p_expected)::text,'UTF8')),'hex');
 select * into op from trainer_private.operations where user_id=u and operation_id=p_operation;
 select * into old from public.trainer_items where user_id=u and item_key=p_key for update;
 if op.operation_id is not null then
  if op.fingerprint<>fp then raise exception '같은 저장 번호에 다른 내용이 전달되었습니다.'; end if;
  return jsonb_build_object('status','saved','item',to_jsonb(old),'retry',true);
 end if;
 if coalesce(old.revision,0)<>p_expected then return jsonb_build_object('status','conflict','item',to_jsonb(old)); end if;
 if p_key like 'session:%' and not coalesce((b->>'deleted')::boolean,false) then
  sid:=substr(p_key,9);
  if coalesce((old.body->>'deleted')::boolean,false) then raise exception '종료·초기화한 풀이입니다. 서버 기록을 선택하고 새 학습을 시작해 주세요.'; end if;
  if b->>'id' is null or b->>'exam' is null or b->>'mode' is null or b->'ids' is null or b->>'id'<>sid or b->>'exam' not in ('health','sports') or b->>'mode' not in ('subject','random','mock','review') or jsonb_typeof(b->'ids')<>'array' or jsonb_array_length(b->'ids') not between 1 and 4000 then raise exception '풀이 세션 형식이 올바르지 않습니다.'; end if;
  if exists(select 1 from jsonb_array_elements_text(b->'ids') q(id) left join trainer_private.catalog c on c.id=q.id where c.id is null or c.exam<>b->>'exam') then raise exception '동기화할 수 없는 문제입니다. 직접 추가한 문제는 이 기기에서 이용해 주세요.'; end if;
  if (select count(distinct x) from jsonb_array_elements_text(b->'ids') t(x))<>jsonb_array_length(b->'ids') then raise exception '출제 목록에 중복 문제가 있습니다.'; end if;
  if old.revision is not null and not coalesce((old.body->>'deleted')::boolean,false) then
   if old.body->'ids'<>b->'ids' or old.body->>'exam'<>b->>'exam' or old.body->>'mode'<>b->>'mode' then raise exception '이미 시작한 풀이의 문제 목록은 변경할 수 없습니다.'; end if;
   if coalesce((old.body->>'completed')::boolean,false) and not coalesce((b->>'completed')::boolean,false) then raise exception '완료한 풀이는 다시 시작할 수 없습니다. 새 연습을 시작해 주세요.'; end if;
   b:=jsonb_set(b,'{startedAt}',old.body->'startedAt');
  else
   b:=jsonb_set(b,'{startedAt}',to_jsonb(least(now_ms,greatest(now_ms-31536000000,coalesce((b->>'startedAt')::bigint,now_ms)))));
  end if;
  if coalesce((b->>'completed')::boolean,false) then
   if coalesce((old.body->>'completed')::boolean,false) then
    if b->'answers' is distinct from old.body->'answers' then raise exception '완료한 학습의 답안은 변경할 수 없습니다.'; end if;
    b:=b||jsonb_build_object('summary',old.body->'summary','serverVerdicts',old.body->'serverVerdicts','serverVerified',old.body->'serverVerified');
   else
    b:=b||trainer_private.summarize(b->'ids',coalesce(b->'answers','{}'::jsonb),sid);
   end if;
  end if;
  for submitted in select question_id,choice from public.trainer_attempts where user_id=u and session_id=sid loop
   if (b->'answers'->>submitted.question_id)::integer is distinct from submitted.choice then raise exception '이미 제출한 답은 변경할 수 없습니다.'; end if;
  end loop;
  if b->>'mode'='mock' and not coalesce((b->>'completed')::boolean,false) then
   phase:=coalesce((b->>'phase')::integer,0);
   if phase not between 0 and (case when b->>'exam'='health' then 1 else 0 end) or jsonb_typeof(b->'budgets')<>'array' or jsonb_typeof(b->'groups')<>'array' then raise exception '모의고사 교시 설정이 올바르지 않습니다.'; end if;
   budget:=(b->'budgets'->>phase)::bigint;
   if budget not between 60000 and 18000000 then raise exception '모의고사 제한시간이 올바르지 않습니다.'; end if;
   if old.revision is not null and not coalesce((old.body->>'deleted')::boolean,false) then
    if old.body->'budgets'<>b->'budgets' or old.body->'groups'<>b->'groups' or old.body->'rules'<>b->'rules' then raise exception '모의고사 구성과 시간은 시작 후 변경할 수 없습니다.'; end if;
    oldphase:=coalesce((old.body->>'phase')::integer,0);
    if phase=oldphase then
     b:=jsonb_set(b,'{deadline}',old.body->'deadline');
     b:=jsonb_set(b,'{phaseStartedAt}',old.body->'phaseStartedAt');
     if old.body->>'stage'='break' and b->>'stage'<>'break' then raise exception '제출한 교시로 돌아갈 수 없습니다.'; end if;
     if b->>'stage'='break' then
      b:=jsonb_set(b,'{breakDeadline}',coalesce(old.body->'breakDeadline',to_jsonb(now_ms+coalesce((b->'rules'->>'breakMinutes')::integer,20)*60000)));
     end if;
    elsif phase=oldphase+1 and old.body->>'stage'='break' and b->>'stage'='quiz' then
     deadline:=least(now_ms,coalesce((old.body->>'breakDeadline')::bigint,now_ms))+budget;
     b:=jsonb_set(jsonb_set(b,'{deadline}',to_jsonb(deadline)),'{phaseStartedAt}',to_jsonb(deadline-budget));
    else raise exception '교시 순서가 올바르지 않습니다.'; end if;
   else
    if phase<>0 or b->>'stage'<>'quiz' then raise exception '새 모의고사는 1교시부터 시작해 주세요.'; end if;
    deadline:=least(now_ms+budget,coalesce((b->>'deadline')::bigint,now_ms+budget));
    b:=jsonb_set(jsonb_set(b,'{deadline}',to_jsonb(deadline)),'{phaseStartedAt}',to_jsonb(deadline-budget));
   end if;
  end if;
 elsif p_key like 'note:%' then
  if length(coalesce(b->>'text',''))>10000 then raise exception '메모는 10,000자 이내로 입력해 주세요.'; end if;
 elsif p_key like 'bookmark:%' then
  if jsonb_typeof(b->'saved')<>'boolean' then raise exception '북마크 형식이 올바르지 않습니다.'; end if;
 end if;
 rev:=coalesce(old.revision,0)+1;
 insert into public.trainer_items(user_id,item_key,revision,body) values(u,p_key,rev,b)
 on conflict(user_id,item_key) do update set revision=excluded.revision,body=excluded.body,updated_at=clock_timestamp();
 insert into trainer_private.operations(user_id,operation_id,item_key,fingerprint,revision) values(u,p_operation,p_key,fp,rev);
 select * into old from public.trainer_items where user_id=u and item_key=p_key;
 return jsonb_build_object('status','saved','item',to_jsonb(old));
end $$;
