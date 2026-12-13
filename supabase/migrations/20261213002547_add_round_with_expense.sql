-- 次の会と最初の会計は同時に確定する。どちらかが失敗したら履歴も含めて取り消す。
-- 既存の参加者確認・版の検査・金額の検算を通し、テーブル権限は変更しない。
create function public.add_round_with_expense(
  p_event uuid, p_version bigint, p_name text, p_members uuid[], p_bill jsonb
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  new_round uuid;
begin
  new_round := public.add_round(p_event, p_version, p_name, p_members);
  -- add_round が同一トランザクション内でイベントの版を一つ進めている。
  return public.save_expense(
    p_event, p_version + 1,
    jsonb_set(p_bill, '{round_id}', to_jsonb(new_round)), false
  );
end;
$$;
revoke execute on function public.add_round_with_expense(uuid,bigint,text,uuid[],jsonb)
  from public, anon, authenticated;
grant execute on function public.add_round_with_expense(uuid,bigint,text,uuid[],jsonb)
  to authenticated;
