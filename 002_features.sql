-- 403 GLAMOUR 002: สร้างห้อง, จำกัดเพลงต่อคน, ย้อนเพลง, ลากเรียงคิว (รันต่อจาก 001, รันซ้ำได้)
alter table public.rooms add column if not exists max_per_user int not null default 0;
do $$ begin
  alter table public.rooms add constraint rooms_name_len check (char_length(name) between 1 and 40);
exception when duplicate_object then null; end $$;

create or replace function public.create_room(p_name text,p_pin text) returns text language plpgsql security definer set search_path=public,extensions as $$
declare c text; rid uuid; n int;
begin
  if auth.uid() is null then raise exception 'กรุณาเข้าใช้งานใหม่อีกครั้ง'; end if;
  if char_length(trim(coalesce(p_name,''))) not between 1 and 40 then raise exception 'ชื่อห้องต้องยาว 1-40 ตัวอักษร'; end if;
  if char_length(coalesce(p_pin,''))<4 then raise exception 'รหัสเจ้าของห้องต้องมีอย่างน้อย 4 ตัว'; end if;
  select count(*) into n from rooms where owner_id=auth.uid() and created_at>now()-interval '1 hour';
  if n>=5 then raise exception 'สร้างห้องเร็วเกินไป รอสักครู่นะ'; end if;
  loop
    c:=''; for k in 1..6 loop c:=c||substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',1+floor(random()*32)::int,1); end loop;
    exit when not exists(select 1 from rooms where room_code=c);
  end loop;
  insert into rooms(room_code,name,owner_id) values(c,trim(p_name),auth.uid()) returning id into rid;
  insert into room_secrets(room_id,pin_hash) values(rid,crypt(p_pin,gen_salt('bf')));
  insert into room_state(room_id) values(rid);
  return c;
end $$;

create or replace function public.prev_song(p_room uuid) returns void language plpgsql security definer set search_path=public as $$
declare cur uuid; cp int; pv uuid;
begin
  if not is_room_owner(p_room) then raise exception 'เฉพาะเจ้าของห้องเท่านั้น'; end if;
  select current_song_id into cur from room_state where room_id=p_room;
  select position into cp from songs where id=cur; cp:=coalesce(cp,2147483647);
  select id into pv from songs where room_id=p_room and status='played' and position<cp order by position desc limit 1;
  if pv is null then raise exception 'ไม่มีเพลงก่อนหน้า'; end if;
  if cur is not null then update songs set status='waiting' where id=cur; end if;
  update songs set status='playing' where id=pv;
  update room_state set current_song_id=pv,is_playing=true,updated_at=now() where room_id=p_room;
end $$;

create or replace function public.reorder_songs(p_room uuid,p_ids uuid[]) returns void language plpgsql security definer set search_path=public as $$
begin
  if not is_room_owner(p_room) then raise exception 'เฉพาะเจ้าของห้องเท่านั้น'; end if;
  update songs s set position=o.ord::int from unnest(p_ids) with ordinality as o(id,ord) where s.id=o.id and s.room_id=p_room;
end $$;

-- ตรวจข้อมูลเพลงก่อนบันทึก + จำกัดเพลงต่อคน
create or replace function public.songs_before_insert() returns trigger language plpgsql security definer set search_path=public as $$
declare r rooms%rowtype; n int;
begin
  select * into r from rooms where id=new.room_id;
  if not found then raise exception 'ไม่พบห้อง'; end if;
  if new.video_id is null or new.video_id !~ '^[A-Za-z0-9_-]{11}$' then raise exception 'ลิงก์วิดีโอไม่ถูกต้อง'; end if;
  if char_length(coalesce(new.title,'')) not between 1 and 300 then raise exception 'ชื่อเพลงไม่ถูกต้อง'; end if;
  new.title:=left(new.title,300); new.artist:=left(new.artist,200); new.added_by:=left(coalesce(nullif(trim(new.added_by),''),'เพื่อน'),20);
  new.added_by_uid:=auth.uid();
  if not r.allow_guest_add and r.owner_id is distinct from auth.uid() then raise exception 'เจ้าของห้องปิดการเพิ่มเพลงอยู่'; end if;
  select count(*) into n from songs where added_by_uid=auth.uid() and created_at>now()-interval '1 minute';
  if n>=5 then raise exception 'เพิ่มเพลงเร็วเกินไป รอสักครู่นะ'; end if;
  if r.max_per_user>0 and r.owner_id is distinct from auth.uid() then
    select count(*) into n from songs where room_id=new.room_id and added_by_uid=auth.uid() and status in ('waiting','playing');
    if n>=r.max_per_user then raise exception 'คุณเพิ่มเพลงครบจำนวนที่ห้องกำหนดแล้ว (% เพลง)',r.max_per_user; end if;
  end if;
  if exists(select 1 from songs where room_id=new.room_id and video_id=new.video_id and status in ('waiting','playing')) then raise exception 'เพลงนี้อยู่ในคิวแล้ว'; end if;
  select coalesce(max(position),0)+1 into new.position from songs where room_id=new.room_id;
  new.status:='waiting';
  return new;
end $$;
