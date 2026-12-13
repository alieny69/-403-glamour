import {useCallback,useState} from 'react'
import {useNavigate,useParams} from 'react-router-dom'
import {Room as RoomT,Song,ensureUser,supabase,useOnline,usePlayback,useRoom} from './lib'
import {AddSong,Deco,Heart,Msg,Playlist,QrBox,Splash,Stage,fmt} from './ui'

function useToast(){
  const [t,setT]=useState('')
  const notify=useCallback((m:string)=>{setT(m);setTimeout(()=>setT(''),4000)},[])
  return {toast:t?<div className="toast">{t}</div>:null,notify}
}
function useVol(){
  const [v,setV]=useState(Number(localStorage.getItem('glamour_vol')||80))
  return [v,(n:number)=>{setV(n);localStorage.setItem('glamour_vol',String(n))}] as const
}

export function Home(){
  const nav=useNavigate()
  const [c,setC]=useState(''),[name,setName]=useState(''),[pin,setPin]=useState(''),[busy,setBusy]=useState(false),[err,setErr]=useState('')
  const create=async(e:React.FormEvent)=>{
    e.preventDefault();setBusy(true);setErr('')
    try{await ensureUser();const {data,error}=await supabase.rpc('create_room',{p_name:name,p_pin:pin});if(error) throw error;nav('/room/'+data)}
    catch(x:any){setErr(x.message||'สร้างห้องไม่สำเร็จ')}
    setBusy(false)
  }
  return <div className="page center"><Deco/>
    <div style={{width:'100%',maxWidth:900,textAlign:'center'}}>
      <h1 className="homeh"><Heart/> 403 GLAMOUR <Heart/></h1><p className="sub">ห้องเพลงเล็ก ๆ ของพวกเรา · MUSIC ROOM</p>
      <div className="two">
        <form className="card" onSubmit={create} style={{display:'grid'}}><h2>สร้างห้องใหม่</h2>
          <input value={name} onChange={e=>setName(e.target.value)} placeholder="ชื่อห้อง" maxLength={40} required/>
          <input type="password" value={pin} onChange={e=>setPin(e.target.value)} placeholder="ตั้งรหัสเจ้าของห้อง (4 ตัวขึ้นไป)" minLength={4} required/>
          <small>รหัสนี้ใช้ยืนยันความเป็นเจ้าของ ถ้าเปลี่ยนเครื่อง</small>
          <button disabled={busy}>{busy?'กำลังสร้าง...':'สร้างห้อง'}</button>{err&&<small className="err">{err}</small>}</form>
        <form className="card" style={{display:'grid',alignContent:'start'}} onSubmit={e=>{e.preventDefault();if(c.trim()) nav('/room/'+c.trim().toUpperCase())}}><h2>เข้าห้องด้วยรหัส</h2>
          <input value={c} onChange={e=>setC(e.target.value)} placeholder="รหัสห้อง เช่น MUSIC001"/><button>เข้าห้อง</button>
          <button type="button" onClick={()=>nav('/room/MUSIC001')}>เข้าห้อง 403 GLAMOUR</button></form>
      </div></div></div>
}

function Settings({room,notify}:{room:RoomT;notify:(m:string)=>void}){
  const [name,setName]=useState(room.name),[allow,setAllow]=useState(room.allow_guest_add),[max,setMax]=useState(room.max_per_user)
  const save=async()=>{
    const {error}=await supabase.from('rooms').update({name:name.trim(),allow_guest_add:allow,max_per_user:max}).eq('id',room.id)
    notify(error?'บันทึกไม่สำเร็จ (ชื่อห้องต้องยาว 1-40 ตัวอักษร)':'บันทึกการตั้งค่าแล้ว')
  }
  return <details className="settings"><summary>ตั้งค่าห้อง (เจ้าของ)</summary>
    <input value={name} onChange={e=>setName(e.target.value)} maxLength={40} placeholder="ชื่อห้อง"/>
    <label><input type="checkbox" checked={allow} onChange={e=>setAllow(e.target.checked)}/> เปิดให้เพื่อนเพิ่มเพลงได้</label>
    <label>จำกัดเพลงต่อคน (0 = ไม่จำกัด) <input type="number" min={0} max={50} value={max} onChange={e=>setMax(Number(e.target.value))} style={{width:90}}/></label>
    <button onClick={save}>บันทึก</button></details>
}

export function Room(){
  const {code=''}=useParams()
  const {room,songs,state,uid,status,members}=useRoom(code)
  const online=useOnline(),{toast,notify}=useToast(),[vol,setVol]=useVol()
  const [audioOn,setAudioOn]=useState(false),[t,setT]=useState({c:0,d:0}),[pin,setPin]=useState('')
  const {current,advance,prev}=usePlayback(room,songs,state,audioOn,notify)
  if(status==='loading') return <Splash text="กำลังเปิดห้องเพลง..."/>
  if(status==='notfound') return <Msg title="ไม่พบห้องเพลงนี้" text="ลองตรวจรหัสห้องอีกครั้งนะ"/>
  if(status==='error'||!room) return <Msg title="เชื่อมต่อไม่ได้" text="ตรวจสอบอินเทอร์เน็ต หรือค่า Supabase ในไฟล์ .env แล้วลองใหม่นะ"/>
  const isOwner=room.owner_id===uid
  const toggle=async()=>{
    if(!state) return
    if(!current){await supabase.from('room_state').update({is_playing:true}).eq('room_id',room.id);advance(true);return}
    const {error}=await supabase.from('room_state').update({is_playing:!state.is_playing,updated_at:new Date().toISOString()}).eq('room_id',room.id)
    if(error) notify(error.message)
  }
  const del=async(s:Song)=>{const {error}=await supabase.from('songs').delete().eq('id',s.id);if(error) notify('ลบเพลงไม่สำเร็จ')}
  const move=async(from:number,to:number)=>{
    if(to<0||to>=songs.length||from===to) return
    const ids=songs.map(s=>s.id); ids.splice(to,0,ids.splice(from,1)[0])
    const {error}=await supabase.rpc('reorder_songs',{p_room:room.id,p_ids:ids}); if(error) notify(error.message)
  }
  const claim=async(e:React.FormEvent)=>{
    e.preventDefault()
    const {data}=await supabase.rpc('claim_room',{p_code:room.room_code,p_pin:pin})
    if(data) location.reload(); else notify('รหัสเจ้าของห้องไม่ถูกต้อง')
  }
  return <div className="page"><Deco/>
    <header className="top"><h1><Heart/> {room.name} <Heart/></h1><span className="pill"><i/>{online?`ห้องกำลังเปิด · ${members.length} คนในห้อง`:'ออฟไลน์'}</span></header>
    {!online&&<div className="banner">เชื่อมต่อไม่ได้ ตรวจสอบอินเทอร์เน็ตนะ</div>}
    <main className="grid">
      <section className="card player">
        <div className="nowrow"><span className="arrow" aria-hidden="true">&gt;</span>
          <Stage song={current} playing={!!state?.is_playing} audioOn={audioOn} volume={vol} onTime={(c,d)=>setT({c,d})} onEnded={()=>advance(false)} onUnplayable={()=>{notify('เพลงนี้เล่นไม่ได้ ข้ามให้แล้วนะ');advance(false)}}/>
          <span className="arrow" aria-hidden="true">&lt;</span></div>
        <small className="deco-en">NOW PLAYING</small>
        <h2>{current?.title||'ยังไม่มีเพลงที่กำลังเล่น'}</h2>
        <p>{current?`${current.artist||''} · YouTube`:'เพิ่มเพลงโปรดของคุณได้เลย'}</p>
        <div className="bar"><i style={{width:t.d?`${t.c/t.d*100}%`:'0%'}}/></div>
        <div className="times"><span>{fmt(t.c)}</span><span>{fmt(t.d)}</span></div>
        <div className="ctrl">
          {isOwner&&<><button onClick={prev}>ก่อนหน้า</button><button onClick={toggle}>{state?.is_playing?'หยุดชั่วคราว':'เล่น'}</button><button onClick={()=>advance(true)}>ถัดไป</button></>}
          <button onClick={()=>setAudioOn(a=>!a)}>{audioOn?'ปิดเสียงเครื่องนี้':'เปิดเสียงเครื่องนี้'}</button>
          <a className="btn" href={`/tv/${room.room_code}`} target="_blank" rel="noreferrer">โหมดทีวี</a>
        </div>
        <label className="vol">เสียง <input type="range" min={0} max={100} value={vol} onChange={e=>setVol(Number(e.target.value))}/></label>
        <small>{state?.is_playing?'สถานะ: กำลังเล่น':'สถานะ: หยุดอยู่'} · เสียงออกเฉพาะเครื่องที่กด "เปิดเสียงเครื่องนี้"</small>
        <div className="members">ในห้อง: {members.join(', ')||'-'}</div>
      </section>
      <section className="card list">
        <h2>PLAYLIST</h2><p className="sub">{room.name} · {songs.length} เพลงในคิว{isOwner&&songs.length>1?' · ลากหรือกด ▲▼ เพื่อเรียงลำดับ':''}</p>
        {songs.length?<Playlist songs={songs} currentId={current?.id} uid={uid} isOwner={isOwner} onDelete={del} onMove={isOwner?move:undefined}/>:<p className="empty">ยังไม่มีเพลงในคิว<br/>มาเติมเพลงให้ห้องนี้กัน</p>}
      </section>
      <section className="card bottom">
        <QrBox room={room}/>
        <div>
          <AddSong roomId={room.id} notify={notify}/>
          {isOwner?<Settings key={room.id} room={room} notify={notify}/>:<form className="claim" onSubmit={claim}><input type="password" value={pin} onChange={e=>setPin(e.target.value)} placeholder="รหัสเจ้าของห้อง (ถ้าเป็นเจ้าของ)"/><button>ยืนยัน</button></form>}
        </div>
      </section>
    </main>
    <footer>made with <Heart/> for our little music room · Y2K edition</footer>
    {toast}
  </div>
}

export function Tv(){
  const {code=''}=useParams()
  const {room,songs,state,status,members}=useRoom(code,'ทีวี')
  const {toast,notify}=useToast()
  const [audioOn,setAudioOn]=useState(false),[t,setT]=useState({c:0,d:0})
  const {current,advance}=usePlayback(room,songs,state,audioOn,notify)
  if(status==='loading') return <Splash text="กำลังเปิดโหมดทีวี..."/>
  if(status!=='ready'||!room) return <Msg title="เปิดห้องไม่ได้" text="ตรวจรหัสห้องและอินเทอร์เน็ตนะ"/>
  const next=songs.filter(s=>s.id!==current?.id)
  return <div className="page tv"><Deco/>
    <header className="top"><h1><Heart/> {room.name} <Heart/></h1><span className="pill"><i/>ห้องกำลังเปิด · {Math.max(0,members.length-1)} คน</span></header>
    <main className="tvgrid">
      <section className="card player">
        <Stage song={current} playing={!!state?.is_playing} audioOn={audioOn} volume={100} onTime={(c,d)=>setT({c,d})} onEnded={()=>advance(false)} onUnplayable={()=>{notify('เพลงนี้เล่นไม่ได้ ข้ามให้แล้วนะ');advance(false)}}/>
        <small className="deco-en">NOW PLAYING</small>
        <h2>{current?.title||'ยังไม่มีเพลงที่กำลังเล่น'}</h2>
        <p>{current?.artist||'สแกน QR เพื่อเพิ่มเพลงจากมือถือ'}</p>
        <div className="bar"><i style={{width:t.d?`${t.c/t.d*100}%`:'0%'}}/></div>
        <div className="times"><span>{fmt(t.c)}</span><span>{fmt(t.d)}</span></div>
      </section>
      <section className="card list"><h2>UP NEXT</h2>
        {next.length?<Playlist songs={next} count={6}/>:<p className="empty">ยังไม่มีเพลงถัดไป</p>}</section>
      <section className="card"><QrBox room={room} big/></section>
    </main>
    {!audioOn&&<button className="gate" onClick={()=>setAudioOn(true)}><Heart/> แตะเพื่อเปิดเสียงที่ทีวีเครื่องนี้</button>}
    {toast}
  </div>
}
