import {Route,Routes} from 'react-router-dom'
import {Home,Room,Tv} from './pages'
import {Msg} from './ui'
export default function App(){
  return <Routes>
    <Route path="/" element={<Home/>}/>
    <Route path="/room/:code" element={<Room/>}/>
    <Route path="/tv/:code" element={<Tv/>}/>
    <Route path="*" element={<Msg title="ไม่พบหน้านี้" text="ลิงก์อาจพิมพ์ผิดนะ"/>}/>
  </Routes>
}
