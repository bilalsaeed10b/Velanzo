// Front and back photos are paired by colour, never inferred from gallery order.
const bottom = kind => ['denim','trousers'].includes(kind);
function cut(p) {
  if (p.category==='jeans') return 'denim';
  if (p.category==='trousers') return 'trousers';
  if (/hood/i.test(p.name)) return 'hood';
  if (p.category==='shirts') return 'shirt';
  if (p.category==='tops') return 'highneck';
  return 'crew';
}

async function loadImage(src) {
  if (!src) throw Error('Missing garment photo');
  const image=new Image();
  image.crossOrigin='anonymous';
  image.src=src;
  await image.decode();
  return image;
}

// Use a neutral back template only when a matching real back is unavailable.
// Sample the actual front fabric so variants do not depend on imprecise swatches.
function estimate(atlas,front,kind) {
  const index=['crew','hood','shirt','highneck','denim','trousers'].indexOf(kind);
  const w=atlas.naturalWidth/3, h=atlas.naturalHeight;
  const top=index<3?0:h*.45, height=index<3?h*.45:h*.55;
  const tmp=document.createElement('canvas');
  tmp.width=w; tmp.height=height;
  const t=tmp.getContext('2d',{willReadFrequently:true});
  t.drawImage(front,0,0,100,100);
  const sample=t.getImageData(bottom(kind)?31:39,bottom(kind)?68:51,9,10).data;
  const tone=[0,1,2].map(i=>sample.filter((_,j)=>j%4===i).sort()[45]);
  t.drawImage(atlas,index%3*w,top,w,height,0,0,tmp.width,tmp.height);
  const cloth=t.getImageData(0,0,tmp.width,tmp.height);
  const pixels=cloth.data;
  for(let i=0;i<pixels.length;i+=4) {
    const gray=pixels[i+1];
    if(gray>=249 || Math.abs(pixels[i]-pixels[i+2])>22) continue;
    const mask=Math.min(1,(249-gray)/28);
    for(let j=0;j<3;j++) {
      const base=tone[j];
      const shaded=base+(gray-192)*(.34+.003*base);
      pixels[i+j]=pixels[i+j]*(1-mask)+shaded*mask;
    }
  }
  t.putImageData(cloth,0,0);
  return tmp;
}

function preview(canvas,form) {
  const base=document.createElement('canvas');
  base.width=base.height=canvas.width=canvas.height=960;
  const surface=base.getContext('2d');
  const ctx=canvas.getContext('2d');
  let request=0, area, box, drag, ready=false;
  async function prepare(front,back,s) {
    const token=++request;
    ready=false;
    area=box=drag=null;
    ctx.clearRect(0,0,960,960);
    const estimated=s.source==='estimate';
    const img=estimated
      ? estimate(...await Promise.all([loadImage('assets/images/design-backs.webp'),loadImage(front)]),s.kind)
      : await loadImage(s.side==='front'?front:back);
    if(token!==request) return false;
    const k=948/Math.max(img.width,img.height);
    const w=img.width*k,h=img.height*k,x=(960-w)/2,y=(960-h)/2;
    surface.fillStyle='#fff';
    surface.fillRect(0,0,960,960);
    surface.drawImage(img,x,y,w,h);
    const pants=bottom(s.kind);
    const printWidth=w*(pants ? (estimated ? .213 : .195) : .43);
    const offset=pants ? s.leg*(s.side==='back' ? 1 : -1)*w*(estimated ? .18 : .166) : 0;
    let start=.306;
    if(pants) start=estimated ? .36 : .267;
    else if(s.kind==='hood') start=s.side==='back' ? .45 : .343;
    area={x:480+offset-printWidth/2,y:y+h*start,w:printWidth,h:h*((pants ? .838 : .789)-start)};
    ready=true;
    return true;
  }
  function paint(s,art) {
    if(!ready) return;
    ctx.drawImage(base,0,0);
    box=null;
    if(!art) return;
    const k=Math.min(area.w/art.width,area.h/art.height)*s.scale/100;
    const w=art.width*k,h=art.height*k;
    const x=area.x+(area.w-w)*(100+s.x)/200,y=area.y+(area.h-h)*(100+s.y)/200;
    box={x,y,w,h};
    ctx.drawImage(art,x,y,w,h);
  }
  const point=e=>{
    const r=canvas.getBoundingClientRect();
    return [(e.clientX-r.left)*960/r.width,(e.clientY-r.top)*960/r.height];
  };
  canvas.onpointerdown=e=>{
    if(!e.isPrimary||!box) return;
    const [x,y]=point(e);
    if(x<box.x-15||x>box.x+box.w+15||y<box.y-15||y>box.y+box.h+15) return;
    canvas.setPointerCapture(e.pointerId);
    drag=[x-box.x,y-box.y];
  };
  canvas.onpointermove=e=>{
    if(!drag||!box||!e.isPrimary) return;
    const [x,y]=point(e);
    if(area.w-box.w>1) form.elements.x.value=Math.round(200*(x-drag[0]-area.x)/(area.w-box.w)-100);
    if(area.h-box.h>1) form.elements.y.value=Math.round(200*(y-drag[1]-area.y)/(area.h-box.h)-100);
    form.elements.x.dispatchEvent(new Event('input'));
  };
  canvas.onlostpointercapture=()=>drag=null;
  function snapshot(size) {
    const out=document.createElement('canvas');
    out.width=out.height=size;
    out.getContext('2d').drawImage(canvas,0,0,size,size);
    for(const q of [.94,.85,.73,.6]) {
      const url=out.toDataURL('image/jpeg',q);
      if(url.length<(size===160?40000:650000)) return url;
    }
    return '';
  }
  return {prepare,paint,snapshot};
}

export function start(root, checkout) {
  const L=window.LUNA;
  const products=L.products.filter(p=>!p.soldOut);
  if(!products.length) throw Error('No garments are currently available.');
  document.title='Custom Designs | Velanzo';
  const studio=document.createElement('main');
  studio.className='container';
  studio.id='designer';
  studio.innerHTML=`
    <h1>Custom Designs</h1>
    <div class="design-contact"><span>Prefer to send your design directly?</span> <a data-chat href="https://wa.me/923141385681" target="_blank" rel="noopener noreferrer">WhatsApp ↗</a> <a href="https://ig.me/m/velanzoclothing" target="_blank" rel="noopener noreferrer">Instagram ↗</a>
      <small>Attach your artwork in the chat and include your preferred garment, colour and size.</small>
    </div>
    <div class="design-layout">
      <div class="design-stage">
        <div class="design-toolbar" role="group" aria-label="Choose print side">
          <button type="button" data-face="front">Front</button>
          <button type="button" data-face="back">Back</button>
        </div>
        <p data-photo-note role="status"></p>
        <div class="design-canvas"><canvas></canvas></div>
      </div>
      <form class="design-fields">
        <label class="wide">Choose a garment<select name="article"></select></label>
        <div class="wide design-product"><div><strong></strong><br><small>Plus PKR 500 printing per item</small></div></div>
        <label>Colour<select name="colour"></select></label>
        <label>Size<select name="size" required></select></label>
        <label>Quantity<input type="number" name="qty" required min="1" max="20" value="1"></label>
        <label class="wide" hidden>Leg<select name="leg"><option value="-1">Wearer’s right</option><option value="1">Wearer’s left</option></select></label>
        <label class="wide">Your artwork<input name="upload" type="file" required accept="image/png,image/jpeg,image/webp">
          <small>PNG, JPG or WebP up to 10 MB. Use a transparent PNG for a logo. The print follows the image edges, including any background.</small>
        </label>
        <label class="wide">Print size<input name="scale" type="range" min="10" max="100" value="58"></label>
        <label>Left / right<input name="x" type="range" min="-100" max="100" value="0"></label>
        <label>Up / down<input name="y" type="range" min="-100" max="100" value="-38"></label>
        <small class="wide">Keep artwork clear of zips and seams. Only upload artwork you have permission to print.</small>
        <p class="co-error wide" role="alert" hidden></p>
        <button class="btn btn--lg wide" type="submit">Review design</button>
        <small class="wide">Delivery calculated at checkout. Your artwork is sent to Velanzo only when you place your order.</small>
      </form>
    </div>`;
  const $=selector=>studio.querySelector(selector);
  const form=$('form'), f=form.elements, button=$('[type=submit]'), error=$('[role=alert]');
  const canvas=$('canvas'), view=preview(canvas,form);
  const note=$('[data-photo-note]');
  const faces=[...studio.querySelectorAll('[data-face]')];
  root.before(studio);
  root.hidden=true;
  let p, art, settings, refresh, uploading=false, loading=true, generation=0;
  const fee=500;
  function options(select,items) {
    select.replaceChildren(...items.map(([value,label])=>new Option(label,value)));
  }
  options(f.article,products.map(item=>[item.id,item.name]));
  f.article.value=(products.find(item=>/crewneck/i.test(item.name))||products[0]).id;

  function render() {
    settings.scale=Number(f.scale.value);
    settings.x=Number(f.x.value);
    settings.y=Number(f.y.value);
    view.paint(settings,art);
    button.disabled=uploading||loading;
    const units=Number(f.qty.value), amount=(p.price+fee)*units;
    button.textContent=uploading?'Preparing artwork…':'Review design · '+L.formatPrice(amount-window.VZSale.saving(amount,units));
    const colour=p.colors.find(c=>c.id===f.colour.value);
    const message=['Hi Velanzo, I’d like a custom print on '+p.name,p.hasColors?colour.name:'',f.size.value,settings.side+' print','Qty '+f.qty.value].filter(Boolean).join(' · ');
    $('[data-chat]').href='https://wa.me/923141385681?text='+encodeURIComponent(message);
  }
  async function show(side) {
    const token=++generation;
    const c=p.colors.find(c=>c.id===f.colour.value);
    const front=p.mainGroups.find(g=>g.byColor[c.id])?.byColor[c.id] || (p.colors.length===1?p.images[0]:null);
    const back=p.backs?.[c.id];
    const source=side==='back'&&!back?'estimate':'photo';
    $('[data-face=back]').textContent=back?'Back':'Back (estimated)';
    settings={version:2,kind:cut(p),side,source,leg:Number(f.leg.value)};
    faces.forEach(b=>b.setAttribute('aria-pressed',b.dataset.face===side));
    canvas.setAttribute('aria-label',p.name+' · '+c.name+' · '+side+' print preview');
    loading=true;
    note.textContent='Loading '+side+'…';
    render();
    try {
      if(!await view.prepare(front,back,settings)||token!==generation) return;
      loading=false;
      note.textContent=source==='estimate'?'Estimated back · Cut, details and colour may vary.':'Drag your artwork or use the placement sliders.';
      render();
    } catch {
      if(token!==generation) return;
      note.textContent='Photo unavailable. Try another colour or send your design by message.';
    }
  }
  function select() {
    p=L.getProduct(f.article.value);
    options(f.colour,p.colors.map(c=>[c.id,c.name]));
    options(f.size,[...(p.sizes.length>1?[['','Choose size']]:[]),...p.sizes.map(s=>[s,s])]);
    f.qty.max=Math.min(p.stock??20,20);
    f.qty.value=1;
    f.leg.parentElement.hidden=!bottom(cut(p));
    $('.design-product strong').textContent=L.formatPrice(p.price);
    show(settings?.side||'front');
  }
  f.article.onchange=select;
  f.colour.onchange=f.leg.onchange=()=>show(settings.side);
  for (const input of [f.scale,f.x,f.y,f.qty,f.size]) input.oninput=render;
  faces.forEach(b=>b.onclick=()=>show(b.dataset.face));
  select();

  f.upload.onchange=async()=>{
    const file=f.upload.files[0];
    art=null;
    error.hidden=true;
    if(!file) return render();
    uploading=f.upload.disabled=true;
    render();
    try {
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10000000)
        throw Error('Choose a PNG, JPG or WebP up to 10 MB.');
      const image=new Image();
      image.src=URL.createObjectURL(file);
      try { await image.decode(); } finally { URL.revokeObjectURL(image.src); }
      const sheet=document.createElement('canvas');
      for(const limit of [2400,1800,1400,1024,800]) {
        const ratio=Math.min(1,limit/Math.max(image.naturalWidth,image.naturalHeight));
        sheet.width=Math.max(1,Math.round(image.naturalWidth*ratio));
        sheet.height=Math.max(1,Math.round(image.naturalHeight*ratio));
        const ctx=sheet.getContext('2d');
        ctx.drawImage(image,0,0,sheet.width,sheet.height);
        const src=sheet.toDataURL('image/png');
        if(src.length>2800000) continue;
        const pixels=ctx.getImageData(0,0,sheet.width,sheet.height).data;
        if(!pixels.some((v,i)=>i%4===3&&v>0)) throw Error('The artwork is transparent. Choose another image.');
        const decoded=new Image();
        decoded.src=src;
        await decoded.decode();
        art=decoded;
        break;
      }
      if(!art) throw Error('Please choose a smaller image.');
    } catch(e) {
      f.upload.value='';
      error.textContent=e.message||'Could not read this image.';
      error.hidden=false;
    } finally {
      uploading=f.upload.disabled=false;
      render();
    }
  };
  function edit() {
    root.hidden=true;
    studio.hidden=false;
    window.scrollTo(0,0);
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if(!art||uploading||loading) return;
    const preview=view.snapshot(960);
    const thumb=view.snapshot(160);
    if(!preview.startsWith('data:image/jpeg;')||!thumb.startsWith('data:image/jpeg;')) {
      error.textContent='Preview unavailable. Please reload the page.';
      error.hidden=false;
      return;
    }
    const c=p.colors.find(c=>c.id===f.colour.value);
    const item={id:p.id,size:f.size.value,color:p.hasColors?c.name:null,qty:Number(f.qty.value)};
    const design={key:crypto.randomUUID(),settings,art:art.src.split(',')[1],
      preview:preview.split(',')[1],thumb:thumb.split(',')[1],price:p.price};
    studio.hidden=true;
    root.hidden=false;
    const order={item,fee,design,edit,finish:()=>{studio.remove();art=null;}};
    if(!refresh) refresh=checkout(order);
    else refresh(order);
    window.scrollTo(0,0);
  };
}
