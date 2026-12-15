-- Startstellung je Partie: Chess960-Nummer 0 … 959 (518 = normales Schach).
-- Einspielen: node ~/Dokumente/GitHubFun/Russisch/scripts/migrate.mjs <diese Datei>

alter table public.schach_partien add column if not exists start int not null default 518;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'schach_partien_start_check') then
    alter table public.schach_partien add constraint schach_partien_start_check check (start between 0 and 959);
  end if;
end $$;

drop function if exists public.schach_neu(text, text, text, jsonb);
create or replace function public.schach_neu(p_id text, p_token text, p_farbe text,
  p_naht jsonb default '[7,6,5,4,3,2,1,0]'::jsonb, p_start int default 518)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if p_farbe not in ('w', 'b') or length(p_token) < 20 then raise exception 'ungültige Angaben'; end if;
  if not schach_ist_naht(p_naht) then raise exception 'Die Naht muss eine Permutation von 0…7 sein'; end if;
  if p_start not between 0 and 959 then raise exception 'Startstellung muss 0 … 959 sein'; end if;
  insert into schach_partien (id, weiss_da, schwarz_da, naht, start) values (p_id, p_farbe = 'w', p_farbe = 'b', p_naht, p_start);
  insert into schach_plaetze values (p_id, p_farbe, schach_hash(p_token));
end $$;

revoke all on function public.schach_neu(text, text, text, jsonb, int) from public;
grant execute on function public.schach_neu(text, text, text, jsonb, int) to anon, authenticated;
