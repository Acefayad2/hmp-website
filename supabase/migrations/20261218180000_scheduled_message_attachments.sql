-- Keep scheduled files private until the scheduled reply is published.
alter table public.hmp_scheduled_client_messages
  add column if not exists attachments jsonb not null default '[]'::jsonb;

alter table public.hmp_scheduled_client_messages
  drop constraint if exists hmp_scheduled_client_messages_attachments_check,
  add constraint hmp_scheduled_client_messages_attachments_check
    check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 4);
