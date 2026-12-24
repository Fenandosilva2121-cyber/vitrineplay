-- VitrinePlay (nome provisório) — schema do Neon Postgres
-- Rode este arquivo inteiro no SQL Editor do Neon (projeto "vitrineplay").
-- É idempotente: pode rodar de novo sem apagar dados.

create extension if not exists pgcrypto;

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  password_hash text not null,
  role text not null default 'usuario' check (role in ('usuario', 'loja', 'adm')),
  created_at timestamptz not null default now()
);
create unique index if not exists users_email_lower_idx on users (lower(email));

create table if not exists profiles (
  user_id uuid primary key references users(id) on delete cascade,
  username text not null,
  display_name text not null,
  logo_url text,
  logo_public_id text,
  bio text not null default '',
  whatsapp text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists profiles_username_lower_idx on profiles (lower(username));

create table if not exists follows (
  follower_id uuid not null references users(id) on delete cascade,
  following_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
create index if not exists follows_following_idx on follows (following_id);

create table if not exists videos (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users(id) on delete cascade,
  title text not null,
  description text not null default '',
  price_cents integer check (price_cents is null or price_cents >= 0),
  video_url text not null,
  video_public_id text not null,
  cover_url text,
  status text not null default 'ativo' check (status in ('ativo', 'oculto')),
  created_at timestamptz not null default now()
);
alter table profiles add column if not exists affiliate_mode boolean not null default false;
alter table videos add column if not exists affiliate_url text;
alter table videos add column if not exists show_whatsapp boolean not null default true;
alter table videos add column if not exists media_type text not null default 'video';
alter table videos add column if not exists image_urls jsonb;
create index if not exists videos_feed_idx on videos (status, created_at desc);
create index if not exists videos_owner_idx on videos (owner_id, created_at desc);

create table if not exists likes (
  user_id uuid not null references users(id) on delete cascade,
  video_id uuid not null references videos(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, video_id)
);
create index if not exists likes_video_idx on likes (video_id);

-- Para promover o Fernando a ADM depois que ele se cadastrar no site:
-- update users set role = 'adm' where lower(email) = lower('EMAIL_DELE_AQUI');
