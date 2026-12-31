// Observe the in-flow slot so docking the bar never moves the scroll threshold.
(() => {
  const slot = document.querySelector('.benefits-slot');
  if (!slot) return;
  const bar = slot.querySelector('.assurance');
  const dock = bar.cloneNode(true);
  dock.classList.add('benefits-dock');
  dock.setAttribute('aria-hidden', 'true');
  slot.append(dock);
  function syncDock() {
    const root = document.documentElement;
    const rect = slot.getBoundingClientRect();
    const gap = root.clientHeight - rect.bottom;
    const pinned = window.scrollY > 0 && gap >= 0;
    root.classList.toggle('benefits-pinned', pinned);
    slot.classList.toggle('overlapping', pinned && gap < rect.height);
    const chatGap = gap - (pinned ? rect.height : 0);
    root.classList.toggle('benefits-near-chat', chatGap < 90 && chatGap + rect.height > 8);
  }
  window.addEventListener('scroll', syncDock, {passive:true});
  window.addEventListener('resize', syncDock);
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(syncDock);
    observer.observe(bar);
    observer.observe(document.querySelector('.studio'));
  }
  syncDock();

})();

// Keep the rack local to this page. Product pages own sizing, cart and checkout.
window.LUNA.onReady(() => {
  const L = window.LUNA;
  const $ = id => document.getElementById(id);
  const available = L.products.filter(p => !p.soldOut && p.images.length);
  if (!available.length) return;

  const arrivals = L.homeSelection(available).featured;
  const filters = [
    ['all', 'All pieces', () => true],
    ['new', 'New in', p => arrivals.includes(p)],
    ['hoodies', 'Hoodies', p => /hoodie/i.test(p.name)],
    ['sweatshirts', 'Sweatshirts', p => p.category === 'sweatshirt' && !/hoodie/i.test(p.name)],
    ...L.categories.filter(c => !['all','sweatshirt'].includes(c.slug))
      .map(c => [c.slug,c.label,p => p.category === c.slug]),
  ].filter(([, , match]) => available.some(match));
  const params = new URLSearchParams(location.search);
  const grid = document.querySelector('[data-grid]');
  const gridLink = document.querySelector('[data-rack-grid]');
  const returning = performance.getEntriesByType('navigation')[0]?.type === 'back_forward';
  const state = grid ? params : new URLSearchParams(returning ? history.state?.rackSelection : '');
  const stage = $('stage');
  const pieces = new Map();
  let items, index, filter, color, hoverTimer;
  const mobile = matchMedia('(max-width:680px)');
  const reduceMotion = matchMedia('(prefers-reduced-motion:reduce)');
  const economy = navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 4 || navigator.connection?.saveData;
  stage.classList.toggle('economy', Boolean(economy));
  const offsets = new Map();
  const sample = document.createElement('canvas');
  sample.width = 22;
  sample.height = 26;
  const ctx = sample.getContext('2d', {willReadFrequently:true});
  const pad = n => String(n).padStart(2,'0');
  const wrap = n => (n % items.length + items.length) % items.length;
  const starting = filters.find(f => f[0] === state.get('rack')) || filters[0];
  const saved = state.get('piece');

  // Measure the hook inset on light catalogue backgrounds without changing
  // the source image. External photos can still render without canvas access.
  function measure(img) {
    if (!img.naturalWidth || new URL(img.src).origin !== location.origin) return;
    if (!ctx) return;
    ctx.clearRect(0,0,22,26);
    ctx.drawImage(img,-29,0,80,160);
    const pixels = ctx.getImageData(0,0,22,26).data;
    let offset = '0%';
    for (let i=0; i<pixels.length; i+=4) {
      if (pixels[i+3]>120 && pixels[i]+pixels[i+1]+pixels[i+2]<680) {
        offset = -Math.floor(i/88)/1.6+'%';
        break;
      }
    }
    offsets.set(img.src,offset);
    img.style.setProperty('--offset',offset);
  }

  function makePiece(p) {
    const button = document.createElement('button');
    button.className = 'piece';
    const image = new Image();
    image.alt = '';
    image.draggable = false;
    image.decoding = 'async';
    image.onload = () => { if (!offsets.has(image.src)) measure(image); };
    button.append(image);
    button.ontransitionend = e => {
      if (e.target === button && e.propertyName === 'opacity' && button.classList.contains('away')) button.hidden = true;
    };
    button.onclick = () => {
      if (dragged) return;
      if (p === items[index]) $('shop').click();
      else select(items.indexOf(p));
    };
    // A moving hanger passing beneath a stationary pointer must not advance again.
    button.onpointermove = e => {
      if (e.pointerType !== 'mouse' || e.buttons || p === items[index] || !(e.movementX || e.movementY)) return;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => {
        if (button.matches(':hover') && items.includes(p)) select(items.indexOf(p));
      }, 140);
    };
    button.onpointerleave = () => clearTimeout(hoverTimer);
    pieces.set(p, button);
    $('pieces').append(button);
    return button;
  }

  let width, stageHeight;
  function layout() {
    const height = stageHeight - (mobile.matches ? 40 : 58);
    // Give every hanger an equal, front-facing slot. Fit fewer on narrow rails.
    const limit = mobile.matches ? 1 : Math.min(economy ? 2 : 4, Math.max(1, Math.floor((width/(height*.73)-1)/2)));
    const side = Math.min(limit, Math.ceil((items.length-1)/2));
    // Let the outer garments peek in at the edges on phones.
    const gap = mobile.matches ? Math.min(height*.95,width*.42)
      : Math.min(height*.95,width*.94/(2*side+1));
    stage.style.setProperty('--width',Math.min(height*.82,gap*.94)+'px');
    const visible = new Set();
    for (let d = -Math.min(side, Math.floor((items.length-1)/2)); d <= side; d++) {
      const p = items[wrap(index+d)];
      visible.add(p);
      const button = pieces.get(p) || makePiece(p);
      const img = button.firstChild;
      const main = !d;
      const source = main && color && p.mainGroups.find(g => g.byColor[color.id]);
      const src = (!main && img.getAttribute('src')) || L.thumb(source ? source.byColor[color.id] : p.images[0]);
      if (img.getAttribute('src') !== src) {
        img.fetchPriority = main ? 'high' : 'auto';
        img.src = src;
        img.style.setProperty('--offset', offsets.get(img.src) || '0%');
      }
      const x = d * gap;
      // Re-enter at the rail end instead of flying across the selected garment.
      const previous = Number(button.dataset.slot);
      const wraps = previous * d < 0 && Math.abs(previous-d) > side;
      const entering = button.hidden || wraps || !button.hasAttribute('data-slot');
      if (previous !== d) button.entry?.cancel();
      button.dataset.slot = d;
      button.hidden = false;
      button.classList.remove('away');
      button.classList.toggle('active',main);
      button.style.setProperty('--x',x+'px');
      // The flat-lay trouser cover needs a clip hanger. Replacement photos
      // with their own hanger automatically use the regular treatment.
      button.classList.toggle('clipped',p.category === 'trousers' && p.images[0].includes('/d0e6dc76-'));
      button.style.zIndex = 10 - Math.abs(d);
      if (entering && d && !economy && !reduceMotion.matches && button.animate) {
        const offset = Math.sign(d)*gap*.68;
        button.entry = button.animate([
          {transform:'translateX(calc(-50% + '+(x+offset)+'px))',opacity:0},
          {transform:'translateX(calc(-50% + '+x+'px))',opacity:1}
        ],{duration:640,easing:'cubic-bezier(.22,.72,.2,1)'});
      }
      button.tabIndex = -1;
      button.setAttribute('aria-label',(main ? 'Shop ' : 'Show ')+p.name);
    }
    pieces.forEach((button,p) => {
      if (visible.has(p) || button.classList.contains('away')) return;
      button.entry?.cancel();
      button.classList.add('away');
      if (reduceMotion.matches) button.hidden = true;
      button.style.setProperty('--x',Math.sign(parseFloat(button.style.getPropertyValue('--x')))*(width/2+gap)+'px');
    });
  }

  function choose(c, remember = true) {
    const p = items[index];
    color = c;
    $('colors').dataset.label = c?.name || '';
    for (const b of $('colors').children) b.setAttribute('aria-pressed',b.dataset.id === c?.id);
    state.set('rack',filter[0]);
    state.set('piece',p.id);
    if (c) state.set('color',c.id);
    else state.delete('color');
    if (remember) {
      if (grid) history.replaceState(history.state,'','?'+state+location.hash);
      else history.replaceState({...history.state, rackSelection: state.toString()},'');
    }
    $('shop').href = L.productPath(p) + (c ? '?color='+encodeURIComponent(c.id) : '');
    layout();
  }

  function select(i, preferred, remember = true) {
    clearTimeout(hoverTimer);
    index = wrap(i);
    const p = items[index];
    $('count').textContent = pad(index+1)+' / '+pad(items.length);
    $('prev').hidden = $('next').hidden = items.length < 2;
    $('name').textContent = p.name;
    const price = $('price');
    price.innerHTML = L.formatPrice(p.price)+(p.compareAt ? '<del>'+L.formatPrice(p.compareAt)+'</del>' : '') + L.offerTag(p);
    const colors = p.hasColors ? p.colors : [];
    $('colors').replaceChildren(...colors.map(c => {
      const b = document.createElement('button');
      b.title = c.name;
      b.setAttribute('aria-label',c.name);
      b.dataset.id = c.id;
      b.style.setProperty('--swatch', /^#[a-f0-9]{3,8}$/i.test(c.hex) ? c.hex : '#aaa');
      b.onclick = () => choose(c);
      return b;
    }));
    choose(colors.find(c => c.id === preferred) || colors.find(c => c.id === p.mainGroups[0]?.mainColorId) || colors[0], remember);
  }

  function browse(f, initial=false) {
    filter = f;
    items = available.filter(f[2]);
    for (const b of $('filters').children) b.setAttribute('aria-pressed',b.dataset.slug === f[0]);
    const current = $('filters').querySelector('[aria-pressed=true]');
    if ($('filters').scrollWidth > $('filters').clientWidth) {
      $('filters').scrollLeft += current.getBoundingClientRect().left - (window.innerWidth-current.offsetWidth)/2;
    }
    if (grid) grid.innerHTML = items.map(L.productCardHTML).join('');
    if (gridLink) {
      const slug = f[0];
      gridLink.href = ['all','new'].includes(slug) ? 'collection.html'
        : ['hoodies','sweatshirts'].includes(slug) ? 'collection.html?q='+slug
        : L.collectionPath(slug);
    }
    const found = initial ? items.findIndex(p => p.id === saved) : -1;
    select(found >= 0 ? found : 0, initial && state.get('color'), !initial);
  }
  for (const f of filters) {
    const b = document.createElement('button');
    b.textContent = f[1];
    b.dataset.slug = f[0];
    b.onclick = () => browse(f);
    $('filters').append(b);
  }
  $('prev').onclick = () => select(index-1);
  $('next').onclick = () => select(index+1);
  $('shop').addEventListener('click', e => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || reduceMotion.matches) return;
    clearTimeout(hoverTimer);
    $('rack').classList.add('leaving');
  });
  window.addEventListener('pageshow', () => $('rack').classList.remove('leaving'));
  stage.onkeydown = e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      select(index + (e.key === 'ArrowRight' ? 1 : -1));
    } else if (e.key === 'Enter') $('shop').click();
  };
  let start, dragFrame, dragX, dragged = false;
  stage.onpointerdown = e => {
    if (!e.isPrimary) return;
    clearTimeout(hoverTimer);
    dragged = false;
    start = e.clientX;
  };
  stage.onpointermove = e => {
    if (start === undefined || !e.isPrimary || Math.abs(e.clientX-start)<10) return;
    if (!dragged) {
      dragged = true;
      stage.setPointerCapture(e.pointerId);
      stage.classList.add('dragging');
    }
    dragX = e.clientX-start;
    if (!dragFrame) dragFrame = requestAnimationFrame(() => {
      dragFrame = 0;
      $('pieces').style.transform = 'translateX('+Math.tanh(dragX/130)*48+'px)';
    });
  };
  function release() {
    stage.classList.remove('dragging');
    cancelAnimationFrame(dragFrame);
    dragFrame = 0;
    $('pieces').style.removeProperty('transform');
    start = undefined;
  }
  stage.onpointercancel = release;
  stage.onpointerup = e => {
    if (start === undefined) return;
    const dx = e.clientX-start;
    release();
    if (Math.abs(dx)>32) select(index-Math.sign(dx));
  };
  $('rack').hidden = false;
  $('fallback').hidden = true;
  width = stage.clientWidth;
  stageHeight = stage.clientHeight;
  browse(starting,true);
  function resize() {
    if (width === stage.clientWidth && stageHeight === stage.clientHeight) return;
    width = stage.clientWidth;
    stageHeight = stage.clientHeight;
    layout();
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(stage);
  else window.addEventListener('resize',resize);
});
