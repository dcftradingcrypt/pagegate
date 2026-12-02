import http from 'node:http';
export async function startFixture({port=0}={}) {
  const hits=new Map();
  const server=http.createServer((req,res)=>{
    const pathname=new URL(req.url,'http://fixture.test').pathname;
    hits.set(pathname,(hits.get(pathname)||0)+1);
    const send=(status,type,body,headers={})=>{res.writeHead(status,{'Content-Type':type,...headers});res.end(body);};
    const origin=`http://${req.headers.host}`;
    if(pathname==='/robots.txt')return send(200,'text/plain',`User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`);
    if(pathname==='/sitemap.xml')return send(200,'application/xml',`<?xml version="1.0"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${origin}/live/sitemap.xml</loc></sitemap><sitemap><loc>${origin}/preview/sitemap.xml</loc></sitemap></sitemapindex>`);
    if(pathname==='/')return send(200,'text/html','<!doctype html><title>PageGate fixture server</title><a href="/live/">Production</a><a href="/preview/">Preview</a>');
    const isPreview=pathname.startsWith('/preview/'),base=isPreview?'/preview/':'/live/';
    if(!pathname.startsWith(base))return send(404,'text/plain','Not found');
    const route=pathname.slice(base.length);
    if(route==='sitemap.xml')return send(200,'application/xml',`<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['','about/','guides/setup/'].map(page=>`<url><loc>${origin}${base}${page}</loc></url>`).join('')}</urlset>`);
    if(route==='assets/site.css')return send(200,'text/css','body{font-family:system-ui}');
    if(route==='assets/logo.svg'||route==='assets/hero.svg')return send(200,'image/svg+xml','<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="#314cbb"/></svg>');
    if(route==='assets/app.js')return isPreview?send(200,'text/html','<!doctype html><title>Fallback HTML</title>Missing JavaScript routed to HTML'):send(200,'text/javascript','console.log("fixture");');
    if(route==='pricing/'&&isPreview)return send(404,'text/html','<!doctype html><title>Page removed</title><h1>Not found</h1>');
    if(!['','help/','help/billing/','help/billing/details/','guides/setup/','pricing/','about/','start/'].includes(route))return send(404,'text/html','<!doctype html><title>404</title><h1>Not found</h1>');
    const title=isPreview&&['help/','start/'].includes(route)?'Northstar':({'':'Northstar — team scheduling','help/':'Help — Northstar','help/billing/':'Billing guide — Northstar','help/billing/details/':'Payment details — Northstar','guides/setup/':'Workspace setup guide — Northstar','pricing/':'Pricing — Northstar','about/':'About Northstar','start/':'Start a workspace — Northstar'})[route];
    const description=({'':'Plan and share team shifts with Northstar. See scheduling tools and start a workspace.','help/':'Find answers about Northstar billing, subscriptions, and team scheduling.','help/billing/':'Read how billing works for your Northstar workspace.','help/billing/details/':'Find the payment details and invoice settings for your workspace.','guides/setup/':'Set up your first workspace, import a team, and build its schedule.','pricing/':'Compare Northstar scheduling plans and choose a plan for your team.','about/':'Learn about the team behind Northstar and how to contact us.','start/':'Create a Northstar workspace and invite your scheduling team.'})[route];
    const canonical=`http://${req.headers.host}${base}${route}`;
    const content=route===''?`<h1>One place for every shift.</h1>\n    <p>Local HTTP test fixture; intentionally broken preview.</p>\n    <a class="cta" href="${base}${isPreview?'singup/':'start/'}">Start free</a>\n    <a href="https://downloads.example.org/pagegate-demo/app-${isPreview?'v2':'v1'}.zip">Download desktop app</a>\n    <img ${isPreview?'':'alt="Team schedule"'} src="${base}assets/${isPreview?'hero-old.svg':'hero.svg'}">\n    <a href="${base}help/#billing">Billing questions</a>`:route==='help/'?`<h1>Help center</h1>\n    <h2 id="${isPreview?'payments':'billing'}">Billing</h2>\n    <p>How to manage your subscription.</p><a href="${base}help/billing/">Billing guide</a>`:route==='help/billing/'?`<h1>Billing guide</h1><a href="${base}help/billing/details/">Payment details</a>`:route==='pricing/'?'<h1>Pricing</h1><p>Free to try.</p>':`<h1>${title}</h1>`;
    const html=`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${title}</title>
  ${isPreview&&route===''?'':`<meta name="description" content="${description}">`}
  ${isPreview&&route===''?'':'<meta name="viewport" content="width=device-width, initial-scale=1">'}
  <link rel="canonical" href="${isPreview&&route==='help/'?'javascript:alert(1)':canonical}">
  ${isPreview&&route==='help/'?'<script type="application/ld+json">{"@type":"FAQPage", invalid}</script>':''}
  <link rel="stylesheet" href="${base}assets/site.css">
  <script src="${base}assets/app.js" defer></script>
</head>
<body>
  <header>
    <a href="${base}"><img alt="Northstar" src="${base}assets/${!isPreview&&route===''?'logo-retired.svg':'logo.svg'}"></a>
    <nav>
      ${isPreview?'':'<a href="'+base+'pricing/">Pricing</a>'}
      <a href="${base}help/">Help</a>
      <a href="${base}about/">About</a>
    </nav>
  </header>
  <main>
    ${content}
  </main>
  <footer>
    <a href="${base}${isPreview?'support/':'help/'}">Contact support</a>
    <a href="${base}legal/">Legal notice</a>
  </footer>
</body>
</html>`;
    send(200,'text/html; charset=utf-8',html.replace(/^ +$/gm,''),isPreview&&route==='about/'?{'X-Robots-Tag':'noindex'}:{});
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  return {url:`http://127.0.0.1:${server.address().port}/`,hits,close:()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();})};
}
