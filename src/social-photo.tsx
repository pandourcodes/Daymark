import { useState } from 'react';

export function Avatar({name,photo}:{name:string;photo?:string|null}) {
  return <span className="social-avatar" aria-hidden="true">
    {photo?<img src={photo} alt=""/>:name.replace(/^@/,'').slice(0,2).toUpperCase()||'D'}
  </span>;
}

export async function resizePhoto(file:File) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10_000_000) {
    throw Error('Choose a JPEG, PNG, or WebP under 10 MB.');
  }
  const bitmap=await createImageBitmap(file).catch(()=>{throw Error('This photo could not be opened.');});
  try {
    const canvas=document.createElement('canvas');
    canvas.width=192;canvas.height=192;
    const ctx=canvas.getContext('2d');
    if(!ctx) throw Error('Daymark could not prepare the photo.');
    const size=Math.min(bitmap.width,bitmap.height);
    ctx.fillStyle='#ffffff';
    ctx.fillRect(0,0,192,192);
    ctx.drawImage(bitmap,(bitmap.width-size)/2,(bitmap.height-size)/2,size,size,0,0,192,192);
    return canvas.toDataURL('image/jpeg',.82);
  } finally {bitmap.close();}
}

export function PhotoSettings({name,photo,busy,save}:{name:string;photo:string|null;busy:boolean;save:(photo:string|null)=>void}) {
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  return <div className="social-profile-photo">
    <Avatar name={name} photo={photo}/>
    <div><strong>Profile photo</strong><p className="social-note">Visible to accepted friends and challenge members.</p>
      <label>Choose photo<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy||loading} onChange={event=>{
        const input=event.currentTarget;
        const file=input.files?.[0];
        input.value='';
        if(!file) return;
        setError('');setLoading(true);
        void resizePhoto(file).then(save).catch(reason=>setError(String(reason.message||reason))).finally(()=>setLoading(false));
      }}/></label>
      {photo&&<button className="secondary" disabled={busy||loading} onClick={()=>save(null)}>Remove photo</button>}
      {error&&<p className="form-error" role="alert">{error}</p>}
    </div>
  </div>;
}
