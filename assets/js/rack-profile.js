// Side-on rack previews. Drape a fabric sample from the catalogue photo
// over a garment-specific outline, keeping the original front photo intact.
window.LUNA.drawRackProfile = (canvas, product, img) => {
  const ctx = canvas.getContext('2d');
  const pants = ['trousers','jeans'].includes(product.category);
  const hood = /hoodie/i.test(product.name);
  const collar = /shirt\b/i.test(product.name) && product.category === 'shirts';
  const short = /crop/i.test(product.name);
  const seed = parseInt(product.id.slice(0,4),16) || 1;
  canvas.width = 240;
  canvas.height = 800;
  ctx.scale(2,2);
  function shade(x, width, colors) {
    const gradient = ctx.createLinearGradient(x,0,x+width,0);
    colors.forEach((c,i) => gradient.addColorStop(i/(colors.length-1),c));
    return gradient;
  }
  function seam(d, color, width=1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(new Path2D(d));
  }
  const hook = 'M50 10 C51 -3 70 -2 70 9 C70 17 60 16 60 25 V44';
  seam(hook,'#726f6a',1.9);
  seam(hook,'#d5d4d1',.8);
  ctx.translate(60,34);
  ctx.rotate(((seed%7)-3)*.006);
  ctx.scale(1, pants ? 1 : short ? .77 : .88 + seed%5*.014);
  ctx.translate(-60,-34);
  const folds = ['#0008','#fff1','#0002','#0008','#0004','#fff1','#0001','#0006','#fff1','#0004','#0008'];
  const rounded = ['#0008','#0003','#ffffff16','#fff1','#0001','#0003','#0008'];
  function cloth(d,x,y,w,h,lighting=rounded) {
    const path = new Path2D(d);
    ctx.save();
    ctx.clip(path);
    const W = img.naturalWidth, H = img.naturalHeight;
    // Stay inside one leg or one side of the chest, clear of zips and buttons.
    if (W && H) ctx.drawImage(img,
      W * (pants ? .32 : .29), H * (pants ? .17 : .39),
      W * (pants ? .125 : .135), H * (pants ? .68 : .18), x,y,w,h);
    else {
      ctx.fillStyle = product.colors[0]?.hex || '#777';
      ctx.fillRect(x,y,w,h);
    }
    ctx.fillStyle = shade(x,w,lighting);
    ctx.fillRect(x,y,w,h);
    ctx.restore();
    seam(d,'#0003',.7);
  }
  if (pants) {
    seam('M37 47V34H82V47M60 30V36','#706f6b',3);
    cloth('M34 41H86L93 175L100 378L54 375L49 191L24 365L14 360L27 180Z',13,40,88,340,folds);
    cloth('M36 43L76 44Q76 151 67 211L59 386Q37 389 19 381L30 167Z',18,41,60,350);
    seam('M43 46L40 162L29 376M19 374Q37 382 59 379','#e7d2ab77',1.2);
    seam('M35 59L87 59M63 65Q65 90 77 90','#15100f66',1.4);
    seam('M38 35V49M81 35V49','#777675',5);
    return;
  }
  seam('M45 57Q60 12 75 57','#d0a372',9);
  cloth('M50 39Q43 42 37 65Q25 85 31 170L21 300Q23 320 19 347Q29 356 49 351Q58 358 68 350L95 353Q100 321 94 293Q94 239 87 178L85 78Q84 53 70 40Z',17,32,84,330,folds);
  seam('M21 330Q36 337 58 332L96 334M28 142Q33 192 29 235','#0003',1.2);
  if (hood) {
    cloth('M59 39Q92 22 100 44Q110 70 98 112Q92 149 82 156L73 99L40 64Q35 41 59 39Z',35,28,72,130);
    seam('M97 42Q103 70 85 106M52 44Q76 40 87 56','#fff3',1.2);
  } else if (collar || /high neck|halfneck/i.test(product.name)) {
    cloth('M40 33L80 31L85 60L39 59Z',38,30,48,32);
    seam('M41 35L79 33','#fff4');
  }
  // The nearer sleeve covers the torso and casts a narrow shadow along its seam.
  ctx.save();
  ctx.shadowColor = '#0007';
  ctx.shadowBlur = 9;
  ctx.shadowOffsetX = 5;
  ctx.fillStyle = '#0004';
  const sleeve = 'M45 65 Q58 46 72 64 Q90 94 79 175 Q78 225 72 264 L74 296 Q79 306 73 313 L74 326 L71 335 L68 368 Q51 373 35 366 L34 337 Q26 329 30 318 Q24 308 30 294 Q25 254 34 195 Q31 94 45 65Z';
  ctx.fill(new Path2D(sleeve));
  ctx.restore();
  cloth(sleeve,23,49,63,327);
  seam('M40 78Q63 68 77 84M31 316Q42 309 52 314M34 337Q50 340 71 335M33 329Q40 334 48 331M55 311L73 304','#0003',1.5);
  seam('M39 80Q62 70 77 86M35 339Q50 342 71 337M41 193Q35 255 37 293','#ffffff35');
  for(let x=37;x<68;x+=2) seam('M'+x+' 341l-1 25','#0002',.7);
};
