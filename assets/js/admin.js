/* ============================================================
   Velanzo Admin - products, categories & orders management.
   Auth + writes go through Supabase; Row Level Security on the
   server decides what an account may do (see supabase/schema.sql).
   ============================================================ */
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => 'PKR ' + Number(n || 0).toLocaleString('en-PK');
  const previewPhoto = (source) => window.LUNA?.previewPhoto?.(source) || source;
  const uid = () => 'c-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 8));

  let toastTimer;
  function toast(msg) {
    const el = $('[data-toast]');
    el.textContent = msg;
    el.classList.add('is-open');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-open'), 2600);
  }

  /* ---------- image compression (runs in the browser before upload) ----------
     Phone photos are often 2-5 MB. Shoppers get a resized WebP (JPEG where the
     browser can't make WebP) plus a small copy for product cards.
     Names end ".o.webp" / ".o.sm.webp" so the store knows a small copy exists. */
  const IMG_FULL = 1800, IMG_SMALL = 900;
  async function decodeImage(blob) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) {}
    }
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(blob);
      const im = new Image();
      im.onload = () => { URL.revokeObjectURL(url); res(im); };
      im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read this image')); };
      im.src = url;
    });
  }
  function encodeImage(img, maxSide, quality) {
    const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
    const k = Math.min(1, maxSide / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // PNG transparency -> white, not black JPEG
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const toBlob = (type, q) => new Promise((r) => c.toBlob(r, type, q));
    return toBlob('image/webp', quality).then((b) => (b && b.type === 'image/webp' ? b : toBlob('image/jpeg', quality)));
  }
  async function compressImage(file) {
    const img = await decodeImage(file);
    const full = await encodeImage(img, IMG_FULL, 0.82);
    const small = await encodeImage(img, IMG_SMALL, 0.78);
    if (img.close) img.close();
    if (!full || !small) throw new Error('Could not compress this image');
    return { full, small, ext: full.type === 'image/webp' ? 'webp' : 'jpg' };
  }
  // Uploads a compressed pair and returns the public URL of the full image.
  async function uploadCompressed(file) {
    const { full, small, ext } = await compressImage(file);
    const base = `products/${crypto.randomUUID()}.o`;
    const opts = { cacheControl: '31536000', contentType: full.type };
    const a = await sb.storage.from('product-images').upload(`${base}.sm.${ext}`, small, opts);
    if (a.error) throw a.error;
    const b = await sb.storage.from('product-images').upload(`${base}.${ext}`, full, opts);
    if (b.error) throw b.error;
    return sb.storage.from('product-images').getPublicUrl(`${base}.${ext}`).data.publicUrl;
  }

  /* ---------- config gate ---------- */
  const cfg = window.LUNA_SUPABASE || {};
  const configured = !!(cfg.url && cfg.anonKey && !String(cfg.url).includes('YOUR-') && !String(cfg.anonKey).includes('YOUR-'));
  $('[data-view="login"]').hidden = false;
  if (!configured) {
    $('[data-setup-note]').innerHTML = `<div class="adm-setup">
      <b>Not connected yet.</b> Follow <code>SETUP.md</code>: create a free Supabase project,
      run <code>supabase/schema.sql</code>, then paste your project URL and anon key into
      <code>assets/js/supabase-config.js</code>.</div>`;
    $('[data-login-form]').style.display = 'none';
    return;
  }
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey);

  const state = {
    tab: 'dashboard',
    inquiries: [],
    inqError: '',
    inqFilter: '',
    inqKind: '',
    products: [],
    categories: [],
    orders: [],
    prodQuery: '',
    orderFilter: '',
    editing: null,     // product being edited (null = new)
    // mains: [{url, colorId}] (gallery slots); variants: [{url, colorId, main}]
    // (a "color image" belonging to main #main). Every image has one colorId;
    // a color is used by at most one image across the whole product.
    gallery: { mains: [], variants: [] },
    uploadTarget: null, // {type:'main'} | {type:'variant', main:i} - where next upload lands
    dragFrom: null,    // index of the main row currently being dragged
  };

  function show(view) {
    $$('[data-view]').forEach((v) => { v.hidden = v.dataset.view !== view; });
  }

  /* ================= AUTH ================= */

  async function boot() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return show('login');
    const { data: ok, error } = await sb.rpc('is_admin');
    if (error || !ok) {
      await sb.auth.signOut();
      loginError('This account does not have admin access.');
      return show('login');
    }
    $('[data-admin-email]').textContent = session.user.email;
    try { localStorage.setItem('vz:notrack', '1'); } catch (e) {} // don't count staff in Analytics
    show('app');
    await loadAll();
    renderTab();
  }

  function loginError(msg) {
    const el = $('[data-login-error]');
    el.textContent = msg;
    el.hidden = !msg;
  }

  $('[data-login-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError('');
    const btn = $('[data-login-btn]');
    btn.disabled = true; btn.textContent = 'Signing in…';
    const fd = new FormData(e.target);
    const { error } = await sb.auth.signInWithPassword({
      email: String(fd.get('email')).trim(),
      password: String(fd.get('password')),
    });
    btn.disabled = false; btn.textContent = 'Sign In';
    if (error) return loginError(error.message);
    boot();
  });

  $('[data-logout]').addEventListener('click', async () => {
    const { error } = await sb.auth.signOut();
    if (!error) {
      try { localStorage.removeItem('vz:notrack'); } catch {}
    }
    show('login');
  });

  /* ================= DATA ================= */

  async function fetchOrders() {
    const rows = [];
    for (;;) {
      const {data,error} = await sb.from('orders')
        .select('*, order_items(name, size, color, qty, price, image), order_designs(thumb)')
        .order('created_at',{ascending:false}).order('id').range(rows.length,rows.length+199);
      if (error) return { error };
      if (!data.length) break;
      const ctx = await sb.rpc('order_context',{p_ids:data.map(o=>o.id)});
      if (ctx.error) return {error:ctx.error};
      rows.push(...data.map(o=>({...o,...ctx.data?.[o.id]})));
      if (data.length<200) break;
    }
    return {data:rows};
  }

  async function loadAll() {
    state.ana = null;
    const [p, c, o] = await Promise.all([
      sb.from('products').select('*').order('created_at', { ascending: false }).order('position').order('id'),
      sb.from('categories').select('*').order('position'),
      fetchOrders(),
    ]);
    if (p.error || c.error || o.error) {
      toast('Failed to load data: ' + (p.error || c.error || o.error).message);
      return;
    }
    state.products = p.data;
    state.categories = c.data;
    state.orders = o.data;
    const q = await sb.from('inquiries').select('*').order('created_at', { ascending: false }).limit(1000);
    state.inquiries = q.error ? [] : q.data;
    state.inqError = q.error ? 'Inquiries table not found - run supabase/schema5-inquiries-ratelimit.sql.' : '';
    updateInqBadge();
    const r = await sb.from('reviews').select('*, products(name), orders(order_number), review_photos(id,status,position)').order('created_at', { ascending: false }).limit(1000);
    state.reviews = r.error ? [] : r.data;
    state.revError = r.error ? 'Could not load reviews. ' + r.error.message : '';
    updateRevBadge();
  }

  const pendingPhotos = x => x.review_photos?.some(photo => photo.status === 'pending');
  const needsReview = x => x.status === 'pending' || pendingPhotos(x);
  function updateRevBadge() {
    const n = (state.reviews || []).filter(needsReview).length;
    const b = $('[data-rev-badge]');
    b.textContent = n; b.hidden = !n;
  }

  function renderReviews() {
    const filter = $('[data-rev-filter]').value;
    const list = (state.reviews || []).filter((x) => filter === 'pending' ? needsReview(x)
      : filter === 'photos' ? pendingPhotos(x) : !filter || x.status === filter);
    $('[data-rev-count]').textContent = `(${list.length})`;
    if (!list.length) {
      $('[data-rev-table]').innerHTML = `<tr><td class="adm-hint" style="padding:1.4rem">${esc(state.revError || 'No reviews here.')}</td></tr>`;
      return;
    }
    const label = { pending: 'Waiting', published: 'Published', hidden: 'Hidden' };
    $('[data-rev-table]').innerHTML = `<tr><th>Date</th><th>Product</th><th>Rating</th><th>Review</th><th>Status</th><th></th></tr>` +
      list.map((x) => `<tr${x.status === 'pending' ? ' class="adm-unread"' : ''}>
        <td>${new Date(x.created_at).toLocaleDateString()}</td>
        <td>${esc(x.products ? x.products.name : 'Deleted product')}${x.orders ? `<br><span class="adm-hint">${esc(x.orders.order_number)}</span>` : ''}</td>
        <td style="white-space:nowrap;color:#e0a100">${'★'.repeat(x.rating)}<span style="color:#ccc">${'★'.repeat(5 - x.rating)}</span></td>
        <td style="max-width:420px"><b>${esc(x.author)}</b><p class="adm-msg" style="margin:.3rem 0 0">${esc(x.body)}</p>
          ${(x.review_photos || []).sort((a,b) => a.position-b.position).map(photo => `
            <div data-photo-row="${photo.id}" style="margin:12px 0;min-width:190px">
              <button type="button" class="adm-btn adm-btn--ghost" data-preview-review>View photo ${photo.position}</button>
              <span class="adm-tag">${esc(photo.status)}</span>
              <div class="adm-actions" style="margin-top:6px">
                ${photo.status !== 'approved' ? '<button class="adm-btn" data-photo-set="approved" disabled>Approve</button>' : ''}
                ${photo.status !== 'rejected' ? '<button class="adm-btn adm-btn--ghost" data-photo-set="rejected">Reject</button>' : ''}
              </div>
            </div>`).join('')}
        </td>
        <td><span class="adm-tag ${x.status === 'pending' ? 'adm-tag--new' : ''}">${label[x.status]}</span></td>
        <td><div class="adm-actions">
          ${x.status !== 'published' ? `<button class="adm-btn" data-rev-set="published" data-id="${x.id}">Publish</button>` : ''}
          ${x.status !== 'hidden' ? `<button class="adm-btn adm-btn--ghost" data-rev-set="hidden" data-id="${x.id}">Hide</button>` : ''}
          <button class="adm-btn adm-btn--danger" data-rev-del="${x.id}">Delete</button>
        </div></td></tr>`).join('');
    $$('[data-photo-row]').forEach(row => {
      const id = row.dataset.photoRow;
      const preview = $('[data-preview-review]', row);
      preview.onclick = async () => {
        preview.disabled = true;
        try {
          const { data, error } = await sb.from('review_photos').select('jpeg').eq('id', id).single();
          if (error) throw error;
          const bytes = Uint8Array.from(data.jpeg.slice(2).match(/../g), pair => parseInt(pair,16));
          const src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
          try {
            const dlg = document.createElement('dialog');
            dlg.style.cssText = 'margin:auto;border:0;padding:10px;max-width:95vw';
            dlg.innerHTML = '<button class="adm-btn" autofocus>Close photo</button><img alt="Review photo" style="display:block;max-width:88vw;max-height:78vh;margin-top:8px">';
            const img = $('img', dlg);
            img.src = src;
            await img.decode();
            dlg.onclick = () => dlg.close();
            dlg.onclose = () => dlg.remove();
            document.body.append(dlg);
            dlg.showModal();
            const approve = $('[data-photo-set="approved"]', row);
            if (approve) approve.disabled = false;
          } finally { URL.revokeObjectURL(src); }
        } catch { toast('Could not open this photo. Please retry.'); }
        finally { preview.disabled = false; }
      };
      $$('[data-photo-set]', row).forEach(btn => btn.onclick = async () => {
        const status = btn.dataset.photoSet;
        btn.disabled = true;
        const { error } = await sb.from('review_photos').update({ status }).eq('id',id).select('id').single();
        if (error) { btn.disabled = false; return toast('Could not update this photo.'); }
        const review = list.find(x => x.review_photos.some(photo => photo.id === id));
        review.review_photos.find(photo => photo.id === id).status = status;
        updateRevBadge(); renderReviews();
        toast('Photo ' + status + '.');
      });
    });
    $$('[data-rev-set]').forEach((b) => b.addEventListener('click', async () => {
      const { data, error } = await sb.from('reviews').update({ status: b.dataset.revSet }).eq('id', b.dataset.id).select('id');
      if (error || !data.length) return toast('Update failed: ' + (error ? error.message : 'no permission'));
      state.reviews.find((x) => x.id === b.dataset.id).status = b.dataset.revSet;
      updateRevBadge(); renderReviews();
      toast(b.dataset.revSet === 'published' ? 'Published - live on the product page now.' : 'Hidden from the store.');
    }));
    $$('[data-rev-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this review permanently? The customer could then submit it again.')) return;
      const { error } = await sb.from('reviews').delete().eq('id', b.dataset.revDel);
      if (error) return toast('Delete failed: ' + error.message);
      state.reviews = state.reviews.filter((x) => x.id !== b.dataset.revDel);
      updateRevBadge(); renderReviews();
    }));
  }
  $('[data-rev-filter]').addEventListener('change', () => renderReviews());

  function updateInqBadge() {
    const n = state.inquiries.filter((i) => i.status === 'new').length;
    const b = $('[data-inq-badge]');
    b.textContent = n; b.hidden = !n;
  }

  /* ================= TABS ================= */

  $$('.adm-nav button').forEach((b) => b.addEventListener('click', () => {
    state.tab = b.dataset.tab;
    $$('.adm-nav button').forEach((x) => x.classList.toggle('is-active', x === b));
    renderTab();
  }));

  function renderTab() {
    $$('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== state.tab; });
    if (state.tab === 'dashboard') renderDashboard();
    if (state.tab === 'analytics') renderAnalytics();
    if (state.tab === 'inquiries') renderInquiries();
    if (state.tab === 'reviews') renderReviews();
    if (state.tab === 'products') renderProducts();
    if (state.tab === 'stocks') renderStocks();
    if (state.tab === 'categories') renderCategories();
    if (state.tab === 'orders') renderOrders();
  }

  /* ================= PRODUCTS ================= */

  const catName = (slug) => (state.categories.find((c) => c.slug === slug) || {}).name || slug;

  function renderProducts() {
    const q = state.prodQuery.toLowerCase();
    const list = state.products.filter((p) =>
      !q || (p.name + ' ' + p.category_slug).toLowerCase().includes(q));
    $('[data-prod-count]').textContent = `(${list.length})`;
    $('[data-prod-table]').innerHTML = `
      <tr><th></th><th>Name</th><th>Category</th><th>Price</th><th>Badge</th><th>Status</th><th></th></tr>` +
      list.map((p) => `<tr>
        <td><img class="adm-thumb" src="${esc(previewPhoto(p.images?.[0]))}" alt="" loading="lazy"/></td>
        <td><b>${esc(p.name)}</b><br><span class="adm-hint">${esc(p.fit || '')}</span></td>
        <td>${esc(catName(p.category_slug))}</td>
        <td>${money(p.price)}${p.compare_at ? `<br><span class="adm-hint"><s>${money(p.compare_at)}</s></span>` : ''}</td>
        <td>${(p.compare_at && p.compare_at > p.price)
          ? `<span class="adm-tag adm-tag--sale">Sale</span>`
          : (p.badge === 'new' ? `<span class="adm-tag adm-tag--new">New</span>` : '')}</td>
        <td>${p.active ? '' : '<span class="adm-tag adm-tag--off">Hidden</span> '}${p.sold_out || p.stock === 0 ? '<span class="adm-tag">Sold out</span>' : ''}${p.stock != null && p.stock > 0 ? ` <span class="adm-hint">${p.stock} in stock</span>` : ''}</td>
        <td><div class="adm-actions">
          <button class="adm-btn adm-btn--ghost" data-edit="${p.id}">Edit</button>
          ${p.active && !p.sold_out && p.stock !== 0 ? `<button class="adm-btn adm-btn--ghost" data-ad="${p.id}">Ad link</button>` : ''}
          <button class="adm-btn adm-btn--danger" data-del="${p.id}">Delete</button>
        </div></td>
      </tr>`).join('');

    $$('[data-edit]').forEach((b) => b.addEventListener('click', () =>
      openEditor(state.products.find((p) => p.id === b.dataset.edit))));
    $$('[data-del]').forEach((b) => b.addEventListener('click', () => deleteProduct(b.dataset.del)));
    $$('[data-ad]').forEach((b) => b.addEventListener('click', () =>
      openAdLink(state.products.find((p) => p.id === b.dataset.ad))));
  }

  function openAdLink(row) {
    const dialog = $('[data-ad-links]');
    const form = $('form', dialog);
    const fields = form.elements;
    const p = window.LUNA.fromRow(row);
    fields.color.innerHTML = '<option value="">Cover photo</option>' + (p.hasColors ? p.colors.map((c) =>
      `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('') : '');
    function updateLink() {
      const url = new URL(window.LUNA.productPath(p), 'https://velanzoclothing.com/');
      if (fields.color.value) url.searchParams.set('color', fields.color.value);
      url.searchParams.set('utm_source', fields.source.value);
      url.searchParams.set('utm_medium', 'paid_social');
      url.searchParams.set('utm_campaign', fields.campaign.value.trim() || window.LUNA.productSlug(p));
      const ad = fields.creative.value.trim() || fields.color.selectedOptions[0].textContent;
      url.searchParams.set('utm_content', ad);
      fields.destination.value = url.href;
      $('[data-ad-preview]', dialog).href = url.href;
    }
    form.oninput = updateLink;
    $('[data-copy-ad]', dialog).onclick = async () => {
      try {
        await navigator.clipboard.writeText(fields.destination.value);
        dialog.close();
        toast('Ad link copied');
      } catch { fields.destination.select(); }
    };
    updateLink();
    dialog.showModal();
  }

  $('[data-prod-search]').addEventListener('input', (e) => {
    state.prodQuery = e.target.value;
    renderProducts();
  });

  async function deleteProduct(id) {
    const p = state.products.find((x) => x.id === id);
    if (!confirm(`Delete "${p.name}" permanently?\nTip: untick "Visible in store" instead to just hide it.`)) return;
    const { error } = await sb.from('products').delete().eq('id', id);
    if (error) return toast('Delete failed: ' + error.message);
    state.products = state.products.filter((x) => x.id !== id);
    renderProducts();
    toast('Product deleted');
  }

  /* ================= STOCKS ================= */

  state.stkQuery = '';
  const stockTag = (p) => p.sold_out || p.stock === 0 ? '<span class="adm-tag adm-tag--off">Out</span>'
    : p.stock == null ? '<span class="adm-hint">Not tracked</span>'
    : p.stock < 6 ? '<span class="adm-tag adm-tag--sale">Low</span>' : '<span class="adm-tag adm-tag--new">OK</span>';

  function renderStocks() {
    const q = state.stkQuery.toLowerCase();
    const all = state.products;
    const units = all.reduce((n, p) => n + (p.stock || 0), 0);
    const low = all.filter((p) => p.stock != null && p.stock > 0 && p.stock < 6).length;
    const out = all.filter((p) => p.sold_out || p.stock === 0).length;
    const untracked = all.filter((p) => p.stock == null).length;
    const tile = (l, v) => `<div class="adm-tile"><span class="adm-tile__label">${l}</span><b class="adm-tile__value">${v}</b></div>`;
    $('[data-stk-tiles]').innerHTML = `<div class="adm-tiles adm-stk-tiles">${tile('Units in stock', units)}${tile('Low stock (under 6)', low)}${tile('Out of stock', out)}${tile('Not tracked', untracked)}</div>`;

    const cats = [...state.categories.map((c) => c.slug), ...new Set(all.map((p) => p.category_slug))]
      .filter((v, i, a) => a.indexOf(v) === i);
    $('[data-stk-list]').innerHTML = cats.map((slug) => {
      const list = all.filter((p) => p.category_slug === slug && (!q || p.name.toLowerCase().includes(q)));
      if (!list.length) return '';
      const catUnits = list.reduce((n, p) => n + (p.stock || 0), 0);
      return `<h3 class="adm-stk-cat">${esc(catName(slug))} <span class="adm-hint">${list.length} products · ${catUnits} units</span></h3>
      <div class="adm-table-wrap"><table class="adm-table adm-stk">
        <tr><th></th><th>Product</th><th>Stock</th><th>Price</th><th>Compare-at</th><th>Visible</th><th>Sold out</th><th></th><th></th></tr>
        ${list.map((p) => `<tr data-stk="${p.id}">
          <td><img class="adm-thumb" src="${esc(previewPhoto(p.images?.[0]))}" alt="" loading="lazy"/></td>
          <td><b>${esc(p.name)}</b></td>
          <td><div class="adm-stepper"><button type="button" data-step="-1">−</button><input name="stock" type="number" min="0" value="${p.stock ?? ''}" placeholder="—" /><button type="button" data-step="1">+</button></div></td>
          <td><input name="price" type="number" min="0" value="${p.price}" /></td>
          <td><input name="compare_at" type="number" min="0" value="${p.compare_at ?? ''}" placeholder="—" /></td>
          <td><input name="active" type="checkbox" ${p.active ? 'checked' : ''} /></td>
          <td><input name="sold_out" type="checkbox" ${p.sold_out ? 'checked' : ''} /></td>
          <td>${stockTag(p)}</td>
          <td><button class="adm-btn" data-stk-save disabled>Save</button></td>
        </tr>`).join('')}
      </table></div>`;
    }).join('') || '<p class="adm-hint">No products found.</p>';

    $$('[data-stk]').forEach((tr) => {
      const save = tr.querySelector('[data-stk-save]');
      const dirty = () => { save.disabled = false; tr.classList.add('is-dirty'); };
      tr.querySelectorAll('input').forEach((i) => i.addEventListener('input', dirty));
      tr.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => {
        const inp = tr.querySelector('[name=stock]');
        inp.value = Math.max(0, (parseInt(inp.value, 10) || 0) + Number(b.dataset.step));
        dirty();
      }));
      save.addEventListener('click', () => saveStockRow(tr, save));
    });
  }

  async function saveStockRow(tr, btn) {
    const p = state.products.find((x) => x.id === tr.dataset.stk);
    const val = (n) => tr.querySelector(`[name=${n}]`);
    const price = parseInt(val('price').value, 10);
    const compareAt = val('compare_at').value === '' ? null : parseInt(val('compare_at').value, 10);
    if (!(price >= 0)) return toast('Enter a valid price');
    if (compareAt !== null && compareAt <= price) return toast('Compare-at must be higher than the price');
    const row = { price, compare_at: compareAt, active: val('active').checked, sold_out: val('sold_out').checked };
    const want = val('stock').value === '' ? null : Math.max(0, parseInt(val('stock').value, 10) || 0);
    btn.disabled = true; btn.textContent = 'Saving…';
    if (want === null || p.stock == null) row.stock = want;
    else {
      // Apply the change on top of the latest stock, so orders placed meanwhile aren't overwritten.
      const { data: cur } = await sb.from('products').select('stock').eq('id', p.id).single();
      row.stock = Math.max(0, (cur && cur.stock != null ? cur.stock : p.stock) + (want - p.stock));
    }
    const { data, error } = await sb.from('products').update(row).eq('id', p.id).select().single();
    btn.textContent = 'Save';
    if (error) { btn.disabled = false; return toast('Save failed: ' + error.message); }
    Object.assign(p, data);
    toast(`Saved "${p.name}"`);
    renderStocks();
  }

  $('[data-stk-search]').addEventListener('input', (e) => { state.stkQuery = e.target.value; renderStocks(); });

  /* ---------- editor ---------- */

  const dlg = $('[data-editor]');
  const form = $('[data-editor-form]');

  function editorError(msg) {
    const el = $('[data-editor-error]');
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function openEditor(p) {
    state.editing = p || null;
    // Colors carry a stable id so two colors may share a display name.
    const rawColors = p ? (p.colors || []) : [{ name: 'Black', hex: '#1a1a1a' }];
    const colors = rawColors.map((c) => ({ id: c.id || uid(), name: c.name || '', hex: c.hex || '#1a1a1a' }));
    // image_colors[i] "color" is a color id (new) or a color name (legacy) - resolve to an id.
    const toColorId = (v) => {
      if (!v) return '';
      const byId = colors.find((c) => c.id === v);
      if (byId) return byId.id;
      const byName = colors.find((c) => c.name === v);
      return byName ? byName.id : '';
    };
    // Split stored flat arrays into gallery slots (mains) + color images (variants).
    //  {color, main:<int>} = color image of main #main;  {color} = a main photo;
    //  "Name" (string) = legacy color image, paired by order;  null = legacy colorless main.
    const imgs = p ? (p.images || []) : [];
    const ic = p && Array.isArray(p.image_colors) ? p.image_colors : [];
    const mains = [], variants = [], legacySeq = {};
    imgs.forEach((url, i) => {
      const t = ic[i];
      if (typeof t === 'string' && t.trim()) {
        const cid = toColorId(t.trim());
        variants.push({ url, colorId: cid, main: (legacySeq[cid] = (legacySeq[cid] || 0) + 1) - 1 });
      } else if (t && typeof t === 'object' && Number.isInteger(t.main)) {
        variants.push({ url, colorId: toColorId(t.color), main: t.main, back: t.back });
      } else if (t && typeof t === 'object' && t.color) {
        mains.push({ url, colorId: toColorId(t.color), back: t.back });
      } else {
        mains.push({ url, colorId: '' }); // legacy colorless main
      }
    });
    variants.forEach((v) => { v.main = Math.max(0, Math.min(mains.length - 1, v.main)); });
    state.gallery = { mains, variants, realLife: [...(p?.real_life_images || [])] };
    state.uploadTarget = null;
    state.dragFrom = null;
    editorError('');
    $('[data-editor-title]').textContent = p ? 'Edit Product' : 'New Product';
    $('[data-cat-select]').innerHTML = state.categories.map((c) =>
      `<option value="${esc(c.slug)}">${esc(c.name)}</option>`).join('');
    form.name.value = p ? p.name : '';
    form.category_slug.value = p ? p.category_slug : (state.categories[0] || {}).slug || '';
    form.fit.value = p ? (p.fit || '') : '';
    form.dept.value = p ? (p.dept || 'MEN') : 'MEN';
    form.badge.value = p ? (p.badge || '') : '';
    form.price.value = p ? p.price : '';
    form.compare_at.value = p && p.compare_at ? p.compare_at : '';
    form.description.value = p ? (p.description || '') : '';
    const fabric = window.LUNA.fabricFields(p || {});
    form.fabric_type.value = fabric.fabricType;
    form.gsm.value = fabric.gsm;
    form.sizes.value = p ? (p.sizes || []).join(', ') : 'S, M, L, XL, XXL';
    state.sc = scFromSaved(p && p.size_chart);
    renderSizeChart();
    form.active.checked = p ? !!p.active : true;
    form.sold_out.checked = p ? !!p.sold_out : false;
    form.stock.value = p && p.stock != null ? p.stock : '';
    form.position.value = p ? p.position : state.products.length;
    renderColorRows(colors);
    renderImages();
    renderRealLife();
    dlg.showModal();
  }

  $('[data-add-product]').addEventListener('click', () => {
    if (!state.categories.length) return toast('Add a category first');
    openEditor(null);
  });
  $$('[data-editor-close]').forEach((b) => b.addEventListener('click', () => dlg.close()));

  /* size chart: rows of [label, ...values], columns follow the sizes field */
  const scSizes = () => form.sizes.value.split(',').map((s) => s.trim()).filter(Boolean);
  function scFromSaved(sc) {
    if (!sc || !Array.isArray(sc.rows)) return [];
    const heads = (sc.headers || []).slice(1);
    return sc.rows.map((r) => ({ label: r[0] || '', vals: Object.fromEntries(heads.map((h, i) => [h, r[i + 1] || ''])) }));
  }
  function readSizeChart() {
    $$('[data-sc] tr[data-sc-row]').forEach((tr, i) => {
      const row = state.sc[i];
      const ins = tr.querySelectorAll('input');
      row.label = ins[0].value;
      ins.forEach((inp, j) => { if (j) row.vals[inp.dataset.size] = inp.value; });
    });
  }
  function renderSizeChart() {
    const sizes = scSizes();
    $('[data-sc]').innerHTML = !state.sc.length ? '' :
      `<tr><th>Description</th>${sizes.map((s) => `<th>${esc(s)}</th>`).join('')}<td class="adm-sc__del"></td></tr>` +
      state.sc.map((r) => `<tr data-sc-row><td><input value="${esc(r.label)}" maxlength="40" placeholder="e.g. Chest" /></td>${
        sizes.map((s) => `<td><input data-size="${esc(s)}" value="${esc(r.vals[s] || '')}" maxlength="12" /></td>`).join('')
      }<td class="adm-sc__del"><button type="button" data-sc-del title="Remove row">✕</button></td></tr>`).join('');
    $$('[data-sc-del]').forEach((b, i) => b.addEventListener('click', () => {
      readSizeChart(); state.sc.splice(i, 1); renderSizeChart();
    }));
  }
  function sizeChartValue() {
    readSizeChart();
    const sizes = scSizes();
    const rows = state.sc.filter((r) => r.label.trim() || sizes.some((s) => (r.vals[s] || '').trim()))
      .map((r) => [r.label.trim(), ...sizes.map((s) => (r.vals[s] || '').trim())]);
    return rows.length ? { headers: ['Description', ...sizes], rows } : null;
  }
  $('[data-sc-add]').addEventListener('click', () => {
    readSizeChart();
    state.sc.push({ label: '', vals: {} });
    renderSizeChart();
    const ins = $$('[data-sc] tr[data-sc-row]:last-child input');
    if (ins[0]) ins[0].focus();
  });
  form.sizes.addEventListener('input', () => { if (state.sc && state.sc.length) { readSizeChart(); renderSizeChart(); } });

  /* colors */
  function renderColorRows(colors) {
    $('[data-color-rows]').innerHTML = colors.map((c) => colorRowHTML(c)).join('');
    wireColorRows();
  }
  const colorRowHTML = (c) => `<div class="adm-color-row" data-color-id="${esc(c.id || uid())}">
    <input type="color" value="${esc(c.hex || '#1a1a1a')}" />
    <input type="text" value="${esc(c.name || '')}" maxlength="30" placeholder="Color name" />
    <button type="button" class="adm-btn adm-btn--ghost" data-color-del>✕</button>
  </div>`;
  function wireColorRows() {
    $$('[data-color-del]').forEach((b) => b.addEventListener('click', () => {
      b.parentElement.remove();
      renderImages(); // keep per-image color dropdowns in sync
    }));
    $$('.adm-color-row input[type=text]').forEach((inp) => inp.addEventListener('change', renderImages));
  }
  $('[data-add-color]').addEventListener('click', () => {
    $('[data-color-rows]').insertAdjacentHTML('beforeend', colorRowHTML({ id: uid(), name: '', hex: '#1a1a1a' }));
    wireColorRows();
  });
  function readColors() {
    return $$('.adm-color-row').map((row) => ({
      id: row.dataset.colorId,
      hex: row.querySelector('input[type=color]').value,
      name: row.querySelector('input[type=text]').value.trim(),
    })).filter((c) => c.name);
  }

  /* images - one row per gallery slot (main photo). Each slot can have "color
     images" to its right, and every photo (main or color image) picks its color
     from a dropdown. A color already used by any photo is hidden from the other
     dropdowns, so a color maps to exactly one photo. In the store, the swatches
     shown are the colors of the slot you're viewing. Drag a slot by its ⠿ handle
     to reorder. */
  function renderImages() {
    const g = state.gallery;
    const colors = readColors(); // [{id, name, hex}]
    const byId = (id) => colors.find((c) => c.id === id);
    // disambiguate duplicate names in the dropdown, e.g. two "Skin" -> "Skin (1)", "Skin (2)"
    const label = (id) => {
      const c = byId(id); if (!c) return '';
      const same = colors.filter((x) => x.name === c.name);
      return same.length > 1 ? `${c.name} (${same.indexOf(c) + 1})` : c.name;
    };
    const assigned = () => {
      const s = new Set();
      g.mains.forEach((m) => m.colorId && s.add(m.colorId));
      g.variants.forEach((v) => v.colorId && s.add(v.colorId));
      return s;
    };
    // Colors are never auto-assigned - the user picks each photo's color.
    // Only clear a colorId that points at a deleted color, so its dropdown
    // resets to "Pick color…" instead of showing a stale value.
    const dropStale = (o) => { if (o.colorId && !byId(o.colorId)) o.colorId = ''; };
    g.mains.forEach(dropStale); g.variants.forEach(dropStale);
    const optionsFor = (curId) => {
      const used = assigned();
      const avail = colors.filter((c) => c.id === curId || !used.has(c.id));
      return `<option value="" ${curId ? '' : 'selected'} disabled>Pick color…</option>` +
        avail.map((c) => `<option value="${esc(c.id)}" ${c.id === curId ? 'selected' : ''}>${esc(label(c.id))}</option>`).join('');
    };
    const backControl = (photo,key) => photo.back
      ? `<button type="button" class="adm-hint" data-back-remove="${key}" title="Remove back photo"><img src="${esc(previewPhoto(photo.back))}" alt="Back" width="50" height="60" style="object-fit:contain">Remove back</button>`
      : `<button type="button" class="adm-hint" data-back-add="${key}">+ Add back</button>`;
    $('[data-image-list]').innerHTML = g.mains.map((m, mi) => {
      const vs = g.variants.map((v, vi) => ({ ...v, vi })).filter((v) => v.main === mi);
      return `
      <div class="adm-imgrow" data-row="${mi}">
        <span class="adm-drag" draggable="true" title="Drag to reorder">⠿</span>
        <div class="adm-imgcell">
          <div class="adm-img">
            <img src="${esc(m.url)}" alt="" draggable="false" />
            ${mi === 0 ? '<span class="main-tag">Cover</span>' : ''}
            <button type="button" data-main-del="${mi}" title="Remove photo and its color images">✕</button>
          </div>
          <select class="adm-img-color" data-main-color="${mi}" title="Main photo color">${optionsFor(m.colorId)}</select>
          ${backControl(m,'m'+mi)}
        </div>
        <div class="adm-variants">
          ${vs.map((v) => `
          <div class="adm-imgcell">
            <div class="adm-img adm-img--variant">
              <img src="${esc(v.url)}" alt="" draggable="false" />
              <button type="button" data-variant-del="${v.vi}" title="Remove color image">✕</button>
            </div>
            <select class="adm-img-color" data-variant-color="${v.vi}" title="Color image's color">${optionsFor(v.colorId)}</select>
            ${backControl(v,'v'+v.vi)}
          </div>`).join('')}
          <button type="button" class="adm-addtile" data-add-variant="${mi}" title="Add a color image for this photo">+</button>
        </div>
      </div>`;
    }).join('') +
    `<button type="button" class="adm-addtile adm-addtile--main" data-add-main>+ ${g.mains.length ? 'Add photo' : 'Upload first photo'}</button>`;

    const photoFor = key => (key[0] === 'm' ? g.mains : g.variants)[Number(key.slice(1))];
    $$('[data-back-add]').forEach(b => b.onclick=()=>pickFiles({type:'back',photo:photoFor(b.dataset.backAdd)}));
    $$('[data-back-remove]').forEach(b => b.onclick=()=>{ delete photoFor(b.dataset.backRemove).back; renderImages(); });
    $('[data-add-main]').addEventListener('click', () => pickFiles({ type: 'main' }));
    $$('[data-add-variant]').forEach((b) => b.addEventListener('click', () =>
      pickFiles({ type: 'variant', main: +b.dataset.addVariant })));
    $$('[data-main-del]').forEach((b) => b.addEventListener('click', () => {
      const mi = +b.dataset.mainDel;
      g.mains.splice(mi, 1);
      g.variants = g.variants.filter((v) => v.main !== mi);
      g.variants.forEach((v) => { if (v.main > mi) v.main--; });
      renderImages();
    }));
    $$('[data-variant-del]').forEach((b) => b.addEventListener('click', () => {
      g.variants.splice(+b.dataset.variantDel, 1);
      renderImages();
    }));
    $$('[data-main-color]').forEach((s) => s.addEventListener('change', () => {
      g.mains[+s.dataset.mainColor].colorId = s.value;
      renderImages(); // re-render so this color drops out of the other dropdowns
    }));
    $$('[data-variant-color]').forEach((s) => s.addEventListener('change', () => {
      g.variants[+s.dataset.variantColor].colorId = s.value;
      renderImages();
    }));
    // drag by the handle only, so the color dropdowns stay clickable
    $$('.adm-drag').forEach((h) => {
      const row = h.closest('.adm-imgrow');
      h.addEventListener('dragstart', (e) => {
        state.dragFrom = +row.dataset.row;
        e.dataTransfer.effectAllowed = 'move';
        row.classList.add('is-dragging');
      });
      h.addEventListener('dragend', () => { row.classList.remove('is-dragging'); state.dragFrom = null; });
    });
    $$('.adm-imgrow').forEach((row) => {
      row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('is-drop'); });
      row.addEventListener('dragleave', () => row.classList.remove('is-drop'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('is-drop');
        const to = +row.dataset.row, from = state.dragFrom;
        if (from === null || from === to) return;
        const [m] = g.mains.splice(from, 1);
        g.mains.splice(to, 0, m);
        // keep each color image attached to its slot as slots shift
        g.variants.forEach((v) => {
          if (v.main === from) v.main = to;
          else if (from < to && v.main > from && v.main <= to) v.main--;
          else if (from > to && v.main >= to && v.main < from) v.main++;
        });
        renderImages();
      });
    });
  }

  function renderRealLife() {
    const images = state.gallery.realLife;
    const list = $('[data-real-life-list]');
    list.innerHTML = images.map((url, i) => `
      <div class="adm-img">
        <img src="${esc(window.LUNA.thumb(url))}" alt="Real-life photo ${i + 1}">
        <button type="button" data-life-remove="${i}" aria-label="Remove real-life photo ${i + 1}">✕</button>
      </div>`).join('');
    $$('[data-life-remove]', list).forEach(button => button.onclick = () => {
      images.splice(Number(button.dataset.lifeRemove), 1);
      renderRealLife();
    });
  }
  $('[data-real-life-add]').onclick = () => pickFiles({ type: 'realLife' });

  function pickFiles(target) {
    if (state.uploading) return toast('Please wait for the current upload.');
    state.uploadTarget = target;
    $('[data-image-input]').multiple = target.type !== 'back';
    $('[data-image-input]').click();
  }

  $('[data-image-input]').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    const target = state.uploadTarget || { type: 'main' };
    state.uploadTarget = null;
    if (!files.length) return;
    const gallery = state.gallery;
    const status = $(target.type === 'realLife' ? '[data-life-status]' : '[data-upload-status]');
    const saveButton = $('[data-editor-save]');
    state.uploading = saveButton.disabled = true;
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        if (file.size > 40 * 1024 * 1024) { toast(`${file.name}: over 40 MB, skipped`); continue; }
        status.textContent = `Compressing & uploading ${i + 1}/${files.length}…`;
        let url;
        try {
          url = file.type === 'image/gif' ? null : await uploadCompressed(file);
        } catch (err) { toast(`${file.name}: ${err.message || 'upload failed'}`); continue; }
        if (!url) { // GIF: keep animation, upload as-is
          if (file.size > 5 * 1024 * 1024) { toast(`${file.name}: GIF over 5 MB, skipped`); continue; }
          const path = `products/${crypto.randomUUID()}.gif`;
          const { error } = await sb.storage.from('product-images').upload(path, file, { cacheControl: '31536000' });
          if (error) { toast(`Upload failed: ${error.message}`); continue; }
          url = sb.storage.from('product-images').getPublicUrl(path).data.publicUrl;
        }
        if (state.gallery !== gallery) break;
        if (target.type === 'realLife') {
          gallery.realLife.push(url);
          renderRealLife();
          continue;
        }
        // No color yet - the user picks it from the dropdown (no auto-assign).
        if (target.type === 'back') target.photo.back = url;
        else if (target.type === 'variant') gallery.variants.push({ url, colorId: '', main: target.main });
        else gallery.mains.push({ url, colorId: '' });
        renderImages();
      }
    } finally {
      status.textContent = '';
      state.uploading = saveButton.disabled = false;
    }
  });

  /* save */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.uploading) return;
    editorError('');
    const name = form.name.value.trim();
    const price = parseInt(form.price.value, 10);
    const compareAt = form.compare_at.value ? parseInt(form.compare_at.value, 10) : null;
    const colors = readColors();
    const sizes = form.sizes.value.split(',').map((s) => s.trim()).filter(Boolean);
    if (!name) return editorError('Name is required.');
    if (!(price >= 0)) return editorError('Price is required.');
    if (compareAt !== null && compareAt <= price) return editorError('Compare-at price must be higher than the price.');
    if (!colors.length) return editorError('Add at least one color (with a name).');
    if (!sizes.length) return editorError('Add at least one size.');
    const g = state.gallery;
    const ids = new Set(colors.map((c) => c.id));
    const nameOf = (id) => (colors.find((c) => c.id === id) || {}).name || id;
    if (!g.mains.length) return editorError('Upload at least one photo.');
    const all = [...g.mains, ...g.variants];
    if (all.some((x) => !x.colorId)) return editorError('Pick a color for every photo and color image.');
    if (all.some((x) => !ids.has(x.colorId))) return editorError('A photo uses a color that was removed - re-pick it.');
    const seen = new Set();
    const dup = all.find((x) => seen.has(x.colorId) || (seen.add(x.colorId), false));
    if (dup) return editorError(`Two photos share the color "${nameOf(dup.colorId)}". Each color can be used by one photo only.`);

    const row = {
      name,
      category_slug: form.category_slug.value,
      fit: form.fit.value.trim(),
      dept: form.dept.value.trim() || 'MEN',
      badge: form.badge.value || null,
      price,
      compare_at: compareAt,
      fabric_type: form.fabric_type.value.trim() || null,
      gsm: form.gsm.value.trim() || null,
      description: form.description.value.trim(),
      sizes,
      size_chart: sizeChartValue(),
      colors, // [{id, name, hex}]
      images: [...g.mains.map((m) => m.url), ...g.variants.map((v) => v.url)],
      real_life_images: g.realLife,
      // mains store { color:<colorId> }; color images store { color:<colorId>, main:<slotIndex> }
      image_colors: [...g.mains.map((m) => ({ color: m.colorId, back:m.back })), ...g.variants.map((v) => ({ color: v.colorId, main: v.main, back:v.back }))],
      active: form.active.checked,
      sold_out: form.sold_out.checked,
      stock: form.stock.value === '' ? null : Math.max(0, parseInt(form.stock.value, 10) || 0),
      position: parseInt(form.position.value, 10) || 0,
    };

    const btn = $('[data-editor-save]');
    btn.disabled = true; btn.textContent = 'Saving…';
    const save = (r) => state.editing
      ? sb.from('products').update(r).eq('id', state.editing.id).select().single()
      : sb.from('products').insert(r).select().single();
    let { data, error } = await save(row);
    if (error && /stock/i.test(error.message)) {
      btn.disabled = false; btn.textContent = 'Save Product';
      return editorError('Stock needs a one-time database update: run supabase/schema12-stock.sql in the Supabase SQL Editor, then save again.');
    }
    if (error && /size_chart/i.test(error.message)) {
      btn.disabled = false; btn.textContent = 'Save Product';
      return editorError('Size charts need a one-time database update: run supabase/schema11-size-chart.sql in the Supabase SQL Editor, then save again.');
    }
    if (error && /image_colors/i.test(error.message)) {
      // DB migration schema4-image-colors.sql not run yet. Every image now
      // carries a color, so we can't save without the column - block clearly.
      btn.disabled = false; btn.textContent = 'Save Product';
      return editorError('Image colors need a one-time database update: run supabase/schema4-image-colors.sql in the Supabase SQL Editor, then save again.');
    }
    btn.disabled = false; btn.textContent = 'Save Product';
    if (error) return editorError('Save failed: ' + error.message);

    if (state.editing) {
      const i = state.products.findIndex((p) => p.id === data.id);
      if (i > -1) state.products[i] = data;
    } else {
      state.products.unshift(data);
    }
    dlg.close();
    renderProducts();
    toast(state.editing ? 'Product updated' : 'Product added');
  });

  /* ================= CATEGORIES ================= */

  const slugify = (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  function renderCategories() {
    const counts = {};
    state.products.forEach((p) => { counts[p.category_slug] = (counts[p.category_slug] || 0) + 1; });
    $('[data-cat-table]').innerHTML = `
      <tr><th>Name</th><th>Slug</th><th>Products</th><th>Position</th><th></th></tr>` +
      state.categories.map((c) => `<tr>
        <td><b>${esc(c.name)}</b></td>
        <td class="adm-hint">${esc(c.slug)}</td>
        <td>${counts[c.slug] || 0}</td>
        <td>${c.position}</td>
        <td><div class="adm-actions">
          <button class="adm-btn adm-btn--ghost" data-cat-edit="${c.id}">Rename</button>
          <button class="adm-btn adm-btn--danger" data-cat-del="${c.id}">Delete</button>
        </div></td>
      </tr>`).join('');

    $$('[data-cat-edit]').forEach((b) => b.addEventListener('click', async () => {
      const c = state.categories.find((x) => x.id === b.dataset.catEdit);
      const name = prompt('Category name:', c.name);
      if (!name || name.trim() === c.name) return;
      const { error } = await sb.from('categories').update({ name: name.trim() }).eq('id', c.id);
      if (error) return toast('Rename failed: ' + error.message);
      c.name = name.trim();
      renderCategories();
      toast('Category renamed');
    }));

    $$('[data-cat-del]').forEach((b) => b.addEventListener('click', async () => {
      const c = state.categories.find((x) => x.id === b.dataset.catDel);
      const n = counts[c.slug] || 0;
      if (n > 0) return toast(`Move or delete the ${n} product(s) in "${c.name}" first.`);
      if (!confirm(`Delete category "${c.name}"?`)) return;
      const { error } = await sb.from('categories').delete().eq('id', c.id);
      if (error) return toast('Delete failed: ' + error.message);
      state.categories = state.categories.filter((x) => x.id !== c.id);
      renderCategories();
      toast('Category deleted');
    }));
  }

  $('[data-cat-form]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = new FormData(e.target).get('name').trim();
    if (!name) return;
    const slug = slugify(name);
    if (!slug || slug === 'all') return toast('That name is not allowed.');
    if (state.categories.some((c) => c.slug === slug)) return toast('That category already exists.');
    const position = state.categories.length;
    const { data, error } = await sb.from('categories').insert({ slug, name, position }).select().single();
    if (error) return toast('Add failed: ' + error.message);
    state.categories.push(data);
    e.target.reset();
    renderCategories();
    toast('Category added');
  });

  /* ================= ORDERS ================= */

  const Ops = window.OrderReport;
  const STATUSES = Object.keys(Ops.next);

  const messageDialog = $('[data-message-order]');
  const messageForm = $('form', messageDialog);
  const lines = $('[data-lines]', messageForm);
  const customer = messageForm.elements;
  const saveMessage = $('[type=submit]', messageForm);
  const messageError = $('[data-message-error]', messageForm);
  let requestId;

  function updateMessageTotal() {
    let sum = 0, units = 0;
    for (const line of lines.children) {
      sum += Number(line.elements.price.value) * Number(line.elements.qty.value);
      units += Number(line.elements.qty.value);
    }
    const discount = window.VZSale.saving(sum, units);
    $('[data-message-total]').textContent = (discount ? 'New Year Sale −' + money(discount) + ' · ' : '') + 'Total ' + money(sum - discount + Number(customer.shipping.value));
    return discount;
  }
  window.addEventListener('vz:sale', updateMessageTotal);

  function refreshLines() {
    [...lines.children].forEach((line,i) => {
      $('legend',line).textContent = 'Item ' + (i+1);
      $('button',line).hidden = lines.children.length === 1;
    });
    $('[data-add-line]').disabled = lines.children.length >= 50;
    updateMessageTotal();
  }

  function addLine() {
    const line = document.createElement('fieldset');
    line.innerHTML = `<legend></legend>
      <label class="span2">Article<select name="article" required>
        <option value="">Choose an article</option><option value="custom">Custom item</option>
        ${state.products.filter(p => p.active).map(p => {
          const out = p.sold_out || p.stock === 0;
          return `<option value="${esc(p.id)}" ${out ? 'disabled' : ''}>${esc(p.name)}${out ? ' (sold out)' : p.stock == null ? '' : ' ('+p.stock+' left)'}</option>`;
        }).join('')}
      </select></label>
      <label class="span2" hidden>Custom item description<textarea name="description" maxlength="300" rows="2" disabled required></textarea></label>
      <label data-size></label><label data-color></label>
      <label>Quantity<input name="qty" type="number" min="1" max="20" required value="1"></label>
      <label>Unit price (PKR)<input name="price" type="number" min="0" required></label>
      <button type="button" class="adm-btn adm-btn--ghost">Remove item</button>`;
    lines.append(line);
    const fields = line.elements;
    function variant(key, label, options, custom) {
      const holder = $('[data-'+key+']',line);
      holder.hidden = !custom && !options.length;
      holder.textContent = label;
      const input = document.createElement(custom ? 'input' : 'select');
      input.name = key;
      if (custom) input.maxLength = key === 'size' ? 60 : 80;
      else {
        input.required = !!options.length;
        if (options.length > 1) input.add(new Option('Choose', ''));
        options.forEach(value => input.add(new Option(value,value)));
      }
      holder.append(input);
    }
    fields.article.onchange = () => {
      const custom = fields.article.value === 'custom';
      const p = state.products.find(x => x.id === fields.article.value);
      fields.description.disabled = fields.description.parentElement.hidden = !custom;
      variant('size','Size',p?.sizes || [],custom);
      variant('color','Colour',(p?.colors || []).map(c => c.name),custom);
      fields.price.value = p?.price ?? '';
      updateMessageTotal();
    };
    fields.article.onchange();
    $('button',line).onclick = () => { line.remove(); refreshLines(); };
    refreshLines();
  }

  $('[data-new-message]').onclick = () => {
    messageForm.reset();
    lines.replaceChildren();
    requestId = crypto.randomUUID();
    messageError.hidden = true;
    addLine();
    messageDialog.showModal();
    $('.adm-editor__grid',messageForm).scrollTop = 0;
  };
  $('[data-dismiss]',messageForm).onclick = () => messageDialog.close();
  messageDialog.oncancel = e => { if (saveMessage.disabled) e.preventDefault(); };
  $('[data-add-line]').onclick = () => { addLine(); lines.lastElementChild.elements.article.focus(); };
  messageForm.oninput = () => updateMessageTotal();
  messageForm.onsubmit = async e => {
    e.preventDefault();
    if (saveMessage.disabled) return;
    const details = { sale_saving: updateMessageTotal() };
    for (const k of ['customer','phone','email','address','city','shipping','channel','campaign','ad']) details[k] = customer[k].value.trim();
    const items = [...lines.children].map(line => Object.fromEntries(
      [...line.elements].filter(f => f.name && !f.disabled).map(f => [f.name,f.value.trim()])));
    messageError.hidden = true;
    saveMessage.disabled = messageForm.inert = true;
    saveMessage.textContent = 'Saving...';
    try {
      const {data,error} = await sb.rpc('add_message_order',{p_id:requestId,p_customer:details,p_items:items});
      if (error) throw error;
      messageDialog.close();
      state.orderFilter = $('[data-order-filter]').value = '';
      toast('Order ' + data + ' saved');
      await loadAll();
      renderTab();
    } catch (err) {
      if (!messageDialog.open) return toast('Order saved. Refresh to reload orders.');
      messageError.textContent = err.message || 'Could not save. Try again.';
      messageError.hidden = false;
    } finally {
      saveMessage.disabled = messageForm.inert = false;
      saveMessage.textContent = 'Save order';
    }
  };

  // The list loads only a small proof. Full artwork is fetched on demand under admin RLS.
  function designButton(order) {
    const design = order.order_designs;
    if (!design?.thumb) return '';
    return `<button class="design-thumb" type="button" data-show-design="${order.id}">
      <img src="data:image/jpeg;base64,${esc(design.thumb)}" alt="Approved print for ${esc(order.order_number)}">
      View design</button>`;
  }

  async function showDesign(btn) {
    const order = state.orders.find(o => o.id === btn.dataset.showDesign);
    if (!order || btn.disabled) return;
    btn.disabled=true;
    const dialog=document.createElement('dialog');
    dialog.className='design-view';
    dialog.setAttribute('aria-label','Custom design');
    dialog.innerHTML=`<header><strong>${esc(order.order_number)} · Custom design</strong><button type="button">Close</button></header>
      <p role="status">Loading design...</p><div hidden>
        <section><div>Approved preview<img alt="Customer approved preview"></div>
        <div>Print artwork<img class="print-file" alt="Uploaded artwork"></div></section>
        <footer><a download="${esc(order.order_number)}-print.png">Download print PNG</a>
          <a download="${esc(order.order_number)}-proof.jpg">Download preview</a>
          </footer>
      </div>`;
    document.body.append(dialog);
    $('header button',dialog).onclick=()=>dialog.close();
    dialog.onclose=()=>{ dialog.remove(); btn.disabled=false; };
    dialog.showModal();
    const status=$('[role=status]',dialog);
    try {
      const {data,error}=await sb.from('order_designs').select('settings,art,preview,print_fee').eq('order_id',order.id).single();
      if (!dialog.open) return;
      if (error || !data) throw Error('Unable to load the design. Check your admin session.');
      const s=data.settings, item=order.order_items[0];
      const leg=['denim','trousers'].includes(s.kind) ? (s.leg===1?' / left leg':' / right leg') : '';
      status.textContent=[item.name,item.color,item.size,'Qty '+item.qty,(s.source==='estimate'?'Estimated back':s.side)+leg,'Print '+s.scale+'%',
        'X '+s.x+' / Y '+s.y,money(data.print_fee)+' printing per item'].filter(Boolean).join(' · ');
      const [artFile,proofFile]=$$('a',dialog);
      $('.print-file',dialog).src=artFile.href='data:image/png;base64,'+data.art;
      $('img',dialog).src=proofFile.href='data:image/jpeg;base64,'+data.preview;
      $('div',dialog).hidden=false;
    } catch(e) {
      status.textContent=e.message;
    }
  }

  function renderOrders() {
    const button = (o,action,text) => `<button type="button" class="adm-btn adm-btn--ghost" data-id="${o.id}" data-action="${action}">${text}</button>`;
    const list = state.orders.filter(o => !state.orderFilter ||
      (state.orderFilter==='refunded' ? o.refunded_at : o.status===state.orderFilter));
    $('[data-order-count]').textContent = `(${list.length})`;
    if (!list.length) {
      $('[data-order-table]').innerHTML = '<tr><td class="adm-hint" style="padding:1.4rem">No orders yet.</td></tr>';
      return;
    }
    $('[data-order-table]').innerHTML = `
      <tr><th>Order</th><th>Date</th><th>Customer</th><th>City</th><th>Items</th><th>Total</th><th>Paid</th><th>Status</th><th></th></tr>` +
      list.map((o) => {
        const items = o.order_items || [];
        return `<tr>
        <td><b>${esc(o.order_number)}</b>${o.message_channel ? `<br><span class="adm-tag">${esc(o.message_channel)}</span>` : ""}</td>
        <td>${new Date(o.created_at).toLocaleDateString()}</td>
        <td>${esc(o.customer_name)}</td>
        <td>${esc(o.city || '-')}</td>
        <td>${items.reduce((n, i) => n + i.qty, 0)}${designButton(o)}</td>
        <td>${money(o.total)}${o.new_year_discount ? '<br>New Year Sale -' + money(o.new_year_discount) : ''}<br><span class="adm-tag ${o.payment_method === 'card' ? 'adm-tag--new' : ''}">${o.payment_method === 'card' ? 'Card' : 'COD'}</span>${o.shipping_fee ? `<span class="adm-hint"> Includes ${money(o.shipping_fee)} delivery</span>` : ''}</td>
        <td>${o.refunded_at ? 'Refunded' : o.paid ? 'Paid' : Ops.advance(o) ? 'Delivery paid' : 'Unpaid'}
          ${o.delivery_advance && !o.paid && !Ops.closed(o) ? '<br>'+(o.confirmed_at ? 'Collect '+money(o.total-o.shipping_fee)+' on delivery' : 'Awaiting '+money(o.shipping_fee)+' delivery fee') : ''}
          ${o.refunded_at ? '' : o.paid
            ? (Ops.closed(o) ? button(o,'refund','Record refund') : '') + button(o,'unpaid','Correct payment')
            : Ops.closed(o) || (o.delivery_advance && !o.confirmed_at) ? '' : button(o,'paid','Mark paid')}</td>
        <td><select aria-label="Order status" class="adm-select adm-status adm-status--${o.status}" data-status="${o.id}" ${!Ops.next[o.status]?.length ? 'disabled' : ''}>
          ${[o.status,...(Ops.next[o.status]||[])].map(s => '<option value="'+esc(s)+'">'+esc(s[0].toUpperCase()+s.slice(1))+'</option>').join('')}
        </select>
        </td>
        <td><div class="adm-actions">
          <button class="adm-btn adm-btn--ghost" data-order-open="${o.id}">Details</button>
        </div></td>
      </tr>
      <tr class="adm-order-detail" data-order-detail="${o.id}" hidden><td colspan="9"><div class="inner">
        <div>
          <span class="adm-label">Items</span>
          ${designButton(o)}
          ${items.map((it) => `<div class="adm-order-item">
            ${it.image ? `<img src="${esc(previewPhoto(it.image))}" alt="" loading="lazy"/>` : ''}
            <div style="flex:1">${esc(it.name)}<br><span class="adm-hint">${esc([it.size, it.color].filter(Boolean).join(' · '))} × ${it.qty}</span></div>
            <div>${money(it.price * it.qty)}</div>
          </div>`).join('')}
        </div>
        <div>
          <span class="adm-label">History · Pakistan time</span>
          ${(o.history||[]).map(h=>`<p class="adm-hint">${Ops.time(h.at)} · <b>${esc(h.action)}</b> ${esc(h.reason)}</p>`).join('')}
          <p>${esc([o.message_channel || 'Website',o.source,o.campaign,o.ad,o.route].filter(Boolean).join(' · '))}</p>
          <span class="adm-label">Delivery</span>
          <p style="margin:.2rem 0">${esc(o.customer_name)}<br>${esc(o.address)}${o.city ? ', ' + esc(o.city) : ''}<br>
          ${esc(o.phone || '')}${o.email ? `<br><a href="mailto:${esc(o.email)}">${esc(o.email)}</a>` : ""}</p>
          <span class="adm-hint">Last updated ${new Date(o.updated_at).toLocaleString()}</span>
        </div>
      </div></td></tr>`;
      }).join('');

    $$('[data-show-design]').forEach(btn => btn.onclick=()=>showDesign(btn));
    $$('[data-order-open]').forEach((b) => b.addEventListener('click', () => {
      const row = $(`[data-order-detail="${b.dataset.orderOpen}"]`);
      row.hidden = !row.hidden;
    }));

    $$('[data-action]').forEach(button => button.onclick = () => {
      const o = state.orders.find(x => x.id === button.dataset.id);
      confirmChange(o,button.dataset.action);
    });
    $$('[data-status]').forEach(sel => sel.onchange = () => {
      const o = state.orders.find(x => x.id === sel.dataset.status);
      const action = sel.value;
      sel.value = o.status;
      if (action !== o.status) confirmChange(o,action);
    });
  }

  function confirmChange(o,action) {
    const dialog = $('[data-change]');
    const form = $('form',dialog);
    const error = $('[role=alert]',form);
    const save = $('[type=submit]',form);
    const note = form.elements.reason;
    const verifyFee = action === 'confirmed' && o.delivery_advance;
    $('[data-fee-check]',form).hidden = !verifyFee;
    form.elements.feeVerified.required = !!verifyFee;
    form.elements.feeVerified.checked = false;
    note.required = ['cancelled','returned','refund','unpaid'].includes(action);
    note.value = error.textContent = '';
    note.placeholder = note.required ? 'Required' : 'Optional';
    $('[data-change-title]',dialog).textContent = o.order_number+' · '+action;
    const message = {
      returned: 'Enter the reason for the return, such as a customer declining delivery. This cannot be undone here. Any refund must be handled separately.',
      refund: 'Record a completed full refund. No money will be transferred.',
      paid: 'Confirm the full amount has been collected.',
      unpaid: 'Correct an accidental payment entry. This does not record a refund.',
      confirmed: verifyFee ? 'Check your account for the delivery payment before confirming. Collect '+money(o.total-o.shipping_fee)+' at delivery.' : 'Confirm only after verifying the order with the customer.',
    };
    $('[data-change-info]',dialog).textContent = money(o.total)+' · '+(message[action] ||
      'Change '+o.status+' to '+action+'. Payment is separate. This step cannot be undone here.');
    $('[data-dismiss]',dialog).onclick = () => dialog.close();
    dialog.oncancel = e => { if (save.disabled) e.preventDefault(); };
    form.onsubmit = async e => {
      e.preventDefault();
      if (save.disabled) return;
      save.disabled = $('[data-dismiss]',dialog).disabled = true;
      try {
        const {error: failure} = await sb.rpc('manage_order',{p_id:o.id,p_revision:o.revision,p_action:verifyFee && form.elements.feeVerified.checked ? 'confirm_delivery_paid' : action,p_reason:note.value.trim()});
        if (failure) throw failure;
        dialog.close();
        state.ana = null;
        await loadAll();
        renderTab();
        toast('Order updated');
      } catch (err) { error.textContent = err.message; }
      finally { save.disabled = $('[data-dismiss]',dialog).disabled = false; }
    };
    dialog.showModal();
  }

  $('[data-order-filter]').addEventListener('change', (e) => {
    state.orderFilter = e.target.value;
    renderOrders();
  });

  /* ================= DASHBOARD ================= */

  const DAY = 86400000;
  const fmtDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

  function renderDashboard() {
    const orders = state.orders;
    const live = orders.filter(o => !Ops.closed(o));
    const now = Date.now();
    const since = (days) => (o) => now - new Date(o.created_at) < days * DAY;
    const totals = Ops.totals(orders);
    const paidOrders = orders.filter(o => o.paid);
    const revenue = totals.net;
    const rev30 = orders.reduce((n,o)=>n+
      (Ops.advance(o) && now-new Date(o.confirmed_at)<30*DAY ? Ops.advance(o) : 0) +
      (o.collected_at && now-new Date(o.collected_at)<30*DAY ? o.total-Ops.advance(o) : 0) -
      (o.refunded_at && now-new Date(o.refunded_at)<30*DAY ? o.total : 0),0);
    const unpaid = totals.outstanding;
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, orders.filter((o) => o.status === s).length]));
    const newInq = state.inquiries.filter((i) => i.status === 'new').length;
    const quotes30 = state.inquiries.filter((i) => i.kind === 'quotation' && since(30)(i)).length;
    const activeProducts = state.products.filter((p) => p.active).length;
    const soldOut = state.products.filter((p) => p.active && p.sold_out).length;

    // Orders per day, last 14 days (single series).
    const days = [...Array(14)].map((_, k) => {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (13 - k));
      return { d, n: 0, rev: 0 };
    });
    orders.forEach((o) => {
      const t = new Date(o.created_at); t.setHours(0, 0, 0, 0);
      const slot = days.find((x) => x.d.getTime() === t.getTime());
      if (slot) { slot.n++; slot.rev += o.total || 0; }
    });
    const max = Math.max(1, ...days.map((x) => x.n));

    // Top products by units sold.
    const units = {};
    live.forEach((o) => (o.order_items || []).forEach((it) => {
      units[it.name] = units[it.name] || { qty: 0, rev: 0 };
      units[it.name].qty += it.qty; units[it.name].rev += it.price * it.qty;
    }));
    const top = Object.entries(units).sort((a, b) => b[1].qty - a[1].qty).slice(0, 5);

    // Recent activity: orders + inquiries merged.
    const activity = [
      ...orders.slice(0, 10).map((o) => ({ t: o.created_at, html: `New order <b>${esc(o.order_number)}</b> from ${esc(o.customer_name)} · ${money(o.total)}` })),
      ...state.inquiries.slice(0, 10).map((i) => ({ t: i.created_at, html: `${i.kind === 'quotation' ? 'Quotation request' : 'Message'} from <b>${esc(i.name)}</b>${i.company ? ' (' + esc(i.company) + ')' : ''}` })),
    ].sort((a, b) => new Date(b.t) - new Date(a.t)).slice(0, 8);

    const tile = (label, value, sub) => `<div class="adm-tile"><span class="adm-tile__label">${label}</span><span class="adm-tile__value">${value}</span>${sub ? `<span class="adm-tile__sub">${sub}</span>` : ''}</div>`;

    $('[data-dash]').innerHTML = `
      <div class="adm-tiles">
        ${tile('Net received', money(revenue), `${money(rev30)} last 30 days · ${money(unpaid)} unpaid`)}
        ${tile('Gross collected', money(totals.gross), money(totals.refunds)+' refunded')}
        ${tile('Returns',byStatus.returned,money(totals.due)+' refund due')}
        ${tile('Orders placed', orders.length, `${orders.filter(since(7)).length} in last 7 days`)}
        ${tile('Pending orders', byStatus.pending, `${byStatus.confirmed + byStatus.shipped} confirmed or shipped · ${byStatus.delivered} delivered`)}
        ${tile('Avg. paid order', money(paidOrders.length ? Math.round(paidOrders.reduce((n,o)=>n+Number(o.total),0) / paidOrders.length) : 0), `${byStatus.cancelled} cancelled`)}
        ${tile('New inquiries', newInq, `${quotes30} quotation requests in 30 days`)}
        ${tile('Products live', activeProducts, `${soldOut} sold out`)}
      </div>

      <div class="adm-dash-grid">
        <div class="adm-card adm-card--wide">
          <h3>Orders placed, including cancellations <span class="adm-hint">last 14 days</span></h3>
          <div class="adm-bars" role="img" aria-label="Orders per day over the last 14 days">
            ${days.map((x) => `<div class="adm-bar" tabindex="0" data-tip="${fmtDate(x.d)}: ${x.n} order${x.n === 1 ? '' : 's'} · ${money(x.rev)}">
              <span class="adm-bar__fill" style="height:${(x.n / max) * 100}%"></span>
            </div>`).join('')}
          </div>
          <div class="adm-bars__axis"><span>${fmtDate(days[0].d)}</span><span>${fmtDate(days[13].d)}</span></div>
          <details class="adm-hint"><summary>Show as table</summary>
            <table class="adm-table adm-table--mini">${days.map((x) => `<tr><td>${fmtDate(x.d)}</td><td>${x.n}</td><td>${money(x.rev)}</td></tr>`).join('')}</table>
          </details>
        </div>

        <div class="adm-card">
          <h3>Orders by status</h3>
          ${STATUSES.map((s) => `<div class="adm-row"><span class="adm-status--${s}">${s[0].toUpperCase() + s.slice(1)}</span><b>${byStatus[s]}</b></div>`).join('')}
        </div>

        <div class="adm-card">
          <h3>Top products</h3>
          ${top.length ? top.map(([n, v]) => `<div class="adm-row"><span>${esc(n)}</span><b>${v.qty} sold</b></div>`).join('') : '<p class="adm-hint">No sales yet.</p>'}
        </div>

        <div class="adm-card adm-card--wide">
          <h3>Recent activity</h3>
          ${activity.length ? activity.map((a) => `<div class="adm-row"><span>${a.html}</span><span class="adm-hint">${new Date(a.t).toLocaleString()}</span></div>`).join('') : '<p class="adm-hint">Nothing yet.</p>'}
        </div>
      </div>`;
  }

  $('[data-refresh]').addEventListener('click', async () => { await loadAll(); renderTab(); toast('Refreshed'); });

  /* ================= ANALYTICS ================= */

  const COUNTRY = (cc) => { try { return cc === '??' ? 'Unknown' : new Intl.DisplayNames(['en'], { type: 'region' }).of(cc); } catch (e) { return cc; } };
  const pct = (a, b) => (b ? Math.round(((a || 0) / b) * 1000) / 10 : 0);
  const SOURCE_NAMES = { direct: 'Direct / typed', facebook: 'Facebook', 'facebook.com': 'Facebook', instagram: 'Instagram', 'instagram.com': 'Instagram', google: 'Google', 'google.com': 'Google', 'google.com.pk': 'Google', ig: 'Instagram', fb: 'Facebook' };
  const srcName = (s) => SOURCE_NAMES[s] || s;
  function pageName(path) {
    if (path === '/' || path === '/index.html') return 'Home';
    const m = path.match(/^\/p\/.*-([0-9a-f]{8})\.html$/);
    if (m) {
      const prod = state.products.find((x) => String(x.id).startsWith(m[1]));
      return 'Product: ' + (prod ? prod.name : path.slice(3, -14).replace(/-/g, ' '));
    }
    if (path === '/product.html') return 'Product page';
    const n = path.replace(/^\//, '').replace(/\.html$/, '').replace(/-/g, ' ');
    return n.charAt(0).toUpperCase() + n.slice(1);
  }

  function conversionReport(report) {
    if (!report) return '<p class="adm-hint">Conversion breakdown unavailable. Refresh to retry.</p>';
    const table = (title, headings, rows, note = '') => `
      <div class="adm-card adm-card--wide">
        <h3>${title}</h3>
        ${rows.length ? `<div class="adm-table-wrap"><table class="adm-table adm-table--mini">
          <thead><tr>${headings.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>` : '<p class="adm-hint">No activity in this period.</p>'}
        ${note ? `<p class="adm-hint">${note}</p>` : ''}
      </div>`;
    const name = (id) => state.products.find((p) => p.id === id)?.name || 'Former product';
    const campaigns = report.campaigns || [];
    const labels = { buy: 'Buy Now', bag: 'Bag', unknown: 'Earlier visits' };
    const rate = (a, b) => b ? pct(a, b) + '%' : '—';
    const measures = ['Visits', 'Checkouts', 'Buyers', 'Conversion', 'Orders', 'Order value', 'Cancelled', 'Delivered', 'Delivered value'];
    const metrics = (r) => [r.visits, r.checkouts, r.buyers, rate(r.buyers, r.visits), r.orders, money(r.revenue),
      r.cancelled, r.delivered, money(r.delivered_value)];
    return `
      <div class="adm-card adm-card--wide">
        <h3>All orders · website and messaging</h3>
        <div class="adm-row"><span>Placed</span><b>${report.orders}</b></div>
        <div class="adm-row"><span>Delivered</span><b>${report.delivered} · ${rate(report.delivered, report.orders)}</b></div>
        <div class="adm-row"><span>Cancelled</span><b>${report.cancelled} · ${rate(report.cancelled, report.orders)}</b></div>
        <div class="adm-row"><span>Delivered value including shipping</span><b>${money(report.revenue)}</b></div>
        <p class="adm-hint">Current status of orders placed in this period. Campaign and product breakdowns cover orders linked to tracked visits since the tracking update.</p>
      </div>
      ${table('Checkout progress', ['Route','Started','Contact','Delivery','Submitted','Errors','Completed','Incomplete','Drop-off'],
        (report.routes || []).map((r) => [labels[r.route], r.starts, r.contacts, r.deliveries, r.submitted, r.errors,
          r.completed, r.abandoned, rate(r.abandoned, r.starts)]),
        'Visits per route. Contact and delivery count field interactions. Incomplete includes visits still shopping. Earlier visits have limited step data.')}
      ${table('Campaigns and ads', ['Campaign','Source','Ad', ...measures],
        campaigns.map((r) => [r.campaign || 'Untagged',srcName(r.source),r.ad || '—',...metrics(r)]),
        'First landing in the visit. Order values include delivery fees.')}
      ${table('Device conversion', ['Device',...measures], (report.devices || []).map((r) => [r.device,...metrics(r)]))}
      ${table('Product performance', ['Product','Viewed','Picked size','Added to bag','Buy Now','Buyers','Buyer / view'],
        (report.products || []).map((r) => [name(r.pid), r.views, r.sizes, r.carts, r.buys, r.buyers, rate(r.buyers,r.views)]),
        'Each column counts distinct visits. Orders can include products added in a previous visit.')}
      ${table('Size and color choices', ['Product','Color','Size','Visits'],
        (report.variants || []).map((r) => [name(r.pid),r.color || '—',r.size || '—',r.visits]),
        'Most selected combinations. Automatic defaults are excluded.')}`;
  }

  let analyticsRequest = 0;
  async function renderAnalytics(force) {
    const request = ++analyticsRequest;
    const box = $('[data-ana]');
    const days = +$('[data-ana-range]').value;
    if (!force && state.ana && state.ana.days === days) return drawAnalytics(state.ana);
    box.innerHTML = '<p class="adm-hint">Loading…</p>';
    const range = Ops.range(days);
    const [visits,conversion,orders,health,costs,meta] = await Promise.all([
      sb.rpc('analytics_summary', { p_days: days }),
      sb.rpc('conversion_summary', { p_days: days }),
      fetchOrders(), sb.rpc('store_health',{p_days:days}),
      sb.from('campaign_costs').select('*').eq('period_start',range.period_start).eq('period_end',range.period_end),
      sb.from('meta_daily').select('*').gte('day',range.period_start).lte('day',range.period_end)
    ]);
    const data = visits.data;
    const error = visits.error || orders.error || health.error || costs.error || meta.error;
    if (request !== analyticsRequest) return;
    if (error) {
      box.innerHTML = `<div class="adm-setup">${/analytics_summary|function/i.test(error.message)
        ? 'Analytics isn\'t set up yet - run <code>supabase/schema16-analytics.sql</code> in the Supabase SQL Editor.'
        : esc(error.message)}</div>`;
      return;
    }
    state.orders = orders.data;
    data.sales = {range,health:health.data,meta:meta.data,costs:costs.data,orders:orders.data.filter(o=>Ops.day(o.created_at)>=range.period_start && Ops.day(o.created_at)<=range.period_end)};
    data.conversion = conversion.data;
    state.ana = data;
    drawAnalytics(data);
  }

  function drawAnalytics(a) {
    const t = a.totals || {};
    const tile = (label, value, sub) => `<div class="adm-tile"><span class="adm-tile__label">${label}</span><span class="adm-tile__value">${value}</span>${sub ? `<span class="adm-tile__sub">${sub}</span>` : ''}</div>`;
    const {orders,health} = a.sales;
    const daily = (a.daily || []).map(d=>({...d,orders:orders.filter(o=>Ops.day(o.created_at)===d.day).length}));
    const max = Math.max(1, ...daily.map((d) => d.visitors));
    const fmt = (d) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    const funnel = [
      ['Visited the site', t.visitors],
      ['Viewed a product', t.s_view],
      ['Added to bag', t.s_cart],
      ['Started checkout', t.s_checkout],
      ['Used Buy Now',health.buys],
      ['Browser purchase signals', t.s_purchase],
    ];
    const bar = (n, of) => `<span class="adm-meter"><span style="width:${of ? Math.max(2, (n / of) * 100) : 0}%"></span></span>`;
    const list = (rows, empty) => rows.length ? rows.join('') : `<p class="adm-hint">${empty}</p>`;
    const totalV = t.visitors || 0;

    $('[data-ana]').innerHTML = `
      <div class="adm-tiles">
        ${tile('Visits', (t.visitors || 0).toLocaleString(), `${(t.page_views || 0).toLocaleString()} page views`)}
        ${tile('Product views', (t.product_views || 0).toLocaleString(), `${t.s_view || 0} visits included a product`)}
        ${tile('Added to bag', t.s_cart || 0, `${pct(t.s_cart, totalV)}% of visits`)}
        ${tile('Orders placed', orders.length, orders.filter(o=>!o.message_channel).length+' website · '+orders.filter(o=>o.message_channel).length+' messaging')}
        ${tile('Inquiries sent', t.inquiries || 0, 'Inquire + Get Quotation')}
      </div>

      <div class="adm-dash-grid">
        <div class="adm-card adm-card--wide">
          <h3>Visitors per day</h3>
          <div class="adm-bars" role="img" aria-label="Visitors per day">
            ${daily.map((d) => `<div class="adm-bar" tabindex="0" data-tip="${fmt(d.day)}: ${d.visitors} visitor${d.visitors === 1 ? '' : 's'} · ${d.views} views · ${d.orders} order${d.orders === 1 ? '' : 's'}">
              <span class="adm-bar__fill" style="height:${(d.visitors / max) * 100}%"></span></div>`).join('')}
          </div>
          <div class="adm-bars__axis"><span>${daily.length ? fmt(daily[0].day) : ''}</span><span>${daily.length ? fmt(daily[daily.length - 1].day) : ''}</span></div>
          <details class="adm-hint"><summary>Show as table</summary>
            <table class="adm-table adm-table--mini"><tr><th>Day</th><th>Visitors</th><th>Views</th><th>Orders</th></tr>
            ${daily.slice().reverse().map((d) => `<tr><td>${fmt(d.day)}</td><td>${d.visitors}</td><td>${d.views}</td><td>${d.orders}</td></tr>`).join('')}</table>
          </details>
        </div>

        <div class="adm-card adm-card--wide">
          <h3>Shopping actions <span class="adm-hint">distinct visits per action · paths can differ</span></h3>
          ${funnel.map(([label, n], i) => `<div class="adm-funnel">
            <span>${label}</span>${bar(n || 0, totalV)}
            <b>${(n || 0).toLocaleString()}</b>
            <span class="adm-hint">${i ? pct(n, totalV) + '% of visits' : ''}</span>
          </div>`).join('')}
        </div>

        <div class="adm-card">
          <h3>Where visitors come from</h3>
          ${list((a.sources || []).map((s) => `<div class="adm-row"><span>${esc(srcName(s.source))}</span><b>${s.visitors} <span class="adm-hint">· ${s.buyers} browser purchase visits</span></b></div>`), 'No visits yet.')}
        </div>

        ${conversionReport(a.conversion)}

        <div class="adm-card">
          <h3>Top pages</h3>
          ${list((a.pages || []).map((p) => `<div class="adm-row"><span>${esc(pageName(p.path))}</span><b>${p.views}</b></div>`), 'No page views yet.')}
        </div>

        <div class="adm-card">
          <h3>Countries &amp; devices</h3>
          ${list((a.countries || []).map((c) => `<div class="adm-row"><span>${esc(COUNTRY(c.country))}</span><b>${c.visitors}</b></div>`), 'No visits yet.')}
          <div style="margin-top:.8rem">${(a.devices || []).map((d) => `<div class="adm-row"><span>${esc(d.device[0].toUpperCase() + d.device.slice(1))}</span><b>${pct(d.visitors, totalV)}%</b></div>`).join('')}</div>
        </div>
      </div>
      <p class="adm-hint" style="margin-top:1rem">Visits are grouped by browser tab. A new ad campaign starts a new visit. Staff and detected bots are excluded from visit tracking.</p>`;
    Ops.mount($('[data-ana] .adm-dash-grid'),a.sales,{esc,money,sb,toast,refresh:()=>renderAnalytics(true)});
  }

  $('[data-ana-range]').addEventListener('change', () => renderAnalytics(true));
  $('[data-ana-refresh]').addEventListener('click', () => renderAnalytics(true));

  /* ================= INQUIRIES ================= */

  const INQ_STATUSES = ['new', 'read', 'replied', 'closed'];

  function renderInquiries() {
    const list = state.inquiries.filter((i) =>
      (!state.inqFilter || i.status === state.inqFilter) && (!state.inqKind || i.kind === state.inqKind));
    $('[data-inq-count]').textContent = `(${list.length})`;
    if (!list.length) {
      $('[data-inq-table]').innerHTML = `<tr><td class="adm-hint" style="padding:1.4rem">${esc(state.inqError || 'No inquiries yet.')}</td></tr>`;
      return;
    }
    $('[data-inq-table]').innerHTML = `
      <tr><th>Date</th><th>Type</th><th>From</th><th>Subject</th><th>Status</th><th></th></tr>` +
      list.map((i) => `<tr${i.status === 'new' ? ' class="adm-unread"' : ''}>
        <td>${new Date(i.created_at).toLocaleString()}</td>
        <td><span class="adm-tag ${i.kind === 'quotation' ? 'adm-tag--new' : ''}">${i.kind === 'quotation' ? 'Quotation' : 'Contact'}</span></td>
        <td><b>${esc(i.name)}</b>${i.company ? `<br><span class="adm-hint">${esc(i.company)}</span>` : ''}</td>
        <td>${esc(i.subject || '-')}${i.quantity ? `<br><span class="adm-hint">Qty: ${esc(i.quantity)}</span>` : ''}</td>
        <td><select class="adm-select" data-inq-status="${i.id}">
          ${INQ_STATUSES.map((s) => `<option value="${s}" ${s === i.status ? 'selected' : ''}>${s[0].toUpperCase() + s.slice(1)}</option>`).join('')}
        </select></td>
        <td><div class="adm-actions">
          <button class="adm-btn adm-btn--ghost" data-inq-open="${i.id}">View</button>
          <button class="adm-btn adm-btn--danger" data-inq-del="${i.id}">Delete</button>
        </div></td>
      </tr>
      <tr class="adm-order-detail" data-inq-detail="${i.id}" hidden><td colspan="6"><div class="inner">
        <div><span class="adm-label">Message</span><p class="adm-msg">${esc(i.message)}</p></div>
        <div><span class="adm-label">Contact</span>
          <p style="margin:.2rem 0"><a href="mailto:${esc(i.email)}?subject=${encodeURIComponent('Re: ' + (i.subject || 'Your inquiry') + ' - Velanzo')}">${esc(i.email)}</a>
          ${i.phone ? `<br>${esc(i.phone)} · <a href="https://wa.me/${esc(i.phone.replace(/\D/g, ''))}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : ''}</p>
        </div>
      </div></td></tr>`).join('');

    const setStatus = async (id, status) => {
      const { data, error } = await sb.from('inquiries').update({ status }).eq('id', id).select('id');
      if (error || !data.length) { toast('Update failed: ' + (error ? error.message : 'no permission')); return false; }
      state.inquiries.find((x) => x.id === id).status = status;
      updateInqBadge();
      return true;
    };

    $$('[data-inq-open]').forEach((b) => b.addEventListener('click', async () => {
      const id = b.dataset.inqOpen;
      const row = $(`[data-inq-detail="${id}"]`);
      row.hidden = !row.hidden;
      const i = state.inquiries.find((x) => x.id === id);
      if (!row.hidden && i.status === 'new' && await setStatus(id, 'read')) {
        $(`[data-inq-status="${id}"]`).value = 'read';
        row.previousElementSibling.classList.remove('adm-unread');
      }
    }));
    $$('[data-inq-status]').forEach((sel) => sel.addEventListener('change', async () => {
      if (await setStatus(sel.dataset.inqStatus, sel.value)) toast('Inquiry → ' + sel.value);
    }));
    $$('[data-inq-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Delete this inquiry permanently?')) return;
      const { error } = await sb.from('inquiries').delete().eq('id', b.dataset.inqDel);
      if (error) return toast('Delete failed: ' + error.message);
      state.inquiries = state.inquiries.filter((x) => x.id !== b.dataset.inqDel);
      updateInqBadge(); renderInquiries(); toast('Inquiry deleted');
    }));
  }

  $('[data-inq-filter]').addEventListener('change', (e) => { state.inqFilter = e.target.value; renderInquiries(); });
  $('[data-inq-kind]').addEventListener('change', (e) => { state.inqKind = e.target.value; renderInquiries(); });

  /* ================= GO ================= */
  boot();
})();
