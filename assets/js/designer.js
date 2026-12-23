import {viewer, cut, bottom} from './garment-v1.js';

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
    <div class="design-layout">
      <div class="design-stage">
        <div class="design-canvas"><canvas aria-label="Rotatable 3D garment preview"></canvas></div>
        <div class="design-toolbar">
          <button type="button" data-turn="-1" aria-label="Rotate left">↶</button>
          <button type="button" data-face="front">Front</button>
          <button type="button" data-face="back">Back</button>
          <button type="button" data-turn="1" aria-label="Rotate right">↷</button>
          <input aria-label="Model zoom" type="range" min="70" max="175" value="100" id="modelZoom">
        </div>
        <p>Drag to rotate · Use the slider to zoom<br>3D mockup. Actual cut, fabric and colour may vary.</p>
      </div>
      <form class="design-fields">
        <label class="wide">Choose a garment<select name="article"></select></label>
        <div class="wide design-product"><img alt="Selected garment"><div><strong></strong><br><small>Plus PKR 500 printing per item</small></div></div>
        <label>Colour<select name="colour"></select></label>
        <label>Size<select name="size" required></select></label>
        <label>Quantity<input type="number" name="qty" required min="1" max="20" value="1"></label>
        <label>Print side<select name="side"><option value="front">Front</option><option value="back">Back</option></select></label>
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
  const zoom=$('#modelZoom');
  const model=viewer($('canvas'));
  root.before(studio);
  root.hidden=true;
  let p, art, settings, refresh, uploading=false;
  const fee=500;
  function options(select,items) {
    select.replaceChildren(...items.map(([value,label])=>new Option(label,value)));
  }
  options(f.article,products.map(item=>[item.id,item.name]));
  f.article.value=(products.find(item=>/crewneck/i.test(item.name))||products[0]).id;

  function render() {
    const c=p.colors.find(c=>c.id===f.colour.value);
    const kind=cut(p);
    const grey=/light gr[ea]y/i.test(c.name);
    let hex=grey?'#ceced0':c.hex;
    if(kind==='denim') hex=/olive/i.test(c.name)?'#5f6049':/dark/i.test(c.name)?'#203043':'#385675';
    if(kind==='block') hex=/navy/i.test(c.name)?'#d2d2d6':'#afafb2';
    if(kind==='halfzip') hex='#c6c6c6';
    if(!/^#[0-9a-f]{6}$/i.test(hex)) hex='#888888';
    settings={version:1,kind,hex,panel:/blue|navy/i.test(c.name)?'#202e4a':'#252529',
      side:f.side.value,leg:Number(f.leg.value),scale:Number(f.scale.value),x:Number(f.x.value),y:Number(f.y.value)};
    model.update(settings,art);
    button.textContent=uploading?'Preparing artwork…':'Review design · '+L.formatPrice((p.price+fee)*Number(f.qty.value));
  }
  function colour() {
    const c=p.colors.find(c=>c.id===f.colour.value);
    $('.design-product img').src=L.bagImage(p,{color:c.name})||'assets/images/velanzo-logo-color.png';
    render();
  }
  function select() {
    p=L.getProduct(f.article.value);
    options(f.colour,p.colors.map(c=>[c.id,c.name]));
    options(f.size,[...(p.sizes.length>1?[['','Choose size']]:[]),...p.sizes.map(s=>[s,s])]);
    f.qty.max=Math.min(p.stock??20,20);
    f.qty.value=1;
    f.leg.parentElement.hidden=!bottom(cut(p));
    $('.design-product strong').textContent=L.formatPrice(p.price);
    colour();
  }
  f.article.onchange=select;
  f.colour.onchange=colour;
  for (const input of [f.scale,f.x,f.y,f.leg,f.side,f.qty]) input.oninput=()=>{
    if(input!==f.qty) model.face(f.side.value);
    render();
  };
  zoom.oninput=()=>model.zoom(zoom.value/100);
  studio.querySelectorAll('[data-face]').forEach(b=>b.onclick=()=>model.face(b.dataset.face));
  studio.querySelectorAll('[data-turn]').forEach(b=>b.onclick=()=>model.rotate(Number(b.dataset.turn)*Math.PI/6));
  select();

  f.upload.onchange=async()=>{
    const file=f.upload.files[0];
    art=null;
    error.hidden=true;
    if(!file) return render();
    uploading=button.disabled=f.upload.disabled=true;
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
      model.face(f.side.value);
    } catch(e) {
      f.upload.value='';
      error.textContent=e.message||'Could not read this image.';
      error.hidden=false;
    } finally {
      uploading=button.disabled=f.upload.disabled=false;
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
    if(!art||uploading) return;
    zoom.value=100;
    const preview=model.snapshot(settings.side,960);
    const thumb=model.snapshot(settings.side,160);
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
    const order={item,fee,design,edit,finish:()=>{model.dispose();studio.remove();art=null;}};
    if(!refresh) refresh=checkout(order);
    else refresh(order);
    window.scrollTo(0,0);
  };
}
