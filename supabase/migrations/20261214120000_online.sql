-- Möbius-Schach online: Partien zum Teilen per Link, ohne Login.
--
-- Läuft im Supabase-Projekt der Lernseite (Russisch). Einspielen von dort:
--   node ~/Dokumente/GitHubFun/Russisch/scripts/migrate.mjs <diese Datei>
-- Ein zweiter Lauf macht nichts kaputt.
--
-- Sicherheit: Lesen darf jeder (wer den Link hat, sieht die Partie). Schreiben
-- nur über die Funktionen unten. Jeder Spieler hat einen geheimen Schlüssel im
-- Browser; in der Datenbank steht nur sein SHA-256 (Tabelle schach_plaetze,
-- für niemanden lesbar). Ziehen darf nur, wer auf dem Platz sitzt, der am Zug
-- ist, und nur auf den aktuellen Stand (Zugnummer muss passen). Ob ein Zug
-- regelkonform ist, prüfen die Browser (js/regeln.js) — unter Freunden genug.

create table if not exists public.schach_partien (
  id         text primary key check (id ~ '^[a-z0-9]{6,12}$'),
  zuege      jsonb not null default '[]'::jsonb,      -- [{ v: von, n: nach, u?: Umwandlung }]
  weiss_da   boolean not null default false,
  schwarz_da boolean not null default false,
  ergebnis   text check (ergebnis in ('1-0', '0-1', '½-½')),
  grund      text,
  erstellt   timestamptz not null default now(),
  geaendert  timestamptz not null default now()
);

create table if not exists public.schach_plaetze (
  partie     text not null references public.schach_partien(id) on delete cascade,
  farbe      text not null check (farbe in ('w', 'b')),
  token_hash text not null,
  primary key (partie, farbe)
);

alter table public.schach_partien enable row level security;
alter table public.schach_plaetze enable row level security;

drop policy if exists "partien lesen" on public.schach_partien;
create policy "partien lesen" on public.schach_partien for select to anon, authenticated using (true);
-- schach_plaetze hat keine Policy: direkt liest und schreibt dort niemand.

revoke all on public.schach_plaetze from anon, authenticated;
revoke insert, update, delete on public.schach_partien from anon, authenticated;
grant select on public.schach_partien to anon, authenticated;

create or replace function public.schach_hash(t text) returns text
language sql immutable set search_path = public
as $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

-- Neue Partie; der Ersteller sitzt auf p_farbe.
create or replace function public.schach_neu(p_id text, p_token text, p_farbe text)
returns void language plpgsql security definer set search_path = public
as $$
begin
  if p_farbe not in ('w', 'b') or length(p_token) < 20 then raise exception 'ungültige Angaben'; end if;
  insert into schach_partien (id, weiss_da, schwarz_da) values (p_id, p_farbe = 'w', p_farbe = 'b');
  insert into schach_plaetze values (p_id, p_farbe, schach_hash(p_token));
end $$;

-- Beitreten: gibt die eigene Farbe zurück (auch, wenn man schon dabei ist),
-- oder null, wenn beide Plätze besetzt sind (dann schaut man zu).
create or replace function public.schach_beitreten(p_id text, p_token text)
returns text language plpgsql security definer set search_path = public
as $$
declare f text; p schach_partien;
begin
  if length(p_token) < 20 then raise exception 'ungültiger Schlüssel'; end if;
  select farbe into f from schach_plaetze where partie = p_id and token_hash = schach_hash(p_token);
  if f is not null then return f; end if;
  select * into p from schach_partien where id = p_id for update;
  if not found then raise exception 'Diese Partie gibt es nicht'; end if;
  f := case when not p.weiss_da then 'w' when not p.schwarz_da then 'b' end;
  if f is null then return null; end if;
  insert into schach_plaetze values (p_id, f, schach_hash(p_token));
  update schach_partien set weiss_da = weiss_da or f = 'w', schwarz_da = schwarz_da or f = 'b', geaendert = now() where id = p_id;
  return f;
end $$;

-- Einen Zug anhängen. p_nr = Anzahl der Züge vor diesem Zug (Schutz gegen
-- doppelte oder veraltete Züge). p_ergebnis, wenn die Partie damit endet.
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
  update schach_partien set zuege = zuege || jsonb_build_array(p_zug), ergebnis = p_ergebnis, grund = p_grund, geaendert = now()
   where id = p_id;
end $$;

create or replace function public.schach_aufgeben(p_id text, p_token text)
returns void language plpgsql security definer set search_path = public
as $$
declare f text;
begin
  select farbe into f from schach_plaetze where partie = p_id and token_hash = schach_hash(p_token);
  if f is null then raise exception 'Du spielst in dieser Partie nicht mit'; end if;
  update schach_partien set ergebnis = case when f = 'w' then '0-1' else '1-0' end, grund = 'Aufgabe', geaendert = now()
   where id = p_id and ergebnis is null;
end $$;

revoke all on function public.schach_neu(text, text, text) from public;
revoke all on function public.schach_beitreten(text, text) from public;
revoke all on function public.schach_ziehen(text, text, int, jsonb, text, text) from public;
revoke all on function public.schach_aufgeben(text, text) from public;
grant execute on function public.schach_neu(text, text, text) to anon, authenticated;
grant execute on function public.schach_beitreten(text, text) to anon, authenticated;
grant execute on function public.schach_ziehen(text, text, int, jsonb, text, text) to anon, authenticated;
grant execute on function public.schach_aufgeben(text, text) to anon, authenticated;

-- Live-Updates (Realtime) für die Partien
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'schach_partien') then
    alter publication supabase_realtime add table public.schach_partien;
  end if;
end $$;
