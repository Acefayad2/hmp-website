alter table public.hmp_client_conversations
  add column if not exists additional_emails text[] not null default '{}';

alter table public.hmp_client_conversations
  add constraint hmp_client_conversations_additional_emails_limit
  check (cardinality(additional_emails) <= 20);
