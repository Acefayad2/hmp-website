-- Preserve the event identity for Client Hub alerts and private activity.
alter table public.hmp_admin_notifications
  add column if not exists conversation_id uuid references public.hmp_client_conversations(id) on delete set null;

create index if not exists hmp_admin_notifications_conversation_created_idx
  on public.hmp_admin_notifications (conversation_id, created_at desc)
  where conversation_id is not null;

-- Existing message alerts can be linked without changing their read or email state.
update public.hmp_admin_notifications notification
set conversation_id = message.conversation_id
from public.hmp_client_messages message
where notification.client_message_id = message.id
  and notification.conversation_id is null;
