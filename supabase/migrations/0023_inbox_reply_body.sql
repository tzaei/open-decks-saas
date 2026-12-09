-- Keep the reply, not just the fact of it.
--
-- Replying recorded `replied_at` and `replied_by` and then threw the words
-- away. Whoever answered knew what they had written for about a minute; anyone
-- reading the inbox afterwards saw a message marked answered with no way to
-- find out what the answer was. When the same person writes back, or a second
-- member of staff picks it up, there is nothing to read.
--
-- The sent copy lives here so the thread can be read as a thread.
alter table public.contact_messages
  add column if not exists reply_body text,
  add column if not exists reply_subject text;
