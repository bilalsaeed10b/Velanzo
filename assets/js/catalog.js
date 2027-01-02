/* Shared by the static storefront builder and the browser. Keep URL, image,
   price and merchandising rules identical before and after JavaScript loads. */
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const formatPrice = (n) => 'PKR ' + Number(n || 0).toLocaleString('en-PK');
  // Clean product URLs: p/<name-slug>-<first 8 of id>.html (static pages built daily;
  // until built, 404.html forwards to product.html?ref=<8 chars>).
  const productSlug = (p) => String(p.name || 'product').toLowerCase().normalize('NFKD')
    .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) + '-' + String(p.id).slice(0, 8);
  // Refreshed from published catalog rows by scripts/sync-product-photos.cjs.
  const storageFolder = 'https://tpfarlazwvozkrlsmobm.supabase.co/storage/v1/object/public/';
  const localPhotos = new Map();
  const localWidths = new Map();
  for (const [object, file, smallWidth, fullWidth] of [
    // BEGIN generated product photos
    ["product-images/products/0190fc30-247e-4997-8f93-cedd19db6fca.o.webp","0190fc30-247e-4997-8f93-cedd19db6fca",640,1080],
    ["product-images/products/0575f15a-33e6-4c8c-9782-5b731c309731.o.jpg","a9b961887e0e642f615021486b89a00b",600,1013],
    ["product-images/products/09d1c93e-cce2-4be3-8b74-7022f2a1ad0d.o.webp","3c09ee563a31601bbe4b66d8aa9c9368",769,1230],
    ["product-images/products/19124d98-d5af-4e2f-a57c-5d15356cc790.o.webp","19124d98-d5af-4e2f-a57c-5d15356cc790",640,941],
    ["product-images/products/1e76bb03-7cd0-4eaa-8bf9-b9dd798bfffe.o.webp","1a884e84ffa417924490320ad7f9cf28",770,1230],
    ["product-images/products/23a86ec8-bb3a-4080-b981-007a6f7ac1c8.o.webp","23a86ec8-bb3a-4080-b981-007a6f7ac1c8",640,1080],
    ["product-images/products/25a4fd4e-3d15-420d-b770-7a5695008a31.o.webp","25a4fd4e-3d15-420d-b770-7a5695008a31",640,1080],
    ["product-images/products/285eb0e4-5ab0-4e3f-b300-cfb3c95e2fd8.o.webp","f79a8ed9220419119249d30537e8858c",768,1229],
    ["product-images/products/2d87a98d-9e83-4304-89df-65bbb24a297a.o.jpg","2d87a98d-9e83-4304-89df-65bbb24a297a",640,1080],
    ["product-images/products/344159da-b46f-43b0-9373-e1c1a1de57ba.o.jpg","710bb2d7c0b23c00f495d0856fda0504",619,1044],
    ["product-images/products/376b5220-d2cc-47d3-940b-ca8320c164c3.o.jpg","c7786ad9e4dcc64b5a6b1b5651f66426",731,1199],
    ["product-images/products/4109766b-f7b5-420f-99ef-160ebb70aae5.o.webp","4109766b-f7b5-420f-99ef-160ebb70aae5",640,1080],
    ["product-images/products/459d3528-1a44-4747-b4fa-4748407a7ab9.o.jpg","9596f8cbaf1258420d10cdd5adcbfcd1",640,1080],
    ["product-images/products/46bbf5a2-f577-4a58-b799-47eb37af3a0e.o.webp","46bbf5a2-f577-4a58-b799-47eb37af3a0e",640,1050],
    ["product-images/products/4ce08eaf-ffb7-4477-95ee-2d07e50a0459.o.webp","4ce08eaf-ffb7-4477-95ee-2d07e50a0459",450,760],
    ["product-images/products/5044447f-fdd4-4de3-b6fa-3883bc871260.o.jpg","40ed54472a33c5e593fa448757437605",619,1044],
    ["product-images/products/54bb0d56-a6a7-4ece-ab98-555605dd9a97.o.jpg","1e9fcf462555dff18e21876272ba589a",533,900],
    ["product-images/products/555e3b03-014e-4fe0-94f4-d22ea928fd0d.o.webp","555e3b03-014e-4fe0-94f4-d22ea928fd0d",640,1080],
    ["product-images/products/63f9c076-96ec-463f-a4f4-407db2288642.o.webp","63f9c076-96ec-463f-a4f4-407db2288642",640,941],
    ["product-images/products/6f99096f-679d-4f65-abcf-24d54966dbe7.o.jpg","6f99096f-679d-4f65-abcf-24d54966dbe7",599,1012],
    ["product-images/products/7018510d-b2be-4511-9122-7a5e540e85d1.o.jpg","887d6185624e8d1c4a9eb1000ab6b6bf",640,1080],
    ["product-images/products/73294e51-fa67-4f2e-a979-f3a6fe0c49e2.o.webp","73294e51-fa67-4f2e-a979-f3a6fe0c49e2",640,941],
    ["product-images/products/78573210-f3d5-40cb-87f9-aefe577f88fa.o.jpg","f6c5f88bb109623f9c9899ce2c690802",533,900],
    ["product-images/products/79543cba-3037-4219-a86e-217148d3382b.o.webp","79543cba-3037-4219-a86e-217148d3382b",600,1013],
    ["product-images/products/79c9751c-c722-417f-9608-084aec16ebd9.o.jpg","1e32a4f9623e0fcf04e38f4a08ea49d1",640,1080],
    ["product-images/products/7b3e0886-4db9-4aad-bc61-32476089a534.o.webp","7b3e0886-4db9-4aad-bc61-32476089a534",640,1003],
    ["product-images/products/7db538f6-337f-4d9c-a773-ab2b6f650252.o.webp","7db538f6-337f-4d9c-a773-ab2b6f650252",640,1080],
    ["product-images/products/8ecb72a8-a466-4817-9967-0b5dee6570c9.o.webp","8ecb72a8-a466-4817-9967-0b5dee6570c9",600,1013],
    ["product-images/products/945d4676-4128-4e7d-9ab6-fd436b76dca7.o.jpg","ea6a26d13949d92e421b08a5b3e1b12e",731,1199],
    ["product-images/products/9b185c26-f506-4ed0-b60d-09dfab52b7e6.o.webp","9b185c26-f506-4ed0-b60d-09dfab52b7e6",640,1080],
    ["product-images/products/a50536cc-0726-47bd-a1de-ff898d2b4ad7.o.jpg","abb1cb965622ae8c156f7f669bbaec2c",731,1199],
    ["product-images/products/aa36f962-c692-4c64-9891-89e8bde40405.o.webp","aa36f962-c692-4c64-9891-89e8bde40405",640,1080],
    ["product-images/products/ab7b95d9-b75e-46d1-9314-f359dea9005a.o.webp","ab7b95d9-b75e-46d1-9314-f359dea9005a",451,760],
    ["product-images/products/b131a167-bf6e-4a0e-8998-b5db0d1bbd51.o.webp","b131a167-bf6e-4a0e-8998-b5db0d1bbd51",640,942],
    ["product-images/products/b143334b-d11f-413c-8d72-60723dfe40af.o.jpg","8862339fa566e9509c2b6d4040470ae3",619,1044],
    ["product-images/products/b3f482e7-46ea-49f9-a4c9-116eedefac7c.o.webp","b3f482e7-46ea-49f9-a4c9-116eedefac7c",640,941],
    ["product-images/products/b93d9d77-5022-4b8e-b3c2-c6a553ca2832.o.webp","4ef1a2c9c53f296f2c41236f49a319a7",769,1230],
    ["product-images/products/bd95bb8d-8f98-4d0c-8f85-2d1d0b5990c0.o.jpg","bd95bb8d-8f98-4d0c-8f85-2d1d0b5990c0",600,1012],
    ["product-images/products/c09c386b-1551-4759-b9a5-5cc3bb0fd09a.o.jpg","d6026e2a0e90b6f795b247177f9f6bd5",731,1199],
    ["product-images/products/c1e0f512-4a3a-4e45-8b7c-0f1607f08d98.o.webp","c1e0f512-4a3a-4e45-8b7c-0f1607f08d98",451,760],
    ["product-images/products/cf84907a-43b4-4bb3-b6ec-2cb9bb3f6df5.o.jpg","cf84907a-43b4-4bb3-b6ec-2cb9bb3f6df5",640,1080],
    ["product-images/products/d0e6dc76-4ce1-4d34-8137-0eec5f00abd1.o.jpg","d0e6dc76-4ce1-4d34-8137-0eec5f00abd1",600,1013],
    ["product-images/products/d82a3961-b06d-414a-9d60-f1315c5c9934.o.jpg","f570e216b4834d247e4ba70d69448f3e",731,1199],
    ["product-images/products/dba75fc4-dbc9-49f5-8e86-1de23cb03bdc.o.webp","dba75fc4-dbc9-49f5-8e86-1de23cb03bdc",640,942],
    ["product-images/products/dc01dbba-dae2-4709-94de-7231e2783a7e.o.jpg","dc01dbba-dae2-4709-94de-7231e2783a7e",600,1013],
    ["product-images/products/dcf27eda-edff-4c39-8177-fe02217aa317.o.webp","dcf27eda-edff-4c39-8177-fe02217aa317",640,1023],
    ["product-images/products/dd545a61-a947-4724-ae5a-028e3a3dd125.o.jpg","37766fc667397f07479ebf9aae7b721a",619,1044],
    ["product-images/products/df27e1d1-7646-4ab9-8b71-7d4e55076cd6.o.webp","df27e1d1-7646-4ab9-8b71-7d4e55076cd6",640,1050],
    ["product-images/products/ecba33ef-a931-4795-9565-7d3bf33c071b.o.jpg","ecba33ef-a931-4795-9565-7d3bf33c071b",600,1013],
    ["product-images/products/f950ced5-10ed-47e8-81d0-c85812f837b4.o.jpg","f950ced5-10ed-47e8-81d0-c85812f837b4",600,1013],
    ["product-images/products/fdadf72b-5833-40d4-95fd-15785cca70b9.o.jpg","fdadf72b-5833-40d4-95fd-15785cca70b9",640,1080],
    // END generated product photos
  ]) {
    const local = '/assets/images/products/' + file + '.o.webp';
    const source = object.startsWith('https://') ? object : storageFolder + object;
    localPhotos.set(source, local);
    localWidths.set(local, [smallWidth, fullWidth]);
  }
  // Photos uploaded through Admin come as a pair: X.o.webp (full) + X.o.sm.webp (card size).
  const OPT = /\.o\.(webp|jpg)$/;
  const thumb = (u) => (OPT.test(u || '') ? u.replace(OPT, '.o.sm.$1') : u);
  // Order history and Admin store original URLs, including older unpaired photos.
  const previewPhoto = (source) => localPhotos.has(source) ? thumb(localPhotos.get(source)) : source;
  const bagImage = (p, item) => {
    const color = p.colors.find((c) => c.name === item.color);
    const slot = color && p.mainGroups.find((g) => g.byColor[color.id]);
    return thumb(slot ? slot.byColor[color.id] : p.images[0]);
  };
  // Uploader bounds the small image to 900px on its long side (720px wide
  // for portrait catalog photos). Match the rendered gallery including gutters.
  const gallerySizes = '(max-width: 620px) calc(100vw - 2 * max(16px, 4vw)), (max-width: 900px) calc(92vw - 80px), (max-width: 1440px) calc(47vw - 90px), 590px';
  const srcset = (url) => {
    if (!OPT.test(url || '')) return '';
    const [small, full] = localWidths.get(url) || [720, 1350];
    if (small === full) return `${url} ${full}w`;
    return `${thumb(url)} ${small}w, ${url} ${full}w`;
  };
  const productPath = (p) => `p/${productSlug(p)}.html`;

  const collectionPath = (slug = 'all') => slug === 'all' ? 'collection.html' : 'collections/' + encodeURIComponent(slug) + '.html';
  const isPublicCategory = (slug) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && !/^(?:all$|sale(?:-|$))/.test(slug);
  const categoryLabels = { sweatshirt: 'Sweatshirts & Hoodies', tops: 'High Necks', jeans: 'Jeans' };

  function catalogCategories(rows, products) {
    const used = new Set(products.map((p) => p.category));
    return [{ slug: 'all', label: 'All' }, ...rows
      .filter((c) => used.has(c.slug) && isPublicCategory(c.slug))
      .map((c) => ({ slug: c.slug, label: categoryLabels[c.slug] || c.name }))];
  }

  // PostgREST applies this order before any category filters or display limits.
  const productOrder = 'created_at.desc,position.asc,id.asc';
  function homeSelection(products) {
    const available = products.filter((p) => !p.soldOut);
    return { featured: available.slice(0, 8), more: available.slice(8, 16) };
  }

  function collectionItems(products, slug) {
    return products.filter((p) => slug === 'all' || (slug === 'sale' ? p.compareAt : p.category === slug));
  }

  function categoryLinks(categories, current) {
    return categories.map(({ slug, label }) =>
      `<a class="tab${slug === current ? ' is-active' : ''}" href="${collectionPath(slug)}"${slug === current ? ' aria-current="page"' : ''}>${esc(label)}</a>`
    ).join('');
  }

  // Edited copy for the original catalog. Match the source description as
  // well as the SKU so subsequent edits in Admin always take precedence.
  const copy = {
    'ba518ab9-eead-4363-acf7-e5a5ac279c1d': [522943070,
      "The red Milwaukee sweatshirt has a relaxed cut with room for a T-shirt underneath. Wear it with dark denim or black trousers to keep the focus on the lettering."],
    '1a970b20-5a01-4e5e-8c2b-ed81f95ee160': [2423599252,
      "A shirt collar and two front flap pockets give this colour-block sweatshirt a structured look. Wear the half zip open over a T-shirt or zip it up on cooler days."],
    '88331463-0159-4de3-91b8-f778f2040e94': [1365385439,
      "These washed denim jeans have a relaxed cut through the leg, five pockets and a button and zip fastening. Pair the wide hem with a cropped hoodie or tuck in a shirt to show the waist."],
    '1df141fe-6798-4ae1-bc2e-773a59d84d72': [3634877072,
      "This long-sleeve polo pairs textured China fabric with an open V-neck and a Velanzo chest logo. The regular fit works tucked into trousers or worn loose over jeans."],
    '3257b5ed-b1bb-497a-b031-9f579814de31': [68318441,
      "Dropped shoulders and oversized sleeves give this hoodie its boxy shape. Pair the cropped, ribbed hem with high-waisted jeans."],
    '1bb8a0fd-6ab3-418f-b650-c053dc990882': [236834756,
      "A ribbed crew neck, cuffs and hem frame the soft, textured fabric. Dropped shoulders leave room to layer a tee underneath this sweatshirt."],
    'd252e158-34b2-4d61-ad97-474fedcb1d52': [664121432,
      "The half zip makes this pullover easy to slip on over a T-shirt. It has an adjustable hood, side pockets and ribbed cuffs and hem."],
    'bbbde4b2-cb4a-4d4f-ac9a-688be9807e83': [1007998364,
      "Use the full front zip to wear this hoodie open or closed. Front pockets keep your hands warm, and the adjustable hood and ribbed cuffs help keep out a breeze."],
    '590d534b-7b00-4303-8309-b070cf43fe0f': [2992094417,
      "These wide-leg sweatpants have a soft feel and a straight cut. Adjust the elasticated waist with the drawstring and keep small essentials in the side and back pockets."],
    'f26718fb-af6a-42c2-9858-5f9625d72ac3': [3652304764,
      "The raised neck adds warmth without a separate scarf. Wear this soft, regular-fit top with denim or under a zip-up hoodie on cooler days."],
    '45d4f0e1-f5db-4580-960a-3579cef9d834': [2111416038,
      "The short raised neckline sits lower than a full high neck. Soft, textured fabric and long sleeves make this top easy to layer under an open shirt or jacket."],
    'a3f2d63d-7de2-4fdf-9265-48eaa60e6c04': [3580102414,
      "This lightweight sweatshirt has a smooth finish and long sleeves. Use the half zip to adjust the neckline when you move between indoors and outdoors."],
    '41491cca-6562-40c7-aa5a-d6b108439796': [1252462943,
      "Contrast piping frames the open V-neck collar on this long-sleeve polo. Its relaxed cut and smooth fabric pair well with jeans or chinos."],
  };
  function descriptionFor(row) {
    const source = row.description || '';
    const edit = copy[row.id];
    if (!edit) return source;
    let fingerprint = 0;
    for (const c of source) fingerprint = (Math.imul(fingerprint, 31) + c.codePointAt(0)) >>> 0;
    return fingerprint === edit[0] ? edit[1] : source;
  }

  function fromRow(row) {
    const fit = row.fit || '';
    const dept = row.dept || 'MEN';
    // Colors carry a stable id so two colors may share a display name.
    const rawColors = Array.isArray(row.colors) && row.colors.length ? row.colors : [{ name: 'Default', hex: '#1a1a1a' }];
    const colors = rawColors.map((c, i) => ({ id: c.id || ('lc' + i), name: c.name || 'Color', hex: c.hex || '#1a1a1a' }));
    const colorById = {}; colors.forEach((c) => { colorById[c.id] = c; });
    // image_colors[i] "color" is a color id (new) or a color name (legacy).
    const toId = (v) => {
      if (!v) return null;
      if (colorById[v]) return v;
      const byName = colors.find((c) => c.name === v);
      return byName ? byName.id : null;
    };
    // image_colors is parallel to images:
    //   {color}             -> a MAIN photo (gallery slot), tagged with a color
    //   {color, main:<int>} -> a COLOR IMAGE of slot #main, shown when its color is picked
    //   "Name" (legacy str) -> color image paired by order;  null -> legacy colorless main
    const allImages = Array.isArray(row.images) && row.images.length
      ? row.images.map((url) => localPhotos.get(url) || url) : [''];
    const ic = Array.isArray(row.image_colors) ? row.image_colors : [];
    const backs = {};
    for (const tag of ic) {
      const id = toId(tag?.color);
      if (id && typeof tag.back === 'string' && tag.back) backs[id] = localPhotos.get(tag.back) || tag.back;
    }
    const mains = [], variants = [], legacySeq = {};
    allImages.forEach((url, i) => {
      const t = ic[i];
      if (typeof t === 'string' && t.trim()) {
        const cid = toId(t.trim());
        variants.push({ url, colorId: cid, main: (legacySeq[cid] = (legacySeq[cid] || 0) + 1) - 1 });
      } else if (t && typeof t === 'object' && Number.isInteger(t.main)) {
        variants.push({ url, colorId: toId(t.color), main: t.main });
      } else if (t && typeof t === 'object' && t.color) {
        mains.push({ url, colorId: toId(t.color) });
      } else {
        mains.push({ url, colorId: null });
      }
    });
    if (!mains.length) mains.push({ url: allImages[0], colorId: null });
    variants.forEach((v) => { v.main = Math.max(0, Math.min(mains.length - 1, v.main)); });
    // Per-slot color groups: each slot exposes the colors of its main photo +
    // its color images, and the image to show for each of those colors.
    const mainGroups = mains.map((m) => ({ url: m.url, mainColorId: m.colorId, byColor: {}, colorIds: [] }));
    mains.forEach((m, i) => {
      if (m.colorId) { mainGroups[i].byColor[m.colorId] = m.url; mainGroups[i].colorIds.push(m.colorId); }
    });
    variants.forEach((v) => {
      const grp = mainGroups[v.main];
      if (grp && v.colorId && !grp.byColor[v.colorId]) { grp.byColor[v.colorId] = v.url; grp.colorIds.push(v.colorId); }
    });
    return {
      id: row.id,
      name: row.name,
      category: row.category_slug,
      fit,
      dept,
      subtitle: `${fit} | ${dept}`,
      price: row.price,
      compareAt: row.compare_at > row.price ? row.compare_at : null,
      discount: row.compare_at > row.price ? Math.round((row.compare_at - row.price) / row.compare_at * 100) : 0,
      colors, // [{id, name, hex}]
      backs,
      hasColors: Array.isArray(row.colors) && row.colors.length > 0, // false -> 'Default' placeholder only
      sizes: Array.isArray(row.sizes) && row.sizes.length ? row.sizes : ['One Size'],
      ...fabricFields(row),
      sizeChart: row.size_chart && Array.isArray(row.size_chart.rows) && row.size_chart.rows.length ? row.size_chart : null,
      badge: row.badge || null,
      soldOut: !!row.sold_out || row.stock === 0,
      stock: row.stock == null ? null : row.stock,
      description: descriptionFor(row),
      allImages,
      images: mains.map((m) => m.url), // gallery slots (cover = images[0])
      mainGroups,                      // per slot: { url, mainColorId, byColor:{id:url}, colorIds:[] }
    };
  }

  function fabricFields(row) {
    const fabricType = (row.fabric_type || '').trim();
    // A weight alone was sometimes entered in Fabric Type before GSM had its own field.
    const legacy = fabricType.match(/^gsm\s*:\s*(\d+(?:\s*[-–]\s*\d+)?)$/i);
    const gsm = (row.gsm || legacy?.[1] || '').trim().replace(/^gsm\s*:?\s*|\s*gsm$/gi, '');
    return { fabricType: legacy ? '' : fabricType, gsm };
  }
  function fabricText(p) {
    const weight = p.gsm && p.gsm.replace(/(\d)\s*[-–]\s*(?=\d)/g, '$1–');
    return esc([p.fabricType, weight && weight + '\u00a0GSM'].filter(Boolean).join(' · '));
  }
  function cardFabric(p) {
    const text = fabricText(p);
    return text ? '<p class="card-fabric">' + text + '</p>' : '';
  }
  function productDetails(p) {
    const text = fabricText(p);
    const fabric = text ? '<p class="fabric-type"><strong>' + (p.fabricType ? 'Fabric Type' : 'Fabric weight') + '</strong> ' + text + '</p>' : '';
    const notice = '<p class="parcel-notice">Parcel is allowed to open</p>';
    return '<div class="product-terms">' + fabric + notice + '</div>';
  }
  function offerTag(p) {
    return p.soldOut ? '' : '<span class="quantity-offer" hidden>25% off <span>2+ items</span></span>';
  }
  function cardBadge(p) {
    if (p.soldOut) return '<span class="prod__badge">Sold Out</span>';
    return '<span class="prod__badge card-offer">' + offerTag(p) +
      (p.badge === 'new' ? '<span class="new-label">New</span>' : '') + '</span>';
  }

  function hasPhotoReviews(data) {
    // product_reviews includes only approved photos from published reviews.
    return !!data?.reviews?.some(review => review.photos?.length);
  }

  function realLifeGallery(name, images) {
    if (!images?.length) return '';
    return `<section class="real-life" aria-labelledby="real-life-title">
      <div class="sec-head reviews__head"><h2 class="sec-title" id="real-life-title">See it in Real Life</h2></div>
      <div class="real-life__grid">${images.map((url, i) => `
        <a href="${esc(url)}" data-life-photo>
          <img src="${esc(thumb(url))}" alt="${esc(name)} in real life, photo ${i + 1} of ${images.length}" loading="lazy" decoding="async">
        </a>`).join('')}
      </div>
    </section>`;
  }

  const catalog = { hasPhotoReviews, realLifeGallery, fabricFields, cardFabric, productDetails, offerTag, cardBadge, esc, formatPrice, productSlug, productPath, thumb, previewPhoto, srcset, gallerySizes, bagImage,
    collectionPath, catalogCategories, productOrder, homeSelection, collectionItems, categoryLinks, fromRow };
  if (typeof module !== 'undefined' && module.exports) module.exports = catalog;
  else Object.assign(window.LUNA = window.LUNA || {}, catalog);
})();
