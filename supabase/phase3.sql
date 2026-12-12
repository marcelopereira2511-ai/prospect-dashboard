-- Fase 3: tab "Chamada". Corre uma vez no Supabase: SQL Editor > New query > Run.
-- (schema.sql e phase2.sql já têm de ter sido corridos.)

-- O que editaste no cartão de cola desta barbearia (só os campos editados) e a dor nas palavras dele.
alter table public.businesses add column if not exists call_card jsonb not null default '{}'::jsonb;
alter table public.businesses add column if not exists pain text not null default '';

-- Uma linha por chamada. Apaga-se com a ficha.
create table if not exists public.calls (
  id              uuid primary key default gen_random_uuid(),
  business_id     uuid not null references public.businesses (id) on delete cascade,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  script_version  text not null,
  branch          text check (branch in ('com', 'sem')),
  stopped_at      text check (stopped_at in ('abertura', 'ponte', 'descoberta', 'dor', 'pedido', 'fecho')),
  result          text check (result in ('interested', 'callback', 'declined', 'no_answer')),
  objections      jsonb not null default '[]'::jsonb
);

-- RLS ligado e sem políticas: só a chave service_role (servidor local) lê e escreve.
alter table public.calls enable row level security;

create index if not exists calls_business_idx on public.calls (business_id, created_at desc);

-- Cada gravação pode pertencer a uma chamada. Se a chamada for apagada, a gravação fica.
alter table public.test_recordings
  add column if not exists call_id uuid references public.calls (id) on delete set null;

-- Faz o Supabase reconhecer logo as colunas e a tabela novas.
notify pgrst, 'reload schema';
