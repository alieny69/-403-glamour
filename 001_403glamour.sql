-- 403 GLAMOUR: migration ปลอดภัย (รันซ้ำได้ ไม่ลบข้อมูลเดิม ไม่สร้างห้อง MUSIC001 ซ้ำ)
create extension if not exists pgcrypto with schema extensions;

-- 1) เพิ่มคอลัมน์ที่จำเป็น
alter table public.rooms add column if not exists owner_id uuid;
alter table public.rooms add column if not exists allow_guest_add boolean not null default true;
create unique index if not exists rooms_room_code_key on public.rooms(room_code);
alter table public.songs add column if not exists video_id text;
alter table public.songs add column if not exists thumbnail text;
alter table public.songs add column if not exists added_by_uid uuid;
alter table public.songs alter column status set default 'waiting';

-- 2) ตารางรหัสเจ้าของห้อง (ไม่มี policy = ฝั่งเว็บอ่านไม่ได้เลย) และสถานะการเล่น
create table if not exists public.room_secrets(room_id uuid primary key references public.rooms(id) on delete cascade, pin_hash text not null);
alter table public.room_secrets enable row level security;
create table if not exists public.room_state(
  room_id uuid primary key references public.rooms(id) on delete cascade,
  current_song_id uuid references public.songs(id) on delete set null,
  is_playing boolean not null default false,
  updated_at timestamptz not null default now());
alter table public.room_state enable row level security;
insert into public.room_state(room_id) select id from public.rooms on conflict do nothing;

-- 3) ฟังก์ชัน
create or replace function public.is_room_owner(rid uuid) returns boolean language sql security definer stable set search_path=public as
$$ select exists(select 1 from rooms where id=rid and owner_id=auth.uid()) $$;

create or replace function public.claim_room(p_code text,p_pin text) returns boolean language plpgsql security definer set search_path=public,extensions as $$
declare r uuid;
begin
  if auth.uid() is null then return false; end if;
  select s.room_id into r from rooms ro join room_secrets s on s.room_id=ro.id
   where ro.room_code=p_code and s.pin_hash=crypt(p_pin,s.pin_hash);
  if r is null then return false; end if;
  update rooms set owner_id=auth.uid() where id=r;
  return true;
end $$;

create or replace function public.advance_song(p_room uuid,p_song uuid,p_force boolean default false) returns void language plpgsql security definer set search_path=public as $$
declare nxt uuid;
begin
  if auth.uid() is null then raise exception 'กรุณาเข้าห้องใหม่อีกครั้ง'; end if;
  if p_force and not is_room_owner(p_room) then raise exception 'เฉพาะเจ้าของห้องเท่านั้น'; end if;
  if not exists(select 1 from room_state where room_id=p_room and current_song_id is not distinct from p_song) then return; end if;
  if p_song is not null then update songs set status='played' where id=p_song; end if;
  select id into nxt from songs where room_id=p_room and status='waiting' and id is distinct from p_song order by position limit 1;
  if nxt is not null then update songs set status='playing' where id=nxt; end if;
  update room_state set current_song_id=nxt, is_playing=case when nxt is not null then true else is_playing end, updated_at=now() where room_id=p_room;
end $$;

-- 4) trigger ตอนเพิ่มเพลง: ตรวจสิทธิ์ ป้องกันสแปม (5 เพลง/นาที/คน) กันเพลงซ้ำ และกำหนดลำดับ
create or replace function public.songs_before_insert() returns trigger language plpgsql security definer set search_path=public as $$
declare r rooms%rowtype; n int;
begin
  select * into r from rooms where id=new.room_id;
  if not found then raise exception 'ไม่พบห้อง'; end if;
  new.added_by_uid:=auth.uid();
  if not r.allow_guest_add and r.owner_id is distinct from auth.uid() then raise exception 'เจ้าของห้องปิดการเพิ่มเพลงอยู่'; end if;
  select count(*) into n from songs where added_by_uid=auth.uid() and created_at>now()-interval '1 minute';
  if n>=5 then raise exception 'เพิ่มเพลงเร็วเกินไป รอสักครู่นะ'; end if;
  if exists(select 1 from songs where room_id=new.room_id and video_id=new.video_id and status in ('waiting','playing')) then raise exception 'เพลงนี้อยู่ในคิวแล้ว'; end if;
  select coalesce(max(position),0)+1 into new.position from songs where room_id=new.room_id;
  new.status:='waiting';
  return new;
end $$;
drop trigger if exists songs_before_insert on public.songs;
create trigger songs_before_insert before insert on public.songs for each row execute function public.songs_before_insert();

-- 5) RLS: เปิดใช้งาน (ย้ำให้แน่ใจ) แล้วล้าง policy เก่าของ rooms/songs แล้วตั้งใหม่ให้เข้มงวด
alter table public.rooms enable row level security;
alter table public.songs enable row level security;
do $$ declare p record; begin
  for p in select policyname,tablename from pg_policies where schemaname='public' and tablename in ('rooms','songs','room_state') loop
    execute format('drop policy %I on public.%I',p.policyname,p.tablename);
  end loop; end $$;
create policy rooms_select on public.rooms for select to authenticated using (true);
create policy rooms_owner_update on public.rooms for update to authenticated using (owner_id=auth.uid()) with check (owner_id=auth.uid());
create policy songs_select on public.songs for select to authenticated using (true);
create policy songs_insert on public.songs for insert to authenticated with check (added_by_uid=auth.uid());
create policy songs_delete on public.songs for delete to authenticated using (added_by_uid=auth.uid() or public.is_room_owner(room_id));
create policy songs_owner_update on public.songs for update to authenticated using (public.is_room_owner(room_id));
create policy state_select on public.room_state for select to authenticated using (true);
create policy state_owner_update on public.room_state for update to authenticated using (public.is_room_owner(room_id));

-- 6) Realtime
do $$ begin alter publication supabase_realtime add table public.songs; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.room_state; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.rooms; exception when duplicate_object then null; end $$;
