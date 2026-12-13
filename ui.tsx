import {useEffect,useRef,useState} from 'react'
import QRCode from 'qrcode'
import {Link} from 'react-router-dom'
import {Room,Song,supabase,parseVideoId,fetchMeta,searchYT,thumb} from './lib'

declare global{interface Window{YT:any;onYouTubeIframeAPIReady:()=>void}}

export const Heart=()=><svg className="heart" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true"><path fill="currentColor" d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
export const Deco=()=><div className="deco" aria-hidden="true">{[0,1,2,3,4,5,6,7].map(i=><span key={i} style={{['--i' as any]:i}}/>)}</div>
export const fmt=(s:number)=>{s=Math.max(0,Math.floor(s||0));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`}

export function Msg({title,text,home=true}:{title:string;text?:string;home?:boolean}){
  return <div className="page center"><Deco/><div className="card msg"><h2>{title}</h2>{text&&<p>{text}</p>}{home&&<Link className="btn" to="/">กลับหน้าแรก</Link>}</div></div>
}
export const Splash=({text}:{text:string})=><div className="page center"><Deco/><div className="card msg"><h2><Heart/> {text}</h2></div></div>

function loadYT(){
  return new Promise<void>(res=>{
    if(window.YT?.Player) return res()
    const s=document.createElement('script'); s.src='https://www.youtube.com/iframe_api'; document.head.appendChild(s)
    window.onYouTubeIframeAPIReady=()=>res()
  })
}

type StageProps={song:Song|null;playing:boolean;audioOn:boolean;onEnded:()=>void;onUnplayable:()=>void;onTime:(c:number,d:number)=>void;volume:number}
export function Stage(p:StageProps){
  const host=useRef<HTMLDivElement>(null),pl=useRef<any>(null),cur=useRef<string|null>(null),P=useRef(p)
  P.current=p
  const sync=()=>{
    const y=pl.current; if(!y||!y.loadVideoById) return
    const {song,playing}=P.current
    y.setVolume?.(P.current.volume)
    if(!song?.video_id){y.stopVideo?.();cur.current=null;return}
    if(cur.current!==song.id){cur.current=song.id; playing?y.loadVideoById(song.video_id):y.cueVideoById(song.video_id)}
    else playing?y.playVideo():y.pauseVideo()
  }
  useEffect(()=>{
    if(!p.audioOn) return
    let dead=false,timer:any
    loadYT().then(()=>{
      if(dead||!host.current) return
      const el=document.createElement('div'); host.current.innerHTML=''; host.current.appendChild(el)
      pl.current=new window.YT.Player(el,{width:'100%',height:'100%',playerVars:{playsinline:1,rel:0,controls:0,modestbranding:1},events:{
        onReady:sync,
        onStateChange:(e:any)=>{if(e.data===0) P.current.onEnded()},
        onError:()=>P.current.onUnplayable()}})
      timer=setInterval(()=>{const y=pl.current; if(y?.getCurrentTime) P.current.onTime(y.getCurrentTime(),y.getDuration())},500)
    })
    return()=>{dead=true;clearInterval(timer);try{pl.current?.destroy()}catch{};pl.current=null;cur.current=null}
  },[p.audioOn])
  useEffect(sync,[p.song?.id,p.playing,p.audioOn,p.volume])
  return <div className="frame">
    <div ref={host} className="yt" style={{display:p.audioOn?'block':'none'}}/>
    {!p.audioOn&&(p.song?.thumbnail?<img src={p.song.thumbnail} alt=""/>:<div className="ph"><Heart/></div>)}
  </div>
}

export function QrBox({room,big}:{room:Room;big?:boolean}){
  const url=`${location.origin}/room/${room.room_code}`
  const [img,setImg]=useState('')
  useEffect(()=>{QRCode.toDataURL(url,{width:big?720:512,margin:1,color:{dark:'#76516C',light:'#FFFAFD'}}).then(setImg)},[url,big])
  const local=/localhost|127\.0\.0\.1|^192\.168\.|^10\./.test(location.hostname)
  return <div className="qr">
    {img&&<img src={img} alt="QR Code เข้าห้อง"/>}
    <b>SCAN TO JOIN</b><span>สแกนเพื่อเข้าห้องเพลง</span>
    <code>{room.room_code}</code>
    {!big&&<div className="row">
      <button onClick={()=>navigator.clipboard?.writeText(url).then(()=>alert('คัดลอกลิงก์แล้ว'))}>คัดลอกลิงก์</button>
      <a className="btn" href={img} download={`${room.room_code}.png`}>ดาวน์โหลด QR</a></div>}
    {local&&!big&&<small className="warn">ตอนนี้เป็นลิงก์ในเครื่อง เพื่อนสแกนไม่ได้ ต้อง deploy ขึ้นเว็บก่อนนะ</small>}
  </div>
}

export function Playlist({songs,currentId,uid,isOwner,onDelete,onMove,count}:{songs:Song[];currentId?:string|null;uid?:string;isOwner?:boolean;onDelete?:(s:Song)=>void;onMove?:(from:number,to:number)=>void;count?:number}){
  const [drag,setDrag]=useState<number|null>(null)
  const list=count?songs.slice(0,count):songs
  return <ol className="plist">{list.map((s,i)=>{
    const on=s.id===currentId
    return <li key={s.id} className={on?'on':''} draggable={!!onMove}
      onDragStart={()=>setDrag(i)} onDragOver={e=>{if(onMove) e.preventDefault()}} onDrop={()=>{if(drag!==null&&onMove) onMove(drag,i);setDrag(null)}}>
      <span className="no">{String(i+1).padStart(2,'0')}</span>
      <img src={s.thumbnail||''} alt=""/>
      <div className="meta"><b>{s.title}</b><small>{s.artist} · ขอโดย {s.added_by||'เพื่อน'}</small></div>
      <em>{on?'กำลังเล่น':'รอเล่น'}</em>
      {onMove&&<span className="mv"><button aria-label="เลื่อนขึ้น" onClick={()=>onMove(i,i-1)}>▲</button><button aria-label="เลื่อนลง" onClick={()=>onMove(i,i+1)}>▼</button></span>}
      {onDelete&&(isOwner||s.added_by_uid===uid)&&<button className="x" aria-label="ลบเพลง" onClick={()=>onDelete(s)}>×</button>}
    </li>})}</ol>
}

export function AddSong({roomId,notify}:{roomId:string;notify:(m:string)=>void}){
  const [q,setQ]=useState(''),[res,setRes]=useState<{id:string;title:string;artist:string}[]>([]),[busy,setBusy]=useState(false)
  const [nick,setNick]=useState(localStorage.getItem('glamour_nick')||'')
  const add=async(id:string,title?:string,artist?:string)=>{
    setBusy(true)
    try{
      if(!title){const m=await fetchMeta(id);title=m.title;artist=m.artist}
      localStorage.setItem('glamour_nick',nick)
      const {error}=await supabase.from('songs').insert({room_id:roomId,title,artist,source:'youtube',source_url:`https://www.youtube.com/watch?v=${id}`,video_id:id,thumbnail:thumb(id),added_by:nick.trim()||'เพื่อน'})
      if(error) throw error
      notify('เพิ่มเพลงเข้าคิวแล้ว'); setQ(''); setRes([])
    }catch(e:any){notify(e.message||'เพิ่มเพลงไม่สำเร็จ')}
    setBusy(false)
  }
  const go=async(e:React.FormEvent)=>{
    e.preventDefault(); const t=q.trim(); if(!t) return
    if(/spotify\.com/.test(t)) return notify('ตอนนี้ยังเล่น Spotify ไม่ได้ ลองใช้ลิงก์ YouTube แทนนะ')
    const id=parseVideoId(t); if(id) return add(id)
    setBusy(true)
    try{setRes(await searchYT(t))}catch(e:any){notify(e.message)}
    setBusy(false)
  }
  return <div className="add">
    <h3>เพิ่มเพลงเข้าคิว</h3>
    <input value={nick} onChange={e=>setNick(e.target.value)} placeholder="ชื่อเล่นของคุณ" maxLength={20}/>
    <form onSubmit={go}><input value={q} onChange={e=>setQ(e.target.value)} placeholder="ชื่อเพลง / ศิลปิน / ลิงก์ YouTube"/><button disabled={busy}>{busy?'...':'ค้นหา / เพิ่ม'}</button></form>
    {res.map(r=><div className="res" key={r.id}><img src={thumb(r.id)} alt=""/><div className="meta"><b>{r.title}</b><small>{r.artist}</small></div><button disabled={busy} onClick={()=>add(r.id,r.title,r.artist)}>เพิ่ม</button></div>)}
  </div>
}
