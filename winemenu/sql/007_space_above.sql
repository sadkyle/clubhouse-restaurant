-- Pass eight: extra space above a heading, set per heading.
alter table winemenu.sections add column if not exists space_above int not null default 0 check (space_above between 0 and 200);
notify pgrst, 'reload schema';
