-- Naht σ je Partie: rechts raus aus h auf Reihe y = links rein in a auf Reihe σ(y)
-- (0-basiert, Liste der Bilder σ(0), …, σ(7)). Standard: Möbius [7,6,…,0].
-- Einspielen: node ~/Dokumente/GitHubFun/Russisch/scripts/migrate.mjs <diese Datei>

alter table public.schach_partien add column if not exists naht jsonb not null default '[7,6,5,4,3,2,1,0]'::jsonb;

create or replace function public.schach_ist_naht(p jsonb) returns boolean
language sql immutable set search_path = public
as $$
  select jsonb_typeof(p) = 'array' and jsonb_array_length(p) = 8
     and (select array_agg(v::int order by v::int) from jsonb_array_elements_text(p) v) = array[0,1,2,3,4,5,6,7]
$$;

drop function if exists public.schach_neu(text, text, text);
create or replace function public.schach_neu(p_id text, p_token text, p_farbe text, p_naht jsonb default '[7,6,5,4,3,2,1,0]'::jsonb)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if p_farbe not in ('w', 'b') or length(p_token) < 20 then raise exception 'ungültige Angaben'; end if;
  if not schach_ist_naht(p_naht) then raise exception 'Die Naht muss eine Permutation von 0…7 sein'; end if;
  insert into schach_partien (id, weiss_da, schwarz_da, naht) values (p_id, p_farbe = 'w', p_farbe = 'b', p_naht);
  insert into schach_plaetze values (p_id, p_farbe, schach_hash(p_token));
end $$;

revoke all on function public.schach_neu(text, text, text, jsonb) from public;
grant execute on function public.schach_neu(text, text, text, jsonb) to anon, authenticated;
