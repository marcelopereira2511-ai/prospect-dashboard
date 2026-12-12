-- Corre este ficheiro uma vez no Supabase: SQL Editor > New query > Run.

create table if not exists public.test_recordings (
  id          uuid primary key default gen_random_uuid(),
  session_id  text not null unique,
  created_at  timestamptz not null default now(),
  mode        text not null check (mode in ('whatsapp', 'speaker')),
  duration_s  integer not null check (duration_s >= 0),
  tracks      jsonb not null default '[]'::jsonb,
  transcript  jsonb not null default '[]'::jsonb,
  text        text not null default ''
);

-- RLS ligado e sem políticas: só a chave service_role (servidor local) consegue ler e escrever.
alter table public.test_recordings enable row level security;

-- Bucket privado para os áudios das gravações.
insert into storage.buckets (id, name, public)
values ('recordings', 'recordings', false)
on conflict (id) do nothing;
