// Resize before transfer; server always decodes, validates and re-encodes again.
export async function compressMenuImage(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size>5*1024*1024) throw new Error('Elegí JPEG, PNG o WebP de hasta 5 MB');
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width<16 || bitmap.height<16 || bitmap.width*bitmap.height>16000000) throw new Error('Imagen de 16 px mínimo y hasta 16 MP');
    const ratio = Math.min(1,800/bitmap.width,800/bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width=Math.round(bitmap.width*ratio);canvas.height=Math.round(bitmap.height*ratio);
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
    let blob;
    for (const quality of [.8,.7,.6,.5]) {
      blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',quality));
      if (blob && blob.size<=100*1024) break;
    }
    if (!blob || blob.size>650*1024) throw new Error('No se pudo comprimir la imagen; elegí otra fotografía');
    return await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(new Error('No se pudo leer la imagen'));reader.readAsDataURL(blob);});
  } finally { bitmap.close(); }
}
