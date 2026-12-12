# Velanzo Clothing

[Velanzo](https://velanzoclothing.com/) is a menswear store in Karachi with cash on delivery across Pakistan. The storefront uses static HTML, CSS and browser JavaScript. Supabase provides the catalog, customer accounts, reviews and ordering.

## Preview

Run `node server.mjs` from the repository root and open [localhost:4321](http://localhost:4321/). The storefront needs no package installation.

**The default preview connects to the live backend.** Use a test project or intercept requests when testing a purchase, login, contact form or other write. Keep test traffic out of the advertising pixel. See [SETUP.md](SETUP.md) for backend configuration.

## Catalog and search pages

Edit products, stock and images in `admin.html`. The storefront refreshes prices and availability from the public catalog. Static pages let shoppers and search engines read product details before JavaScript finishes loading.

Use Node.js 20 or later to run the following from the repository root.

```sh
node scripts/build-sitemap.mjs
node scripts/check-seo.mjs
```

The first command reads public catalog data and published review summaries. It updates the marked sections of `collection.html`, regenerates `collections/` and `p/`, and writes `sitemap.xml`. The second command works offline. It checks canonical URLs, titles, descriptions, structured data, product links, image references, page reachability and indexing exclusions.

- Edit the homepage directly in `index.html`. The catalog templates are `collection.html` and `product.html`. Preserve the metadata and snapshot markers. Edits inside generated sections or individual generated files will be overwritten.
- Shared URLs, image selection and catalog rules live in `assets/js/catalog.js`. Description corrections apply only to the original SKU and source text. Changing the description in Admin takes precedence.
- Edit category introductions and product metadata in `assets/js/seo.js`. Check shipping and return information against the customer policies whenever terms change.
- Run both commands after template or catalog rule changes. Review the generated files together with the source changes. The [scheduled workflow](.github/workflows/sitemap.yml) also refreshes the catalog daily at 02:17 Pakistan time and supports manual runs.

## Storefront checks

Test the home page, category and product links with JavaScript disabled, then enable it for search, colour and size selection, wishlist, bag edits and checkout. Check mobile and desktop layouts in both themes. Verify free Karachi delivery and the PKR 200 charge for other cities. Use a simulated order response for confirmation and retry tests.

After publishing, verify the [production sitemap](https://velanzoclothing.com/sitemap.xml), representative product and collection URLs, and indexing in Search Console. Compare organic landing visits, product views, bag additions, checkout starts and completed purchases over comparable periods. Separate mobile and desktop results and account for changes in inventory, discounts and paid campaigns.
