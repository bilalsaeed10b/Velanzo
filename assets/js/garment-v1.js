// Keep this renderer version stable for designs already ordered.
import * as T from '../vendor/three170/build/three.module.min.js';

export const bottom = kind => ['denim','trousers'].includes(kind);
export function cut(p) {
  const n = p.name.toLowerCase();
  if (p.category === 'jeans') return 'denim';
  if (p.category === 'trousers') return 'trousers';
  if (n.includes('hood')) return n.includes('crop') ? 'crop' : n.includes('full') ? 'ziphood' : 'hood';
  if (n.includes('colour-block')) return 'block';
  if (n.includes('zip')) return 'halfzip';
  if (p.category === 'shirts') return 'shirt';
  if (p.category === 'tops') return 'highneck';
  return 'crew';
}

const tau = 2*Math.PI;
export function viewer(canvas) {
  const renderer = new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  renderer.setClearColor(0xf3f3f1);
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-2,2,2,-2,.1,20);
  camera.position.set(0,0,7);
  const model = new T.Group();
  scene.add(model,new T.HemisphereLight(0xffffff,0xaba6a2,1.55));
  for (const [x,y,z,power] of [[-4,5,4,2],[3,2,-4,2.2],[4,1,2,.55]]) {
    const light = new T.DirectionalLight(0xffffff,power);
    light.position.set(x,y,z);
    scene.add(light);
  }
  const surface = document.createElement('canvas');
  surface.width = 2048;
  surface.height = 1024;
  const ctx = surface.getContext('2d');
  const texture = new T.CanvasTexture(surface);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = Math.min(4,renderer.capabilities.getMaxAnisotropy());
  const printed = new T.MeshStandardMaterial({map:texture,roughness:1,side:T.DoubleSide});
  let yaw=0, zoom=1, pitch=0, last='', frame, start, disposed=false;
  function draw() {
    frame=0;
    if (disposed) return;
    model.rotation.set(pitch,yaw,0,'YXZ');
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
  }
  function redraw() { if (!frame) frame=requestAnimationFrame(draw); }
  function resize() {
    if (!canvas.clientWidth) return;
    const size = Math.min(1200,Math.round(canvas.clientWidth*Math.min(devicePixelRatio,2)));
    renderer.setSize(size,size,false);
    redraw();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  canvas.onpointerdown = e => {
    if (!e.isPrimary) return;
    canvas.setPointerCapture(e.pointerId);
    start = [e.clientX,e.clientY,yaw,pitch];
  };
  canvas.onpointermove = e => {
    if (!start || !e.isPrimary) return;
    yaw=start[2]+(e.clientX-start[0])*tau/canvas.clientWidth;
    pitch=Math.max(-.48,Math.min(.48,start[3]+(e.clientY-start[1])*.006));
    redraw();
  };
  canvas.onlostpointercapture = () => start=null;
  function face(side) {
    yaw=side==='back'?Math.PI:0;
    pitch=0;
    redraw();
  }
  function clear() {
    for (const part of [...model.children]) {
      part.geometry.dispose();
      if (part.material!==printed) part.material.dispose();
      model.remove(part);
    }
  }

  // Loft fabric around elliptical cross sections. Keep the texture seam at the side.
  function loft(rows,mat,fold=.012,hood=false,neck=0) {
    const vertices=[], uv=[], indices=[], count=96;
    const length=rows[0][0]-rows.at(-1)[0];
    let row=0;
    for (let j=0;j<rows.length-1;j++) {
      const a=rows[j], b=rows[j+1], steps=Math.max(1,Math.ceil((a[0]-b[0])/.055));
      for(let k=j?1:0;k<=steps;k++,row++) {
        const [y,w,d,x=0,z=0] = Array.from({length:5},(_,i)=>(a[i]||0)+((b[i]||0)-(a[i]||0))*k/steps);
        const v=(rows[0][0]-y)/length;
        for(let i=0;i<=count;i++) {
          const u=i/count, t=(u-.25)*tau;
          const r=fold*(Math.sin(13*t+2*v)+.48*Math.sin(23*t-4*v)+Math.sin(33*v+4*Math.sin(t))*Math.pow(Math.abs(Math.sin(t)),4));
          const X=x+(w+r)*Math.sin(t), Z=z+(d+r)*Math.cos(t);
          const dip=neck*Math.max(0,Math.cos(t))**2*Math.max(0,1-(rows[0][0]-y)/.42);
          vertices.push(...(hood?[X,Z,y]:[X,y-dip,Z]));
          uv.push(u,1-v);
          if (i<count && row) {
            const n=(row-1)*(count+1)+i;
            indices.push(n,n+count+1,n+1,n+1,n+count+1,n+count+2);
          }
        }
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    model.add(new T.Mesh(geo,mat));
  }
  function seam(points,material,radius=.006) {
    const path=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
    model.add(new T.Mesh(new T.TubeGeometry(path,36,radius,6,false),material));
  }
  function build(s) {
    clear();
    const {kind,hex}=s;
    const colour=new T.Color(hex);
    const fabric=(shade=1)=>new T.MeshStandardMaterial({color:colour.clone().multiplyScalar(shade),side:T.DoubleSide,roughness:1});
    if (bottom(kind)) {
      loft([[1.62,.78,.29],[1.46,.79,.3],[1.22,.85,.34],[.96,.86,.33],[.83,.8,.27],[.78,.64,.18],[.74,.49,.09]],fabric(),.006);
      loft([[1.65,.77,.29],[1.63,.79,.31],[1.48,.8,.32],[1.46,.79,.31]],fabric(.79),.005);
      const thread=()=>fabric(1.5);
      seam([[-.04,1.48,.32],[-.04,1.2,.35],[-.04,1.05,.35],[.01,.91,.34]],fabric(.57),.012);
      seam([[.09,1.48,.32],[.09,1.2,.35],[.07,1.04,.35],[.01,.91,.34]],thread());
      const button=new T.Mesh(new T.CylinderGeometry(.034,.034,.018,24),new T.MeshStandardMaterial({color:0x998269}));
      button.rotation.x=Math.PI/2;
      button.position.set(0,1.56,.32);
      model.add(button);
      for (const sign of [-1,1]) {
        const x=sign*.43;
        seam([[sign*.44,1.47,.27],[sign*.54,1.31,.268],[sign*.67,1.24,.223],[sign*.805,1.22,.124]],thread(),.009);
        seam([[sign*.258,1.64,.302],[sign*.258,1.55,.32],[sign*.258,1.434,.304]],fabric(.92),.032);
        seam([[sign*.216,1.31,-.333],[sign*.235,1.04,-.33],[sign*.426,.975,-.304],[sign*.601,1.025,-.252],[sign*.616,1.305,-.248],[sign*.216,1.31,-.333]],thread(),.009);
        loft([[1.15,.41,.3,x],[.89,.44,.34,x],[.42,.419,.315,x*1.02],[-.28,.386,.29,x*1.06],[-.94,.39,.275,x*1.1],[-1.39,.394,.26,x*1.12],[-1.52,.38,.26,x*1.14],[-1.58,.39,.27,x*1.14]],sign===s.leg?printed:fabric(),.009);
        loft([[-1.54,.397,.278,x*1.14],[-1.61,.398,.28,x*1.14]],fabric(.84),.006);
      }
      return;
    }
    const hoodie=['hood','crop','ziphood'].includes(kind);
    const hem=kind==='crop'?-.83:-1.14;
    const fitted=kind==='highneck'||kind==='shirt';
    const width=fitted ? .816 : .95;
    const neck=kind==='crew' ? .175 : .089;
    loft([[1.23,.35,.23],[1.17,.61,.3],[1.06,.9,.345],[.93,1.01,.37],[.54,.965,.396],[.24,width,.385],[-.28,width*.985,.36],[hem+.18,width*1.02,.39],[hem+.04,width,.358],[hem,width*.96,.35]],printed,.01,false,neck);
    loft([[hem+.01,width*.965,.35],[hem-.02,width*.957,.351],[hem-.145,width*.946,.345],[hem-.16,width*.927,.33]],fabric(.86),.005);
    for(const sign of [-1,1]) {
      const layer=(a)=>a.map(([y,w,d,x,z])=>[y,w,d,x*sign,z]);
      const cuff=fitted ? .166 : .192;
      loft(layer([[1.082,.035,.08,.8],[1.02,.187,.243,.871],[.91,.261,.304,.933],[.64,.275,.314,1.003],[.23,.253,.291,1.129],[-.22,.235,.26,1.25],[-.64,.23,.251,1.335,.03],[-.98,.228,.232,1.396,.07],[-1.065,.22,.238,1.41,.09],[-1.135,cuff,.2,1.418,.105]]),fabric(),.004);
      loft(layer([[-1.12,cuff,.201,1.418,.105],[-1.28,cuff*.94,.19,1.44,.122],[-1.306,cuff*.9,.184,1.44,.122]]),fabric(.8),.003);
    }
    loft([[1.23,.36,.239],[1.108,.34,.21],[.97,.01,.01]],fabric(.13),.002,false,neck);
    if(hoodie) {
      loft([[.384,.344,.318,0,1.24],[.33,.43,.36,0,1.256],[.15,.544,.416,0,1.26],[-.12,.565,.426,0,1.264],[-.346,.55,.43,0,1.214],[-.486,.432,.323,0,1.148],[-.57,.28,.21,0,1.09],[-.6,.001,.001,0,1.07]],fabric(),.005,true);
      loft([[.384,.344,.318,0,1.24],[.285,.333,.326,0,1.25],[.07,.276,.194,0,1.32],[-.02,.001,.001,0,1.29]],fabric(.17),.003,true);
      for (const sign of [-1,1]) seam([[sign*.09,.944,.393],[sign*.29,1.06,.392],[sign*.35,1.29,.393],[sign*.255,1.46,.387],[0,1.557,.382]],fabric(.81),.019);
    } else {
      const h=kind==='highneck'?1.505:kind==='crew'?1.245:1.36;
      loft([[h,.331,.22],[1.22,.39,.271],[1.157,.456,.322]],fabric(.66),.003,false,neck*1.25);
      if (kind==='shirt'||kind==='block') {
        for (const side of [-1,1]) {
          const geom=new T.BufferGeometry();
          geom.setAttribute('position',new T.Float32BufferAttribute([side*.055,1.22,.274,side*.35,1.355,.13,side*.52,1.058,.316,side*.255,.84,.415],3));
          geom.setIndex([0,1,2,0,2,3]);geom.computeVertexNormals();
          model.add(new T.Mesh(geom,fabric(1.17)));
        }
      }
    }
  }

  function update(s,art) {
    const key=[s.kind,s.hex,s.leg].join();
    if(key!==last) { build(s); last=key; }
    ctx.fillStyle=s.hex;
    ctx.fillRect(0,0,2048,1024);
    if (s.kind==='block'||s.kind==='halfzip') {
      ctx.fillStyle=s.panel;
      ctx.fillRect(0,0,2048,335);
    }
    if (s.kind==='denim') {
      for (const x of [512,1536]) {
        const wash=ctx.createRadialGradient(x,430,0,x,430,315);
        wash.addColorStop(0,'#d9c9a555');wash.addColorStop(1,'#d9c9a500');
        ctx.fillStyle=wash;ctx.fillRect(x-330,30,660,810);
      }
    }
    if(art) {
      // The print stays within the usable front/back panel at every aspect ratio.
      const pants=bottom(s.kind), back=s.side==='back';
      const top=pants?145:back&&['hood','crop','ziphood'].includes(s.kind)?224:171;
      const area=pants?424:491, height=946-top;
      const ratio=art.naturalWidth/art.naturalHeight*(pants ? 2.05 : (s.kind==='crop' ? .70 : .815));
      const w=Math.min(area,height*ratio)*s.scale/100, h=w/ratio;
      const x=(back?1536:512)-w/2+s.x*(area-w)/200;
      const y=top+(height-h)*(s.y+100)/200;
      ctx.drawImage(art,x,y,w,h);
    }
    if(['ziphood','block','halfzip','hood'].includes(s.kind)) {
      const end=s.kind==='ziphood'?1024:285;
      ctx.fillStyle='#161616';ctx.fillRect(506,0,12,end);
      ctx.fillStyle='#aaa';ctx.fillRect(510,0,4,end);
      ctx.fillRect(504,9,16,45);
    }
    texture.needsUpdate=true;
    redraw();
  }
  return {
    update,face,
    zoom(value){zoom=value;redraw();},
    rotate(delta){yaw+=delta;redraw();},
    snapshot(side,size) {
      const w=canvas.width;
      face(side);zoom=1;
      renderer.setSize(size,size,false);
      draw();
      const data=canvas.toDataURL('image/jpeg',.93);
      renderer.setSize(w,w,false);redraw();
      return data;
    },
    dispose() {
      disposed=true;observer.disconnect();cancelAnimationFrame(frame);
      canvas.onpointerdown=canvas.onpointermove=canvas.onlostpointercapture=null;
      clear();texture.dispose();printed.dispose();renderer.dispose();
    }
  };
}
