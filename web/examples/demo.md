# PageGate release check

**7 new problems need attention.**

Current site: ` http://127.0.0.1:32839/preview/ `
Checked: ` 2026-12-01T21:39:38.381Z `
8 page records · 13 destination checks · chosen scope completed

Scope: HTTP responses and served HTML. JavaScript execution, logins, forms, and completed purchases are not tested.

Baseline: ` http://127.0.0.1:32839/live/ `
Baseline coverage: complete; current coverage: complete.

Baseline coverage note: ` External destinations were listed but not checked. `
Baseline coverage note: ` Checks use server-delivered HTML and HTTP responses. JavaScript is not executed. `
Current coverage note: ` External destinations were listed but not checked. `
Current coverage note: ` Checks use server-delivered HTML and HTTP responses. JavaScript is not executed. `

## New problems (7)

### An asset URL returns an HTML page

Rule: ` asset-type-mismatch ` · Severity: ` error `
Target: ` http://127.0.0.1:32839/preview/assets/app.js `

A reference requesting script received text/html with HTTP 200. A successful status alone does not prove the asset loaded.

Suggested fix: Correct the asset path or server rewrite rule. Serve the image, JavaScript, or CSS file with the appropriate content type instead of an HTML fallback page.

Source: ` http://127.0.0.1:32839/preview/ ` · served HTML line 7, column 11
Text: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

Source: ` http://127.0.0.1:32839/preview/about/ ` · served HTML line 7, column 11
Text: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

Source: ` http://127.0.0.1:32839/preview/help/ ` · served HTML line 7, column 11
Text: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

Source: ` http://127.0.0.1:32839/preview/start/ ` · served HTML line 7, column 11
Text: ` src `
```html
<script src="/preview/assets/app.js" defer></script>
```

### Required link missing: Keep the desktop download destination

Rule: ` critical-link-missing ` · Severity: ` error `
Target: ` https://downloads.example.org/pagegate-demo/app-v1.zip `

http://127.0.0.1:32839/preview/ contains 0 matching HTTP links to https://downloads.example.org/pagegate-demo/app-v1.zip; this contract requires at least 1. Only links in served HTML are counted.

Suggested fix: Restore the intended link to https://downloads.example.org/pagegate-demo/app-v1.zip on this page, or update the explicit contract if the navigation requirement changed. Link presence does not test form submission, signup, or purchase completion.

Source: ` http://127.0.0.1:32839/preview/ `

### A destination returns an HTTP error

Rule: ` http-error ` · Severity: ` error `
Target: ` http://127.0.0.1:32839/preview/assets/hero-old.svg `

http://127.0.0.1:32839/preview/assets/hero-old.svg returned HTTP 404.

Suggested fix: Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.

Source: ` http://127.0.0.1:32839/preview/ ` · served HTML line 23, column 30
Text: ` Team schedule `
```html
<img alt="Team schedule" src="/preview/assets/hero-old.svg">
```

### A destination returns an HTTP error

Rule: ` http-error ` · Severity: ` error `
Target: ` http://127.0.0.1:32839/preview/singup/ `

http://127.0.0.1:32839/preview/singup/ returned HTTP 404.

Suggested fix: Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.

Source: ` http://127.0.0.1:32839/preview/ ` · served HTML line 21, column 20
Text: ` Start free `
```html
<a class="cta" href="/preview/singup/">Start free</a>
```

### A destination returns an HTTP error

Rule: ` http-error ` · Severity: ` error `
Target: ` http://127.0.0.1:32839/preview/support/ `

http://127.0.0.1:32839/preview/support/ returned HTTP 404.

Suggested fix: Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.

Source: ` http://127.0.0.1:32839/preview/ ` · served HTML line 27, column 8
Text: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

Source: ` http://127.0.0.1:32839/preview/about/ ` · served HTML line 22, column 8
Text: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

Source: ` http://127.0.0.1:32839/preview/help/ ` · served HTML line 24, column 8
Text: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

Source: ` http://127.0.0.1:32839/preview/start/ ` · served HTML line 22, column 8
Text: ` Contact support `
```html
<a href="/preview/support/">Contact support</a>
```

### A linked section is missing from the served HTML

Rule: ` missing-anchor ` · Severity: ` error `
Target: ` http://127.0.0.1:32839/preview/help/#billing `

The page was fully read, but no element with id or legacy anchor name "billing" was found. JavaScript-created targets are outside this HTTP scan.

Suggested fix: Restore the matching id/name or update the referring fragment. If JavaScript creates the target, verify that behavior in a real browser before treating this finding as a release blocker.

Source: ` http://127.0.0.1:32839/preview/ ` · served HTML line 24, column 8
Text: ` Billing questions `
```html
<a href="/preview/help/#billing">Billing questions</a>
```

### A previously known page is missing

Rule: ` missing-route ` · Severity: ` error `
Target: ` http://127.0.0.1:32839/preview/pricing/ `

http://127.0.0.1:32839/preview/pricing/ returned HTTP 404. This route was explicitly included for rechecking, even if navigation no longer links to it.

Suggested fix: Restore this page or add a redirect to the intended replacement. Removing its navigation link does not repair existing bookmarks or search results.

Source: ` http://127.0.0.1:32839/preview/pricing/ `


## Still present (1)

### A destination returns an HTTP error

Rule: ` http-error ` · Severity: ` error `
Target: ` http://127.0.0.1:32839/preview/legal/ `

http://127.0.0.1:32839/preview/legal/ returned HTTP 404.

Suggested fix: Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.

Source: ` http://127.0.0.1:32839/preview/ ` · served HTML line 28, column 8
Text: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```

Source: ` http://127.0.0.1:32839/preview/about/ ` · served HTML line 23, column 8
Text: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```

Source: ` http://127.0.0.1:32839/preview/help/ ` · served HTML line 25, column 8
Text: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```

Source: ` http://127.0.0.1:32839/preview/start/ ` · served HTML line 23, column 8
Text: ` Legal notice `
```html
<a href="/preview/legal/">Legal notice</a>
```


## Confirmed resolved (1)

### A destination returns an HTTP error

Rule: ` http-error ` · Severity: ` error `
Target: ` http://127.0.0.1:32839/live/assets/logo-retired.svg `

http://127.0.0.1:32839/live/assets/logo-retired.svg returned HTTP 404.

Suggested fix: Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.

Source: ` http://127.0.0.1:32839/live/ ` · served HTML line 11, column 43
Text: ` Northstar `
```html
<img alt="Northstar" src="/live/assets/logo-retired.svg">
```


## Not rechecked (0)

None in this category.
