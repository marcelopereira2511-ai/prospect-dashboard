-- Fase 2: fichas de barbearias. Corre uma vez no Supabase: SQL Editor > New query > Run.
-- (O schema.sql da fase 1 já tem de ter sido corrido.)

create table if not exists public.businesses (
  id                 uuid primary key default gen_random_uuid(),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  query_name         text not null,
  query_city         text not null,
  status             text not null default 'running' check (status in ('running', 'done', 'failed')),
  error              text,
  steps              jsonb not null default '{}'::jsonb,
  maps               jsonb,
  competitors        jsonb not null default '[]'::jsonb,
  reviews            jsonb,
  website            jsonb,
  instagram          jsonb,
  instagram_missing  boolean not null default false,
  diagnosis          jsonb not null default '{}'::jsonb,
  outcome            text check (outcome in ('interested', 'callback', 'declined', 'no_answer')),
  notes              text not null default ''
);

-- RLS ligado e sem políticas: só a chave service_role (servidor local) lê e escreve.
alter table public.businesses enable row level security;

-- Cada gravação passa a poder pertencer a uma ficha. Se a ficha for apagada, a gravação fica.
alter table public.test_recordings
  add column if not exists business_id uuid references public.businesses (id) on delete set null;

create index if not exists test_recordings_business_idx
  on public.test_recordings (business_id, created_at desc);

create index if not exists businesses_created_idx on public.businesses (created_at desc);

-- Faz o Supabase reconhecer logo a tabela nova.
notify pgrst, 'reload schema';
