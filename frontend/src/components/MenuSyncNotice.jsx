import {createPortal} from 'react-dom';
import { useEffect, useState } from 'react';
export function MenuSyncNotice() {
  const [notice, setNotice] = useState(null);
  useEffect(() => {
    const receive = event => setNotice(event.detail);
    window.addEventListener('club22:menu-sync', receive);
    return () => window.removeEventListener('club22:menu-sync', receive);
  }, []);
  if (!notice) return null;
  const message = notice.message || (notice.status === 'published' ? 'Cambios guardados y carta publicada. Recargá la carta para verlos.' : notice.status === 'error' ? 'Cambios guardados. Error al publicar la carta: revisá Publicación en Carta digital.' : 'Cambios guardados. Publicación de la carta pendiente.');
  const target = notice.status === 'error' ? document.querySelector('dialog[open]') || document.body : document.body;
  return createPortal(<div role={notice.status === 'error' ? 'alert' : 'status'} className={`fixed bottom-24 right-4 z-50 max-w-sm text-white rounded-lg border p-4 shadow-xl ${notice.status === 'published' ? 'bg-green-950 border-green-600' : notice.status === 'error' ? 'bg-red-950 border-red-600' : 'bg-amber-950 border-amber-600'}`}><p>{message}</p><button className="mt-2 underline" onClick={() => setNotice(null)}>Cerrar aviso</button></div>,target);
}
