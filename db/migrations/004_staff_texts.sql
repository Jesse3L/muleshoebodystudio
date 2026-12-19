-- Staff texting from the dashboard: keep what each text said, and the studio's review links.
alter table message_log add column body text;
insert into settings (key, value) values ('reviews', '{"google": "", "facebook": ""}') on conflict (key) do nothing;
