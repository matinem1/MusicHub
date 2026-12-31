create table public.songs (
  id text primary key, title text not null, artist text not null, genre text not null,
  cover_url text, full_url text not null, full_name text, created_at bigint not null
);
create table public.admins (user_id uuid primary key references auth.users on delete cascade);
alter table public.songs enable row level security;
alter table public.admins enable row level security;

create function public.is_admin() returns boolean language sql security definer set search_path = '' as
$$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

grant select on public.songs to anon, authenticated;
grant insert, update, delete on public.songs to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

create policy "read songs" on public.songs for select using (true);
create policy "admin songs" on public.songs for all to authenticated using (public.is_admin()) with check (public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit) values ('music','music',true,52428800);
create policy "admin files" on storage.objects for all to authenticated
  using (bucket_id = 'music' and public.is_admin()) with check (bucket_id = 'music' and public.is_admin());
