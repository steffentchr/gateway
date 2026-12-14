alter table result_sets add column summary text;
alter table moods add column prioritise_close_friends boolean not null default false;
alter table accounts add column layout text not null default 'cards' check (layout in ('cards', 'compact', 'people'));
