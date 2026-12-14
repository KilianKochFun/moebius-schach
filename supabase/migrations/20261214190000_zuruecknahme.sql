-- Zug zurücknehmen, wenn der Gegner es erlaubt (Kilian, 14.12.2026).
--
-- Wer bittet, will seinen eigenen letzten Zug zurück — hat der Gegner schon
-- geantwortet, auch dessen Antwort. Die Anfrage steht in schach_partien.zuruecknahme
-- als { von: 'w'|'b', bis: Anzahl Züge, die bleiben }, damit beide sie live sehen.
-- Der Gegner erlaubt (Züge werden gekürzt) oder lehnt ab (abgelehnt: true bleibt
-- stehen, bis jemand zieht). Jeder normale Zug löscht eine offene Anfrage.
--
-- Einspielen: node ~/Dokumente/GitHubFun/Russisch/scripts/migrate.mjs <diese Datei>

alter table public.schach_partien add column if not exists zuruecknahme jsonb;

create or replace function public.schach_zurueck_bitten(p_id text, p_token text)
returns void language plpgsql security definer set search_path = public
as $$
declare p schach_partien; f text; n int; bis int;
begin
  select farbe into f from schach_plaetze where partie = p_id and token_hash = schach_hash(p_token);
  if f is null then raise exception 'Du spielst in dieser Partie nicht mit'; end if;
  select * into p from schach_partien where id = p_id for update;
  if p.ergebnis is not null then raise exception 'Die Partie ist vorbei'; end if;
  n := jsonb_array_length(p.zuege);
  -- bin ich am Zug, hat der Gegner schon geantwortet: zwei Halbzüge zurück, sonst einer
  bis := case when (n % 2 = 0) = (f = 'w') then n - 2 else n - 1 end;
  if bis < 0 then raise exception 'Du hast noch keinen Zug, den du zurücknehmen kannst'; end if;
  update schach_partien set zuruecknahme = jsonb_build_object('von', f, 'bis', bis), geaendert = now() where id = p_id;
end $$;

create or replace function public.schach_zurueck_antworten(p_id text, p_token text, p_ja boolean)
returns void language plpgsql security definer set search_path = public
as $$
declare p schach_partien; f text;
begin
  select farbe into f from schach_plaetze where partie = p_id and token_hash = schach_hash(p_token);
  if f is null then raise exception 'Du spielst in dieser Partie nicht mit'; end if;
  select * into p from schach_partien where id = p_id for update;
  if p.ergebnis is not null then raise exception 'Die Partie ist vorbei'; end if;
  if p.zuruecknahme is null or p.zuruecknahme ? 'abgelehnt' then raise exception 'Es gibt keine offene Anfrage'; end if;
  if p.zuruecknahme->>'von' = f then raise exception 'Die Anfrage kommt von dir'; end if;
  if p_ja then
    update schach_partien set
      zuege = (select coalesce(jsonb_agg(e order by i), '[]'::jsonb)
                 from jsonb_array_elements(p.zuege) with ordinality as t(e, i)
                where i <= (p.zuruecknahme->>'bis')::int),
      zuruecknahme = null, geaendert = now()
     where id = p_id;
  else
    update schach_partien set zuruecknahme = p.zuruecknahme || '{"abgelehnt": true}'::jsonb, geaendert = now() where id = p_id;
  end if;
end $$;

-- schach_ziehen wie bisher, löscht aber eine offene (oder abgelehnte) Anfrage
create or replace function public.schach_ziehen(p_id text, p_token text, p_nr int, p_zug jsonb, p_ergebnis text default null, p_grund text default null)
returns void language plpgsql security definer set search_path = public
as $$
declare p schach_partien; f text;
begin
  select * into p from schach_partien where id = p_id for update;
  if not found then raise exception 'Diese Partie gibt es nicht'; end if;
  if p.ergebnis is not null then raise exception 'Die Partie ist vorbei'; end if;
  if jsonb_array_length(p.zuege) <> p_nr then raise exception 'Zug passt nicht zum Stand'; end if;
  f := case when p_nr % 2 = 0 then 'w' else 'b' end;
  if not exists (select 1 from schach_plaetze where partie = p_id and farbe = f and token_hash = schach_hash(p_token)) then
    raise exception 'Du bist nicht am Zug';
  end if;
  if jsonb_typeof(p_zug) <> 'object' or (p_zug->>'v')::int not between 0 and 63 or (p_zug->>'n')::int not between 0 and 63
     or coalesce(p_zug->>'u', 'q') not in ('q', 'r', 'b', 'n') then
    raise exception 'ungültiger Zug';
  end if;
  update schach_partien set zuege = zuege || jsonb_build_array(p_zug), ergebnis = p_ergebnis, grund = p_grund,
         zuruecknahme = null, geaendert = now()
   where id = p_id;
end $$;

revoke all on function public.schach_zurueck_bitten(text, text) from public;
revoke all on function public.schach_zurueck_antworten(text, text, boolean) from public;
grant execute on function public.schach_zurueck_bitten(text, text) to anon, authenticated;
grant execute on function public.schach_zurueck_antworten(text, text, boolean) to anon, authenticated;
