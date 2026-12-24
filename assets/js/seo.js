/* Metadata used both at build time and after a live catalog refresh. */
(function () {
  const node = typeof module !== 'undefined' && module.exports;
  const { collectionPath, productPath, formatPrice } = node ? require('./catalog.js') : window.LUNA;
  const site = 'https://velanzoclothing.com/';
  const absolute = (path) => new URL(path, site).href;
  const titleCase = (name) => String(name).replace(/(^|[\s(\/-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const shop = { name: "Men’s Clothing", url: absolute(collectionPath()) };

  const collections = {
    all: ['Men’s Clothing', 'Shop sweatshirts, hoodies, long-sleeve shirts, high necks, jeans and trousers from Velanzo in Karachi.'],
    sweatshirt: ['Men’s Hoodies & Sweatshirts', 'Choose a boxy crop hoodie to wear with wide-leg jeans, a half-zip pullover for layering or a full-zip hoodie to wear open.'],
    tops: ['High Necks & Half Necks for Men', 'Choose a high neck for extra coverage or a half neck for a lower collar under a shirt or jacket.'],
    jeans: ['Men’s Wide-Leg Jeans', 'Explore washed denim with a relaxed, wide-leg cut. Compare colours and waist sizes before ordering.'],
    shirts: ['Men’s Long-Sleeve Shirts', 'Shop long-sleeve polo shirts with open collars, textured finishes and contrast trim.'],
    activewear: ['Men’s Activewear', 'Shop relaxed sweatshirts for warm-ups, cool evenings and everyday layering.'],
    trousers: ['Men’s Baggy Trousers', 'Explore baggy trousers and wide-leg sweatpants with adjustable waistbands and practical pockets.'],
    sale: ['Men’s Clothing Sale', 'Shop discounted menswear and compare prices, sizes and colours. Sale items qualify for free 7-day returns.'],
  };

  function breadcrumbs(pages) {
    return {
      '@type': 'BreadcrumbList',
      itemListElement: [{ name: 'Home', url: site }, ...pages].map(({ name, url }, i) =>
        ({ '@type': 'ListItem', position: i + 1, name, item: url })),
    };
  }

  function collectionSEO(category, products) {
    const { slug, label } = category;
    const [name, intro] = collections[slug] || [label, `Browse ${label} from Velanzo in Karachi. Compare available sizes, colours and prices.`];
    const url = absolute(collectionPath(slug));
    const title = slug === 'sale' ? 'Men’s Clothing Sale in Pakistan | Velanzo' : `Buy ${name} Online in Pakistan | Velanzo`;
    const prices = products.filter(p => !p.soldOut && p.price > 0).map(p => Number(p.price));
    const low = Math.min(...prices);
    const price = prices.length ? (Math.max(...prices) > low ? ' from ' : ' for ') + formatPrice(low) : '';
    const desc = prices.length
      ? `Shop ${slug === 'sale' ? 'discounted menswear' : name}${price}. Free delivery in Karachi, cash on delivery across Pakistan and free 7-day returns.`
      : intro + ' Cash on delivery across Pakistan.';
    const image = absolute(products[0]?.images[0] || 'assets/images/og-image.jpg');
    return { title, name, intro, desc, url, image, jsonld: {
      '@context': 'https://schema.org',
      '@graph': [{
        '@type': 'CollectionPage', url, name, description: desc, image,
        isPartOf: { '@id': site + '#website' },
        mainEntity: {
          '@type': 'ItemList', numberOfItems: products.length,
          itemListElement: products.map((p, i) => ({
            '@type': 'ListItem', position: i + 1, name: p.name, url: absolute(productPath(p)),
          })),
        },
      }, breadcrumbs(slug === 'all' ? [shop] : [shop, { name, url }])],
    } };
  }

  function productSEO(p, categories, reviews, selection) {
    const name = titleCase(p.name);
    const url = absolute(productPath(p));
    const category = categories.find((c) => c.slug === p.category && c.slug !== 'all');
    const trail = [shop];
    if (category) trail.push({ name: category.label, url: absolute(collectionPath(category.slug)) });
    const images = [...new Set(p.allImages.filter(Boolean).map(absolute))];
    const searchName = name.replace(/Premium (Half|Full) Zipper Hoodie/i, '$1-Zip Hoodie')
      .replace(/Premium Halfneck$/i, 'Half High Neck').replace(/Premium Baggy Trousers \(Back Pocket\)/i, 'Baggy Trousers with Back Pocket')
      .replace(/Men’s Crop Hoodie/i, 'Crop Hoodie for Men');
    const title = (p.soldOut || searchName.length > 36 ? '' : 'Buy ') + searchName + (searchName.length <= 45 ? ' in Pakistan' : '') + ' | Velanzo';
    const summary = p.description.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().split(/(?<=[.!?]) /)[0];
    const prefix = `${name} · ${formatPrice(p.price)}. `;
    const service = p.soldOut ? 'Currently sold out.' : 'Cash on delivery in Pakistan. Free 7-day returns.';
    const sizes = p.sizes.length > 1 ? 'Sizes ' + p.sizes.join(', ') + '.' : p.sizes[0] + '.';
    const detail = [summary, sizes].find((text) => text && prefix.length + text.length + service.length < 158);
    const desc = prefix + (detail ? detail + ' ' : '') + service;
    const stock = p.soldOut ? 'OutOfStock' : p.stock != null && p.stock < 6 ? 'LimitedAvailability' : 'InStock';
    // A single Product describes the default gallery selection.
    const cover = p.mainGroups?.[0];
    const colorId = selection?.colorId || cover?.mainColorId || cover?.colorIds?.[0] || p.colors?.[0]?.id;
    const color = p.hasColors && p.colors.find(c => c.id === colorId)?.name;
    const selectedPhoto = selection?.colorId && p.mainGroups.find(g => g.byColor[colorId])?.byColor[colorId];
    if (selectedPhoto) images.sort((a,b) => Number(b === absolute(selectedPhoto)) - Number(a === absolute(selectedPhoto)));
    const product = {
      '@type': 'Product', '@id': url + '#product', name, sku: p.id, url,
      image: images, description: p.description || desc, brand: { '@type': 'Brand', name: 'Velanzo' },
      ...(category ? { category: category.label } : {}),
      ...(color ? { color } : {}),
      size: selection?.size || p.sizes,
      offers: {
        '@type': 'Offer', url, priceCurrency: 'PKR', price: p.price,
        availability: 'https://schema.org/' + stock, itemCondition: 'https://schema.org/NewCondition',
        seller: { '@type': 'Organization', '@id': site + '#store', name: 'Velanzo', url: site },
        shippingDetails: {
          '@type': 'OfferShippingDetails',
          shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'PK' },
          description: 'Free delivery in Karachi, PKR 200 elsewhere in Pakistan.',
          shippingRate: { '@type': 'MonetaryAmount', minValue: 0, maxValue: 200, currency: 'PKR' },
          shippingSettingsLink: site + 'shipping.html',
          deliveryTime: {
            '@type': 'ShippingDeliveryTime',
            handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 1, unitCode: 'DAY' },
            transitTime: { '@type': 'QuantitativeValue', minValue: 2, maxValue: 4, unitCode: 'DAY' },
          },
        },
        hasMerchantReturnPolicy: {
          '@type': 'MerchantReturnPolicy', applicableCountry: 'PK', merchantReturnLink: site + 'returns.html',
          returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
          merchantReturnDays: 7, returnFees: 'https://schema.org/FreeReturn', returnMethod: 'https://schema.org/ReturnByMail',
        },
      },
    };
    if (reviews?.count > 0 && reviews.reviews?.length) {
      product.aggregateRating = { '@type': 'AggregateRating', ratingValue: Number(reviews.average), reviewCount: reviews.count, bestRating: 5, worstRating: 1 };
      product.review = reviews.reviews.slice(0, 10).map((r) => ({
        '@type': 'Review', author: { '@type': 'Person', name: r.author }, datePublished: String(r.created_at).slice(0, 10),
        reviewBody: r.body, reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: 5, worstRating: 1 },
      }));
    }
    return { title, desc, name, url, image: images[0], category, jsonld: {
      '@context': 'https://schema.org', '@graph': [product, breadcrumbs([...trail, { name, url }])],
    } };
  }

  const seo = { site, productSEO, collectionSEO, titleCase };
  if (node) module.exports = seo;
  else window.LUNA.seo = seo;
})();
