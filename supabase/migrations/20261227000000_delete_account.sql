-- "Xóa tài khoản": removes the calling user's account; every row of theirs goes with it (on delete cascade).
-- Security definer because users have no rights on auth.users; it can only ever delete the caller.
create function public.delete_my_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = auth.uid();
$$;

revoke all on function public.delete_my_account() from anon, public;
grant execute on function public.delete_my_account() to authenticated;
