-- Guest Seating uploads use the existing private Admin notification outbox.
alter table public.hmp_admin_notifications
  alter column agreement_id drop not null,
  add column if not exists seating_upload_id uuid unique,
  add column if not exists seating_event_id uuid,
  add column if not exists seating_activity_id uuid unique,
  add column if not exists seating_action text,
  add column if not exists client_message_id uuid unique,
  add column if not exists client_signin_id uuid unique;

alter table public.hmp_admin_notifications
  drop constraint if exists hmp_admin_notifications_kind_check,
  add constraint hmp_admin_notifications_kind_check
    check (kind in ('form_completed', 'agreement_signed', 'review_submitted', 'seating_guest_list_uploaded', 'seating_client_activity', 'client_message', 'client_signin'));
