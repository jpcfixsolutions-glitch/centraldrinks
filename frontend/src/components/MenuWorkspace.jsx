import {useEffect,useState} from 'react';
import {BookOpen,Utensils,LogOut} from 'lucide-react';
import {CartaDigital} from './CartaDigital.jsx';
import {CartaView} from './CartaView.jsx';
import {MenuSyncNotice} from './MenuSyncNotice.jsx';
import {apiFetch} from '../lib/api.js';
import './menuWorkspace.css';

export function MenuWorkspace({user,onLogout}) {
  const [tab,setTab]=useState('digital');
  const [catalog,setCatalog]=useState(null);
  const [error,setError]=useState('');
  const [touchOpen,setTouchOpen]=useState(false);
  useEffect(()=>{
    if(tab!=='internal')return;
    let alive=true;setCatalog(null);setError('');
    apiFetch('/menu/internal').then(data=>{if(alive)setCatalog(data);}).catch(err=>{if(alive)setError(err.message);});
    return ()=>{alive=false;};
  },[tab]);
  const navigate=next=>{setTab(next);setTouchOpen(false);};
  return <div className={`menu-workspace menu-with-sidebar ${touchOpen?'menu-sidebar-touch-open':''} min-h-screen bg-black text-white`}>
    {touchOpen&&<button className="menu-side-scrim" aria-label="Cerrar navegación" onClick={()=>setTouchOpen(false)}/>}
    <aside id="menu-side-navigation" className="menu-desktop-sidebar" aria-label="Navegación de carta" onPointerLeave={event=>{if(event.pointerType==='mouse')setTouchOpen(false);}} onKeyDown={event=>{if(event.key==='Escape')setTouchOpen(false);}}>
      <div className="menu-side-brand"><button aria-label="Abrir o cerrar navegación" title="Abrir o cerrar navegación" aria-controls="menu-side-links" onClick={()=>setTouchOpen(value=>!value)}>C22</button><strong className="menu-side-label">Club 22</strong></div>
      <nav id="menu-side-links" aria-label="Secciones autorizadas" className="menu-side-links">
        {[{id:'digital',label:'Modificar carta digital',Icon:BookOpen},{id:'internal',label:'Carta de mozos',Icon:Utensils}].map(({id,label,Icon})=><button key={id} aria-label={label} title={label} aria-current={tab===id?'page':undefined} onClick={()=>navigate(id)}><Icon aria-hidden="true"/><span className="menu-side-label">{label}</span></button>)}
        <button className="menu-side-logout" aria-label="Cerrar sesión" title="Cerrar sesión" onClick={onLogout}><LogOut aria-hidden="true"/><span className="menu-side-label">Cerrar sesión</span></button>
      </nav>
    </aside>
    <div className="menu-workspace-main"><header className="menu-workspace-header"><div><strong>Club 22</strong><p>{user.sucursalNombre} · Administrador de carta</p></div></header>
    <MenuSyncNotice/>
    {tab==='digital'?<CartaDigital/>:error?<p role="alert" className="digital-error">{error}</p>:catalog?<CartaView onVolver={()=>setTab('digital')} categorias={catalog.categories} productos={catalog.products} esAdministrador={false}/>:<p role="status" className="p-6">Cargando carta de mozos…</p>}
    </div>
  </div>;
}
