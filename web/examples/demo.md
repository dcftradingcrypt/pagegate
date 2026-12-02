# PageGate website audit

**7 new problems need attention**

Current site: ` http://127.0.0.1:42429/preview/ `
Checked: ` 2026-12-02T13:41:48.448Z `
11 page records · 16 destination records · 8 improvement suggestions

Scope: HTTP responses and served HTML. Technical SEO suggestions are review items, not a prediction of search ranking. JavaScript execution, Core Web Vitals, logins, forms, and completed purchases are not tested.

Baseline: ` http://127.0.0.1:42429/live/ `
Baseline coverage: complete; current coverage: complete.

Baseline coverage note: ` External destinations were listed but not checked. `
Baseline coverage note: ` Discovery follows served HTML links and same-origin XML sitemaps within the chosen path. Unlinked URLs absent from sitemaps and JavaScript-only navigation cannot be discovered by this HTTP scan. `
Baseline coverage note: ` This inventory lists URLs attempted or newly discovered in this batch. The continuation checkpoint holds the complete remaining URL queue. `
Baseline coverage note: ` Checks use server-delivered HTML and HTTP responses. JavaScript is not executed. `
Baseline coverage note: ` HTML/SEO findings and page-anchor checks apply only to pages read in this batch. Cross-batch duplicate metadata and anchors are not verified; earlier batch findings are not marked resolved by their absence here. `
Pages evaluated for SEO: 7

Current coverage note: ` External destinations were listed but not checked. `
Current coverage note: ` Discovery follows served HTML links and same-origin XML sitemaps within the chosen path. Unlinked URLs absent from sitemaps and JavaScript-only navigation cannot be discovered by this HTTP scan. `
Current coverage note: ` This inventory lists URLs attempted or newly discovered in this batch. The continuation checkpoint holds the complete remaining URL queue. `
Current coverage note: ` Checks use server-delivered HTML and HTTP responses. JavaScript is not executed. `
Current coverage note: ` HTML/SEO findings and page-anchor checks apply only to pages read in this batch. Cross-batch duplicate metadata and anchors are not verified; earlier batch findings are not marked resolved by their absence here. `

## Cumulative crawl through batch 1

7 unique HTML pages audited; 0 known URLs pending; 7 other processed URLs; 14 known URLs.

The discovered queue was processed. This is not proof that every existing URL was found.

Findings, HTTP evidence, and duplicate metadata checks below belong to this batch. Cross-batch metadata duplication is not checked. Earlier batch reports retain their findings. URL candidates can include redirects, downloads, or deferred asset checks; they are not a count of unique HTML pages.

The inventory below contains URLs attempted or discovered in this batch. The latest checkpoint contains the full remaining queue; it is stored separately in multi-batch exports.


## Site discovery and coverage

This batch: 11 page candidates found · 7 HTML + SEO audited · 4 not fully audited

` Crawl scope: http://127.0.0.1:42429/preview/ `

This inventory covers URLs found through links, sitemaps, and known routes. Pages with no discoverable link or sitemap entry, login-only pages, and JavaScript-only navigation may remain unknown.

- ` http://127.0.0.1:42429/preview/ ` — HTML + SEO audited; Previous scan / seed URL / Required link / Start URL
- ` http://127.0.0.1:42429/preview/about/ ` — HTML + SEO audited; Previous scan / seed URL / Internal link
- ` http://127.0.0.1:42429/preview/guides/setup/ ` — HTML + SEO audited; Previous scan / seed URL
- ` http://127.0.0.1:42429/preview/help/ ` — HTML + SEO audited; Previous scan / seed URL / Internal link
- ` http://127.0.0.1:42429/preview/help/billing/ ` — HTML + SEO audited; Previous scan / seed URL / Internal link
- ` http://127.0.0.1:42429/preview/help/billing/details/ ` — HTML + SEO audited; Previous scan / seed URL / Internal link
- ` http://127.0.0.1:42429/preview/legal/ ` — HTML not audited; Internal link; ` http-404 `
- ` http://127.0.0.1:42429/preview/pricing/ ` — HTML not audited; Previous scan / seed URL; ` http-404 `
- ` http://127.0.0.1:42429/preview/singup/ ` — HTML not audited; Internal link; ` http-404 `
- ` http://127.0.0.1:42429/preview/start/ ` — HTML + SEO audited; Previous scan / seed URL
- ` http://127.0.0.1:42429/preview/support/ ` — HTML not audited; Internal link; ` http-404 `

### Sitemaps inspected

- ` http://127.0.0.1:42429/sitemap.xml ` — Read
- ` http://127.0.0.1:42429/live/sitemap.xml ` — Read
- ` http://127.0.0.1:42429/preview/sitemap.xml ` — Read

### Excluded sitemap entries

- ` http://127.0.0.1:42429/live/ ` — ` outside-path `; Source: ` http://127.0.0.1:42429/live/sitemap.xml `
- ` http://127.0.0.1:42429/live/about/ ` — ` outside-path `; Source: ` http://127.0.0.1:42429/live/sitemap.xml `
- ` http://127.0.0.1:42429/live/guides/setup/ ` — ` outside-path `; Source: ` http://127.0.0.1:42429/live/sitemap.xml `

## New findings (15)

### An asset URL returns an HTML page

Links / availability · High · ` asset-type-mismatch `
Target: ` http://127.0.0.1:42429/preview/assets/app.js `

A reference requesting script received text/html with HTTP 200. A successful status alone does not prove the asset loaded.

Suggested fix: Correct the asset path or server rewrite rule. Serve the image, JavaScript, or CSS file with the appropriate content type instead of an HTML fallback page.

Source: ` http://127.0.0.1:42429/preview/ ` · served HTML line 11, column 11
Observed: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

Source: ` http://127.0.0.1:42429/preview/about/ ` · served HTML line 11, column 11
Observed: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

Source: ` http://127.0.0.1:42429/preview/guides/setup/ ` · served HTML line 11, column 11
Observed: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

Source: ` http://127.0.0.1:42429/preview/help/ ` · served HTML line 11, column 11
Observed: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

Source: ` http://127.0.0.1:42429/preview/help/billing/ ` · served HTML line 11, column 11
Observed: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

Source: ` http://127.0.0.1:42429/preview/help/billing/details/ ` · served HTML line 11, column 11
Observed: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

Source: ` http://127.0.0.1:42429/preview/start/ ` · served HTML line 11, column 11
Observed: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

### Required link missing: Keep the desktop download destination

Links / availability · High · ` critical-link-missing `
Target: ` https://downloads.example.org/pagegate-demo/app-v1.zip `

http://127.0.0.1:42429/preview/ contains 0 matching HTTP links to https://downloads.example.org/pagegate-demo/app-v1.zip; this contract requires at least 1. Only links in served HTML are counted.

Suggested fix: Restore the intended link to https://downloads.example.org/pagegate-demo/app-v1.zip on this page, or update the explicit contract if the navigation requirement changed. Link presence does not test form submission, signup, or purchase completion.

Source: ` http://127.0.0.1:42429/preview/ `

### A destination returns an HTTP error

Links / availability · High · ` http-error `
Target: ` http://127.0.0.1:42429/preview/assets/hero-old.svg `

http://127.0.0.1:42429/preview/assets/hero-old.svg returned HTTP 404.

Suggested fix: Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.

Source: ` http://127.0.0.1:42429/preview/ ` · served HTML line 27, column 11
Observed: ` src `
```html
<img  src="/preview/assets/hero-old.svg">
```

### A destination returns an HTTP error

Links / availability · High · ` http-error `
Target: ` http://127.0.0.1:42429/preview/singup/ `

http://127.0.0.1:42429/preview/singup/ returned HTTP 404.

Suggested fix: Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.

Source: ` http://127.0.0.1:42429/preview/ ` · served HTML line 25, column 20
Observed: ` Start free `
```html
<a class="cta" href="/preview/singup/">Start free</a>
```

### A destination returns an HTTP error

Links / availability · High · ` http-error `
Target: ` http://127.0.0.1:42429/preview/support/ `

http://127.0.0.1:42429/preview/support/ returned HTTP 404.

Suggested fix: Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.

Source: ` http://127.0.0.1:42429/preview/ ` · served HTML line 31, column 8
Observed: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

Source: ` http://127.0.0.1:42429/preview/about/ ` · served HTML line 26, column 8
Observed: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

Source: ` http://127.0.0.1:42429/preview/guides/setup/ ` · served HTML line 26, column 8
Observed: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

Source: ` http://127.0.0.1:42429/preview/help/ ` · served HTML line 28, column 8
Observed: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

Source: ` http://127.0.0.1:42429/preview/help/billing/ ` · served HTML line 26, column 8
Observed: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

Source: ` http://127.0.0.1:42429/preview/help/billing/details/ ` · served HTML line 26, column 8
Observed: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

Source: ` http://127.0.0.1:42429/preview/start/ ` · served HTML line 26, column 8
Observed: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

### A linked section is missing from the served HTML

Links / availability · High · ` missing-anchor `
Target: ` http://127.0.0.1:42429/preview/help/#billing `

The page was fully read, but no element with id or legacy anchor name "billing" was found. JavaScript-created targets are outside this HTTP scan.

Suggested fix: Restore the matching id/name or update the referring fragment. If JavaScript creates the target, verify that behavior in a real browser before treating this finding as a release blocker.

Source: ` http://127.0.0.1:42429/preview/ ` · served HTML line 28, column 8
Observed: ` Billing questions `
```html
<a href="/preview/help/#billing">Billing questions</a>
```

### A previously known page is missing

Links / availability · High · ` missing-route `
Target: ` http://127.0.0.1:42429/preview/pricing/ `

http://127.0.0.1:42429/preview/pricing/ returned HTTP 404. This route was explicitly included for rechecking, even if navigation no longer links to it.

Suggested fix: Restore this page or add a redirect to the intended replacement. Removing its navigation link does not repair existing bookmarks or search results.

Source: ` http://127.0.0.1:42429/preview/pricing/ `

### Repair an unusable canonical URL

Search / SEO · High · ` seo-canonical-invalid `
Target: ` http://127.0.0.1:42429/preview/help/ `

A canonical declaration has an empty, malformed, credential-bearing, or non-HTTP(S) URL.

Suggested fix: Set the intended public HTTP(S) URL without embedded credentials. Confirm that it represents the same content, then inspect the declared page.

Source: ` http://127.0.0.1:42429/preview/help/ ` · served HTML line 8, column 25
Observed: ` javascript:alert(1) `
```html
<link rel="canonical" href="javascript:alert(1)">
```

Related pages:
- ` http://127.0.0.1:42429/preview/help/ `

Official guidance: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls

### Confirm that this page should be excluded from Google Search

Search / SEO · High · ` seo-noindex `
Target: ` http://127.0.0.1:42429/preview/about/ `

The response contains a general or Googlebot noindex rule. If Google can crawl the page, that rule asks it not to show this page in web search. This may be intentional for a preview, private, or utility page.

Suggested fix: If this page should appear in search, remove the relevant noindex or none directive from the recorded meta tag or HTTP header, then recheck. Keep it when exclusion is intentional. Use Search Console to verify actual indexing; this scan does not read Google’s index.

Source: ` http://127.0.0.1:42429/preview/about/ `
Observed: ` noindex `
```html
X-Robots-Tag: noindex
```

Related pages:
- ` http://127.0.0.1:42429/preview/about/ `

Official guidance: https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag

### Describe meaningful images for people who cannot see them

Accessibility · Medium · ` seo-image-alt-missing `
Target: ` http://127.0.0.1:42429/preview/ `

1 image have no alt attribute or recorded ARIA text alternative. An intentionally empty alt is not treated as a missing description.

Suggested fix: For each meaningful image, write a concise alt describing its purpose in this page. For purely decorative images, use alt="". Do not fill decorative images with keywords.

Source: ` http://127.0.0.1:42429/preview/ ` · served HTML line 27, column 5
Observed: ` /preview/assets/hero-old.svg `
```html
<img  src="/preview/assets/hero-old.svg">
```

Related pages:
- ` http://127.0.0.1:42429/preview/ `

Official guidance: https://www.w3.org/WAI/tutorials/images/decision-tree/

### Repair invalid JSON in structured data

Search / SEO · Medium · ` seo-structured-data-invalid `
Target: ` http://127.0.0.1:42429/preview/help/ `

1 JSON-LD script could not be parsed as JSON. This check tests JSON syntax only, not schema requirements or rich-result eligibility.

Suggested fix: Correct the JSON syntax in the recorded script, such as quotation marks, commas, or missing brackets. Then use Google’s Rich Results Test for type-specific requirements and check the marked-up facts against the visible page.

Source: ` http://127.0.0.1:42429/preview/help/ ` · served HTML line 9, column 11
Observed: ` {"@type":"FAQPage", invalid} `
```html
<script type="application/ld+json">{"@type":"FAQPage", invalid}</script>
```

Related pages:
- ` http://127.0.0.1:42429/preview/help/ `

Official guidance: https://developers.google.com/search/docs/appearance/structured-data/sd-policies

### Distinguish this page’s title from other pages

Search / SEO · Medium · ` seo-title-duplicate `
Target: ` http://127.0.0.1:42429/preview/help/ `

2 distinct checked pages use the same title after normalizing whitespace and letter case: "Northstar". This comparison covers only fully read pages in this scan.

Suggested fix: If these pages have different purposes, give each a title that describes its own content. If they are intentional copies, review their canonical settings. Repeated metadata alone does not prove a search ranking penalty.

Source: ` http://127.0.0.1:42429/preview/help/ ` · served HTML line 5, column 3
Observed: ` Northstar `
```html
<title>Northstar</title>
```

Source: ` http://127.0.0.1:42429/preview/start/ ` · served HTML line 5, column 3
Observed: ` Northstar `
```html
<title>Northstar</title>
```

Related pages:
- ` http://127.0.0.1:42429/preview/help/ `
- ` http://127.0.0.1:42429/preview/start/ `

Official guidance: https://developers.google.com/search/docs/appearance/title-link

### Distinguish this page’s title from other pages

Search / SEO · Medium · ` seo-title-duplicate `
Target: ` http://127.0.0.1:42429/preview/start/ `

2 distinct checked pages use the same title after normalizing whitespace and letter case: "Northstar". This comparison covers only fully read pages in this scan.

Suggested fix: If these pages have different purposes, give each a title that describes its own content. If they are intentional copies, review their canonical settings. Repeated metadata alone does not prove a search ranking penalty.

Source: ` http://127.0.0.1:42429/preview/help/ ` · served HTML line 5, column 3
Observed: ` Northstar `
```html
<title>Northstar</title>
```

Source: ` http://127.0.0.1:42429/preview/start/ ` · served HTML line 5, column 3
Observed: ` Northstar `
```html
<title>Northstar</title>
```

Related pages:
- ` http://127.0.0.1:42429/preview/help/ `
- ` http://127.0.0.1:42429/preview/start/ `

Official guidance: https://developers.google.com/search/docs/appearance/title-link

### Write a useful search description

Search / SEO · Medium · ` seo-description-missing `
Target: ` http://127.0.0.1:42429/preview/ `

No non-empty meta description was found in the served HTML head. Google can still build a snippet from page content; a missing description does not prove a ranking penalty.

Suggested fix: Add a short, page-specific summary explaining what visitors will find. Start with important landing pages. Google may show different text depending on the search, so do not treat a fixed character count as a pass/fail rule.

Source: ` http://127.0.0.1:42429/preview/ ` · served HTML line 3, column 1
Observed: ` head `
```html
<head>
  <meta charset="utf-8">
  <title>Northstar — team scheduling</title>


  <link rel="canonical" href="http://127.0.0.1:42429/preview/">

  <link rel="stylesheet" href="/preview/assets/site.css">
  <script src="/preview/assets/app.js" defer></script>
</head>
```

Related pages:
- ` http://127.0.0.1:42429/preview/ `

Official guidance: https://developers.google.com/search/docs/appearance/snippet

### Check the mobile viewport setting

Usability · Low · ` seo-viewport-missing `
Target: ` http://127.0.0.1:42429/preview/ `

No non-empty viewport meta setting was found. This is a markup check, not a rendered mobile layout test.

Suggested fix: For a responsive page, consider <meta name="viewport" content="width=device-width, initial-scale=1"> and verify the actual layout on a narrow screen.

Source: ` http://127.0.0.1:42429/preview/ ` · served HTML line 3, column 1
Observed: ` head `
```html
<head>
  <meta charset="utf-8">
  <title>Northstar — team scheduling</title>


  <link rel="canonical" href="http://127.0.0.1:42429/preview/">

  <link rel="stylesheet" href="/preview/assets/site.css">
  <script src="/preview/assets/app.js" defer></script>
</head>
```

Related pages:
- ` http://127.0.0.1:42429/preview/ `

Official guidance: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/viewport


## Still present (1)

### A destination returns an HTTP error

Links / availability · High · ` http-error `
Target: ` http://127.0.0.1:42429/preview/legal/ `

http://127.0.0.1:42429/preview/legal/ returned HTTP 404.

Suggested fix: Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.

Source: ` http://127.0.0.1:42429/preview/ ` · served HTML line 32, column 8
Observed: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```

Source: ` http://127.0.0.1:42429/preview/about/ ` · served HTML line 27, column 8
Observed: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```

Source: ` http://127.0.0.1:42429/preview/guides/setup/ ` · served HTML line 27, column 8
Observed: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```

Source: ` http://127.0.0.1:42429/preview/help/ ` · served HTML line 29, column 8
Observed: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```

Source: ` http://127.0.0.1:42429/preview/help/billing/ ` · served HTML line 27, column 8
Observed: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```

Source: ` http://127.0.0.1:42429/preview/help/billing/details/ ` · served HTML line 27, column 8
Observed: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```

Source: ` http://127.0.0.1:42429/preview/start/ ` · served HTML line 27, column 8
Observed: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```


## Confirmed resolved (1)

### A destination returns an HTTP error

Links / availability · High · ` http-error `
Target: ` http://127.0.0.1:42429/live/assets/logo-retired.svg `

http://127.0.0.1:42429/live/assets/logo-retired.svg returned HTTP 404.

Suggested fix: Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.

Source: ` http://127.0.0.1:42429/live/ ` · served HTML line 15, column 43
Observed: ` Northstar `
```html
<img alt="Northstar" src="/live/assets/logo-retired.svg">
```


## Not rechecked (0)

None in this category.
