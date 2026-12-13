import {createClient} from '@supabase/supabase-js'
import {useCallback,useEffect,useState} from 'react'

export const supabase=createClient(import.meta.env.VITE_SUPABASE_URL||'http://invalid.local',import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||'missing')

export type Room={id:string;room_code:string;name:string;owner_id:string|null;allow_guest_add:boolean;max_per_user:number}
export type Song={id:string;room_id:string;title:string;artist:string|null;source:string|null;source_url:string|null;video_id:string|null;thumbnail:string|null;added_by:string|null;added_by_uid:string|null;position:number;status:string}
export type State={room_id:string;current_song_id:string|null;is_playing:boolean}

export async function ensureUser(){
  const {data}=await supabase.auth.getSession()
  if(data.session) return data.session.user
  const {data:d,error}=await supabase.auth.signInAnonymously()
  if(error||!d.user) throw error||new Error('login failed')
  return d.user
}

// ---------- YouTube helpers ----------
export function parseVideoId(s:string){
  const t=s.trim()
  const m=t.match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/)([\w-]{11})/)||t.match(/^([\w-]{11})$/)
  return m?m[1]:null
}
export const thumb=(id:string)=>`https://i.ytimg.com/vi/${id}/hqdefault.jpg`
const dec=(s:string)=>{const t=document.createElement('textarea');t.innerHTML=s;return t.value}
export async function fetchMeta(id:string){
  const r=await fetch('https://noembed.com/embed?url='+encodeURIComponent('https://www.youtube.com/watch?v='+id))
  const j=await r.json()
  if(j.error||!j.title) throw new Error('ไม่พบวิดีโอนี้ หรือวิดีโอถูกจำกัดการเข้าถึง')
  return {title:j.title as string,artist:(j.author_name||'') as string}
}
export async function searchYT(q:string){
  const key=import.meta.env.VITE_YOUTUBE_API_KEY
  if(!key) throw new Error('ยังไม่ได้ตั้งค่า YouTube API Key — วางลิงก์ YouTube แทนได้เลย')
  const r=await fetch(`https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&videoEmbeddable=true&maxResults=6&q=${encodeURIComponent(q)}&key=${key}`)
  const j=await r.json()
  if(!r.ok) throw new Error('ค้นหาไม่ได้ในตอนนี้ ลองวางลิงก์แทนนะ')
  return (j.items||[]).map((i:any)=>({id:i.id.videoId as string,title:dec(i.snippet.title),artist:dec(i.snippet.channelTitle)}))
}

// ---------- hooks ----------
export function useOnline(){
  const [on,setOn]=useState(navigator.onLine)
  useEffect(()=>{const a=()=>setOn(true),b=()=>setOn(false);addEventListener('online',a);addEventListener('offline',b);return()=>{removeEventListener('online',a);removeEventListener('offline',b)}},[])
  return on
}

export function useRoom(code:string,label?:string){
  const [room,setRoom]=useState<Room|null>(null)
  const [songs,setSongs]=useState<Song[]>([])
  const [state,setState]=useState<State|null>(null)
  const [uid,setUid]=useState('')
  const [members,setMembers]=useState<string[]>([])
  const [status,setStatus]=useState<'loading'|'ready'|'notfound'|'error'>('loading')
  const load=useCallback(async(rid:string)=>{
    const [s,st]=await Promise.all([
      supabase.from('songs').select('*').eq('room_id',rid).in('status',['waiting','playing']).order('position'),
      supabase.from('room_state').select('*').eq('room_id',rid).maybeSingle()])
    if(s.data) setSongs(s.data as Song[])
    if(st.data) setState(st.data as State)
  },[])
  useEffect(()=>{
    let ch:any,off=false,rid='',onVis=()=>{if(rid&&!document.hidden) load(rid)}
    ;(async()=>{
      try{
        const u=await ensureUser(); setUid(u.id)
        const {data,error}=await supabase.from('rooms').select('*').eq('room_code',code.toUpperCase()).maybeSingle()
        if(error) throw error
        if(off) return
        if(!data){setStatus('notfound');return}
        rid=data.id; setRoom(data as Room); await load(rid); setStatus('ready')
        const f=`room_id=eq.${rid}`
        ch=supabase.channel('room-'+rid,{config:{presence:{key:u.id}}})
          .on('postgres_changes',{event:'*',schema:'public',table:'songs',filter:f},()=>load(rid))
          .on('postgres_changes',{event:'*',schema:'public',table:'room_state',filter:f},()=>load(rid))
          .on('postgres_changes',{event:'*',schema:'public',table:'rooms',filter:`id=eq.${rid}`},(p:any)=>setRoom(p.new as Room))
          .on('presence',{event:'sync'},()=>{setMembers(Object.values(ch.presenceState()).map((v:any)=>v[0]?.nick||'เพื่อน'))})
          .subscribe((s:string)=>{if(s==='SUBSCRIBED') ch.track({nick:label||localStorage.getItem('glamour_nick')||'เพื่อน'})})
        document.addEventListener('visibilitychange',onVis); addEventListener('online',onVis)
      }catch{ if(!off) setStatus('error') }
    })()
    return()=>{off=true; if(ch) supabase.removeChannel(ch); document.removeEventListener('visibilitychange',onVis); removeEventListener('online',onVis)}
  },[code,load])
  return {room,songs,state,uid,status,members}
}

export function usePlayback(room:Room|null,songs:Song[],state:State|null,audioOn:boolean,notify:(m:string)=>void){
  const current=songs.find(s=>s.id===state?.current_song_id)||null
  const advance=useCallback((force=false)=>{
    if(!room) return
    supabase.rpc('advance_song',{p_room:room.id,p_song:current?.id??null,p_force:force}).then(({error})=>{if(error) notify(error.message)})
  },[room,current?.id,notify])
  const prev=useCallback(()=>{if(room) supabase.rpc('prev_song',{p_room:room.id}).then(({error})=>{if(error) notify(error.message)})},[room,notify])
  // เครื่องที่เปิดเสียงอยู่ จะเริ่มเพลงถัดไปให้เองถ้าคิวว่างแล้วมีคนเพิ่มเพลง หรือเพลงที่เล่นอยู่ถูกลบ
  useEffect(()=>{
    if(audioOn&&room&&state?.is_playing&&!current&&songs.some(s=>s.status==='waiting')) advance(false)
  },[audioOn,room,state?.is_playing,current,songs,advance])
  return {current,advance,prev}
}
