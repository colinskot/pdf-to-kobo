// Builds dist/artifact.html: the same page as public/index.html, made self-contained
// for a claude.ai artifact. There is no server there, so it downloads instead of sending,
// through the artifact "downloads" capability.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const root = new URL('..', import.meta.url);
let s = readFileSync(new URL('public/index.html', root), 'utf8');
const engine = readFileSync(new URL('public/engine.js', root), 'utf8');
const swap = (a, b) => { if (!s.includes(a)) throw new Error('Missing: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
swap(/<script>\/\* E-readers go straight[\s\S]*?<\/script>\n/.exec(s)[0], '');
swap('<title>PDF to e-reader</title>', '<title>PDF to Kobo</title>\n<meta name="claude:search" content="A converter that turns a PDF into a reflowable ebook for a Kobo or Kindle. You drop the PDF onto a realistic drawn e-reader sitting in soft window light, page through the converted book on its screen, and download a Kobo EPUB, EPUB or Kindle MOBI file. Also known as a PDF to EPUB or PDF to MOBI converter.">');
swap('<script src="/engine.js"></script>', '<script>\n' + engine + '\n</script>');
swap("fetch('/api/config').then(r=>r.ok?r.json():null).then(c=>{S.api=c;render()}).catch(()=>{});\nfetch('https://api.ipify.org?format=json').then(r=>r.json()).then(j=>S.ip4=j.ip).catch(()=>{});",
  "const dlP=(window.claude&&typeof window.claude.use==='function'?window.claude.use('downloads'):Promise.resolve(null)).catch(()=>null);");
swap("function saveFile(out){const a=document.createElement('a');a.href=URL.createObjectURL(out.blob);a.download=out.filename;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},4000)}",
  "async function saveFile(out){const d=await dlP;if(!d)throw new Error('Open this page on claude.ai to download.');await d.save({filename:out.filename,data:out.blob})}");
s = s.replaceAll('saveFile(await make())', 'await saveFile(await make())');
swap("busyBtn();showErr('Couldn’t make the file.')}", "busyBtn();showErr(e&&/claude\\.ai/.test(e.message)?e.message:'Couldn’t save the file.')}");
swap('<p class="fine" id="fine">Converted in your browser. Sent books delete after a day.</p>', '<p class="fine" id="fine">Converted in your browser. Nothing is uploaded. Copy the file to your e-reader over USB.</p>');
mkdirSync(new URL('dist/', root), { recursive: true });
writeFileSync(new URL('dist/artifact.html', root), s);
console.log('dist/artifact.html', s.length, 'bytes');
