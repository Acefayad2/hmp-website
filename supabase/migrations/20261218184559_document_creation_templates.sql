create table public.hmp_document_templates (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  snapshot jsonb not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.hmp_document_templates enable row level security;
revoke all on public.hmp_document_templates from public, anon, authenticated;
grant select, insert, update on public.hmp_document_templates to service_role;
create index hmp_document_templates_updated_idx on public.hmp_document_templates (updated_at desc);
