-- A page break can sit before a single wine line, set by dragging a break marker in the continuous view.
alter table winemenu.wines add column if not exists page_break_before boolean not null default false;
