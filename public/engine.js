/* Conversion engine: PDF -> structured text -> EPUB / Kobo EPUB / Kindle MOBI.
   Runs entirely in the browser. Needs pdf.js and JSZip loaded first. */
(function(){
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LIG={'\uFB00':'ff','\uFB01':'fi','\uFB02':'fl','\uFB03':'ffi','\uFB04':'ffl','\uFB05':'st','\uFB06':'st'};
const clean=t=>t.replace(/[\uFB00-\uFB06]/g,c=>LIG[c]).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/\s+/g,' ').trim();
/* ---------- PDF parsing ---------- */
function libsOk(){return !!(window.pdfjsLib&&window.JSZip)}
/* Parse PDFs on a real worker thread, so the page stays smooth. The worker is the file next to pdf.js's own
   script: resolved as a relative URL, so the path above it (cdnjs keeps it in a folder that is itself named
   pdf.js) can't be mistaken for the file. pdf.js wraps a cross-origin worker itself, and falls back to the
   page thread if workers are blocked. */
function workerUrl(src){const u=new URL(src,location.href),m=/\/pdf(\.min)?\.js$/.exec(u.pathname);
  return m?new URL(m[1]?'pdf.worker.min.js':'pdf.worker.js',u).href:null}
function useWorker(){const o=pdfjsLib.GlobalWorkerOptions;if(o.workerSrc)return;
  const t=[...document.scripts].find(s=>s.src&&workerUrl(s.src));
  o.workerSrc=t?workerUrl(t.src):'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'}
async function snap(page,width){
  const v1=page.getViewport({scale:1});
  const vp=page.getViewport({scale:width/v1.width});
  const c=document.createElement('canvas');c.width=Math.round(vp.width);c.height=Math.round(vp.height);
  const ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
  await page.render({canvasContext:ctx,viewport:vp}).promise;
  const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',0.82));
  const w=c.width,h=c.height;c.width=c.height=0;   // hand the pixels back now: Safari caps the total canvas memory a page may hold
  if(!blob)throw new Error('Canvas export failed');
  return {blob,url:URL.createObjectURL(blob),w,h};
}
/* A picture of a page is a nice-to-have (cover, image pages): if the browser can't draw it, go on without. */
async function trySnap(page,width){try{return await snap(page,width)}catch(e){console.warn('Page picture skipped:',e);return null}}
function toLines(items,vp){
  const out=[];let L=null;
  for(const it of items){
    if(typeof it.str!=='string') continue;
    const s=it.str;
    if(!s.trim()){if(L&&s)L.sp=true;continue}
    const tr=it.transform;
    const [x,y]=vp.convertToViewportPoint(tr[4],tr[5]);
    const sz=Math.hypot(tr[2],tr[3])||it.height||10;
    const ref=L?Math.max(sz,L.s):sz;
    const nl=!L||Math.abs(y-L.y)>ref*0.6||x<L.x1-ref*1.5||x>L.x1+ref*10;
    if(nl){L={t:'',x0:x,x1:x,y,s:sz,n:0,sp:false};out.push(L)}
    else if(L.sp||x-L.x1>sz*0.12){if(!/\s$/.test(L.t)&&!/^\s/.test(s))L.t+=' '}
    L.sp=!!it.hasEOL;
    L.t+=s;L.x1=Math.max(L.x1,x+(it.width||0));
    L.s=(L.s*L.n+sz*s.length)/(L.n+s.length);L.n+=s.length;
  }
  for(const l of out){l.t=clean(l.t)}
  return out.filter(l=>l.t);
}
/* The PDF's own bookmarks, when it has them: the author's (or the converter's) list of chapters, which
   beats anything guessed from type sizes. Each entry gives a title, a page number and, when the bookmark
   points partway down a page, how far down. A lone top entry that only holds the list (the book's title
   over its chapters) is looked through. Fewer than two entries on two pages is no list of chapters. */
async function outline(pdf){
  let items;try{items=await pdf.getOutline()}catch(e){return null}
  if(!items||!items.length)return null;
  while(items.length===1&&items[0].items&&items[0].items.length>=2)items=items[0].items;
  const out=[];
  for(const it of items){
    try{
      let d=it.dest;if(typeof d==='string')d=await pdf.getDestination(d);
      if(!Array.isArray(d)||d[0]==null)continue;
      const n=(typeof d[0]==='number'?d[0]:await pdf.getPageIndex(d[0]))+1;
      const kind=d[1]&&d[1].name;
      const top=kind==='XYZ'&&typeof d[3]==='number'?d[3]:(kind==='FitH'||kind==='FitBH')&&typeof d[2]==='number'?d[2]:null;
      const t=clean(String(it.title||''));
      if(t&&n>=1&&n<=pdf.numPages)out.push({t,n,top,y:null});
    }catch(e){}
  }
  return out.length>=2&&new Set(out.map(e=>e.n)).size>=2?out:null;
}
async function parse(f,onp){
  let data;
  try{data=new Uint8Array(await f.file.arrayBuffer())}catch(e){const x=new Error('The browser could not open the file: '+(e&&e.message||e));x.name='FileReadError';throw x}
  useWorker();
  const pdf=await pdfjsLib.getDocument({data,isEvalSupported:false,useSystemFonts:true}).promise;
  let info={};try{info=(await pdf.getMetadata()).info||{}}catch(e){}
  const marks=await outline(pdf);
  const pages=[];let cover=null,sample=null,tried=false,bad=0,lastErr=null;
  for(let i=1;i<=pdf.numPages;i++){
    let pg=null;
    try{
      pg=await pdf.getPage(i);const vp=pg.getViewport({scale:1});
      const tc=await pg.getTextContent();
      const lines=toLines(tc.items,vp);
      const chars=lines.reduce((a,l)=>a+l.t.length,0);
      const P={n:i,w:vp.width,h:vp.height,lines,img:null,chars};
      if(marks)for(const m of marks)if(m.n===i&&m.top!=null)m.y=vp.convertToViewportPoint(0,m.top)[1];
      if(i===1) cover=await trySnap(pg,1264);
      if(chars<40) P.img=i===1?cover:await trySnap(pg,1264);
      if(!tried&&chars>=600){tried=true;sample=i===1?cover:await trySnap(pg,1000)}
      pages.push(P);
    }catch(e){
      // One unreadable page shouldn't sink the whole book: leave it out and carry on.
      console.warn('Page '+i+' skipped:',e);bad++;lastErr=e;
    }
    try{pg&&pg.cleanup()}catch(e){}
    onp(i,pdf.numPages);
    await new Promise(r=>setTimeout(r,0));
    if(f.cancel){await pdf.destroy();const e=new Error('cancel');e.name='Cancel';throw e}
  }
  if(!pages.length){await pdf.destroy();throw lastErr||new Error('No readable pages')}
  await pdf.destroy();
  let title=clean(String(info.Title||'')).replace(/^Microsoft (Word|PowerPoint) - /i,'').replace(/\.(docx?|pptx?|pdf)$/i,'');
  const base=f.file.name.replace(/\.pdf$/i,'').replace(/[_]+/g,' ').trim()||'Untitled';
  if(!title||title.length<2||/^untitled$/i.test(title)) title=base;
  const lang=/^[a-z]{2,3}(-[a-z0-9]{1,8})*$/i.test(String(info.Language||''))?String(info.Language):'en';
  return {title,author:clean(String(info.Author||'')),lang,pages,outline:marks,cover,sample:sample||cover,n:pdf.numPages,skipped:bad,scanned:pages.filter(p=>p.chars<40).length>pages.length*0.8};
}

/* ---------- structure: lines -> paragraphs & headings ---------- */
const keyOf=t=>t.toLowerCase().replace(/\d+/g,'#').replace(/\s+/g,' ').trim();
const isPageNo=t=>t.length<16&&/^(page\s*)?(\d+|[ivxlc]{1,7})(\s*(of|\/)\s*\d+)?$/i.test(t);
const pct=(a,p)=>{if(!a.length)return 0;const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.floor(p*(s.length-1)))]};
function structure(doc,o){
  const pages=doc.pages,N=pages.length;
  const hist=new Map();
  for(const p of pages) for(const l of p.lines){const k=Math.round(l.s*2)/2;hist.set(k,(hist.get(k)||0)+l.t.length)}
  const body=[...hist].sort((a,b)=>b[1]-a[1])[0]?.[0]||10;
  const margin=(p,l)=>l.y<p.h*0.1||l.y>p.h*0.92;
  const drop=new Set();
  if(o.clean){
    const cnt=new Map();
    pages.forEach((p,pi)=>p.lines.forEach(l=>{if(margin(p,l)){const k=keyOf(l.t);if(!cnt.has(k))cnt.set(k,new Set());cnt.get(k).add(pi)}}));
    for(const p of pages) for(const l of p.lines) if(margin(p,l)&&(isPageNo(l.t)||(N>=3&&cnt.get(keyOf(l.t)).size>=Math.max(3,N*0.25)))) drop.add(l);
  }
  const isBody=l=>Math.abs(l.s-body)<=body*0.15;
  // typical line gap
  const gaps=[];
  for(const p of pages){const b=p.lines.filter(isBody);for(let i=1;i<b.length;i++){const d=b[i].y-b[i-1].y;if(d>body*0.5&&d<body*3)gaps.push(d)}}
  const gap=pct(gaps,0.5)||body*1.25;
  // Where each bookmark lands: the first line at or below the spot it points to, else the next page's first.
  const starts=new Map();
  for(const m of doc.outline||[]){
    for(const p of pages){
      if(p.n<m.n)continue;
      const at=p.img?p:p.lines.find(l=>!drop.has(l)&&(p.n>m.n||m.y==null||l.y>=m.y-2));
      if(at){if(!starts.has(at))starts.set(at,m.t);break}
    }
  }
  let front=null;const blocks=[];let cur=null,prev=null;const wpl=[];let byGap=0,byIndent=0;
  pages.forEach((p,pi)=>{
    if(p.img&&o.cover&&p.img===doc.cover){if(starts.has(p))front=starts.get(p);return}   // page 1 is already the cover: don't repeat it
    if(p.img&&o.images){blocks.push({k:'img',img:p.img,pi,ch:starts.get(p)});cur=null;prev=null;return}
    const ls=p.lines.filter(l=>!drop.has(l));
    const bl=ls.filter(isBody);
    const col=l=>{const same=ls.filter(b=>Math.abs(b.s-l.s)<=l.s*0.12);const near=same.filter(b=>Math.abs(b.x0-l.x0)<p.w*0.15);if(near.length<3)return{left:l.x0,right:Math.max(l.x1,pct((bl.length?bl:same).map(b=>b.x1),0.9)),hang:false};const left=pct(near.map(b=>b.x0),0.1);return{left,right:pct(near.map(b=>b.x1),0.9),hang:near.filter(b=>b.x0>left+body*0.8).length>near.length*0.35}};
    ls.forEach((l,li)=>{
      const ch=starts.get(l);
      let lvl=l.s>=body*1.6?1:l.s>=body*1.18?2:0;
      // A chapter heading in the text's own size: "CHAPTER ONE" or "Prologue" on a line of its own,
      // at the top of a page or set off by space above and below.
      if(!lvl&&chapterLike(l.t)){
        const nx=ls[li+1],above=li===0||l.y-ls[li-1].y>gap*1.8,below=!nx||nx.y-l.y>gap*1.8;
        if(above&&below)lvl=2;
      }
      if(lvl&&l.t.length<120&&l.t.split(' ').length<=16){
        const last=blocks[blocks.length-1];
        if(!ch&&last&&last.k==='h'&&last.lvl===lvl&&prev&&prev.pi===pi&&prev.h&&Math.abs(l.y-prev.y)<l.s*2) last.t+=' '+l.t;
        else blocks.push({k:'h',lvl,t:l.t,pi,ch});
        cur=null;prev={y:l.y,pi,h:true};return;
      }
      const c=col(l);
      if(isBody(l)&&l.x1>c.right-body*2) wpl.push(l.t.split(' ').length);
      let brk=!cur||!!ch;
      if(!brk){
        if(prev.pi===pi){const dy=l.y-prev.y;if(dy>gap*1.45&&dy<p.h*0.5){brk=true;byGap++}}
        if(c.hang){if(l.x0<c.left+body*0.4)brk=true}
        else if(l.x0>c.left+body*0.8&&l.x0<c.left+body*6){brk=true;byIndent++}
        if(!c.hang&&prev.x1<prev.right-body*2.5&&/[.!?:;"”’)\]]$/.test(prev.t))brk=true;
      }
      if(brk){cur={k:'p',t:l.t,pi,ch};blocks.push(cur)}
      else cur.t=join(cur.t,l.t,o.hyph);
      prev={y:l.y,pi,x0:l.x0,x1:l.x1,right:c.right,t:l.t,h:false};
    });
  });
  for(const b of blocks) if(b.k==='h'&&b.t.split(' ').length>20){b.k='p';delete b.lvl}
  const chapters=starts.size>=2?byOutline(blocks,front||doc.title):chapterize(blocks,doc.title);
  // which paragraph style the PDF itself uses: spaced only when gaps clearly outnumber indents
  const para=byGap>=5&&byGap>byIndent*2?'spaced':'indent';
  return {blocks,chapters,para,breaks:{gap:byGap,indent:byIndent},wpl:wpl.length?Math.round(pct(wpl,0.5)):0};
}
function join(a,b,hyph){
  if(a.endsWith('\u00AD'))return a.slice(0,-1)+b;
  if(hyph&&/[A-Za-zÀ-ɏ]-$/.test(a)&&/^[a-zß-ɏ]/.test(b))return a.slice(0,-1)+b;
  if(/\S-$/.test(a))return a+b;
  return a+' '+b;
}
/* Split the book at its headings. The biggest type often sits only on the title page ("THE HOBBIT",
   "BY J.R.R. TOLKIEN"), so the top level counts only when it recurs on at least two pages; otherwise
   both levels start chapters. A heading straight after another on the same page ("Chapter I", then
   "AN UNEXPECTED PARTY") joins the chapter it follows instead of making an empty one. */
const NUM='\\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty)(?:[- ]?(?:one|two|three|four|five|six|seven|eight|nine))?';
const CHAPTER=new RegExp('^(?:(?:chapter|part|book)\\s+(?:'+NUM+')(?:\\s*[.:\u2014\u2013-]\\s*.{0,50})?|(?:prologue|epilogue|interlude|afterword|foreword|preface)(?:\\s*[.:\u2014\u2013-]\\s*.{0,50})?)$','i');
const chapterLike=t=>t.length<=70&&CHAPTER.test(t);
/* One chapter per bookmark, named as the bookmark is; whatever comes before the first is its own part. */
function byOutline(blocks,title){
  const chs=[];let c=null;
  for(const b of blocks){
    if(b.ch||!c){c={title:b.ch||title,blocks:[]};chs.push(c)}
    c.blocks.push(b);
  }
  return chs;
}
function chapterize(blocks,title){
  const pagesAt=l=>new Set(blocks.filter(b=>b.k==='h'&&b.lvl<=l).map(b=>b.pi)).size;
  const lvl=pagesAt(1)>=2?1:pagesAt(2)>=2?2:0;
  const chs=[];let c=null,words=0;
  for(const b of blocks){
    if(lvl&&b.k==='h'&&b.lvl<=lvl){
      if(c&&c.blocks.length<4&&c.blocks.every(x=>x.k==='h'&&x.pi===b.pi)){c.blocks.push(b);c.title+=': '+b.t;continue}
      c={title:b.t,blocks:[b]};chs.push(c);words=0;continue;
    }
    if(!c||(!lvl&&words>4000&&b.k==='p')){c={title:lvl?title:`Part ${chs.length+1}`,blocks:[]};chs.push(c);words=0}
    c.blocks.push(b);if(b.t)words+=b.t.split(' ').length;
  }
  if(chs.length===1&&!lvl)chs[0].title=title;
  return chs.filter(c=>c.blocks.length);
}

/* ---------- EPUB packaging ---------- */
const sentences=t=>t.split(/(?<=[.!?]["”’)\]]?)\s+(?=\S)/);
async function buildEpub(f,o){
  const doc=f.doc,book=structure(doc,o),kepub=o.fmt==='kepub';
  const title=f.title.trim()||doc.title,author=f.author.trim(),lang=doc.lang;
  const uid='urn:uuid:'+(crypto.randomUUID?crypto.randomUUID():Date.now().toString(16)+Math.random().toString(16).slice(2));
  const z=new JSZip();
  z.file('mimetype','application/epub+zip',{compression:'STORE'});
  z.file('META-INF/container.xml','<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  const css=(o.para==='spaced'?'p{margin:0 0 .9em;text-indent:0}':'p{margin:0;text-indent:1.5em}\nh1+p,h2+p,p.first{text-indent:0}')+
    '\nh1{font-size:1.5em;margin:1em 0 .6em;line-height:1.2}\nh2{font-size:1.2em;margin:1em 0 .4em;line-height:1.25}\n.pic{text-indent:0;text-align:center;margin:1em 0}\n.pic img{max-width:100%}\n.cover{margin:0;padding:0;text-align:center;text-indent:0}\n.cover img{max-width:100%;max-height:100%}';
  z.file('OEBPS/style.css',css);
  const page=(t,body)=>`<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}">\n<head><meta charset="utf-8"/><title>${esc(t)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>${kepub?'<div id="book-columns"><div id="book-inner">':''}\n${body}\n${kepub?'</div></div>':''}</body>\n</html>`;
  const man=[],spine=[],imgs=new Map();
  let span=0;
  const kt=(t)=>{if(!kepub)return esc(t);span++;return sentences(t).map((s,i)=>`<span class="koboSpan" id="kobo.${span}.${i+1}">${esc(s)}</span>`).join(' ')};
  if(o.cover&&doc.cover){
    z.file('OEBPS/img/cover.jpg',doc.cover.blob);
    man.push('<item id="cover-img" href="img/cover.jpg" media-type="image/jpeg" properties="cover-image"/>');
    man.push('<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>');
    z.file('OEBPS/cover.xhtml',page(title,`<p class="cover">${kepub?'<span class="koboSpan" id="kobo.0.1">':''}<img src="img/cover.jpg" alt="${esc(title)}"/>${kepub?'</span>':''}</p>`));
    spine.push('<itemref idref="cover"/>');
  }
  book.chapters.forEach((ch,ci)=>{
    span=0;
    const html=ch.blocks.map(b=>{
      if(b.k==='h')return `<h${b.lvl}>${kt(b.t)}</h${b.lvl}>`;
      if(b.k==='img'){
        let name=imgs.get(b.img);if(!name){name=`img/p${imgs.size+1}.jpg`;imgs.set(b.img,name);z.file('OEBPS/'+name,b.img.blob);man.push(`<item id="im${imgs.size}" href="${name}" media-type="image/jpeg"/>`)}
        span++;return `<p class="pic">${kepub?`<span class="koboSpan" id="kobo.${span}.1">`:''}<img src="${name}" alt=""/>${kepub?'</span>':''}</p>`;
      }
      return `<p>${kt(b.t)}</p>`;
    }).join('\n');
    const fn=`c${ci+1}.xhtml`;
    z.file('OEBPS/'+fn,page(ch.title,html));
    man.push(`<item id="c${ci+1}" href="${fn}" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="c${ci+1}"/>`);
  });
  const toc=book.chapters.map((c,i)=>`<li><a href="c${i+1}.xhtml">${esc(c.title)}</a></li>`).join('');
  z.file('OEBPS/nav.xhtml',`<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${lang}" lang="${lang}"><head><meta charset="utf-8"/><title>Contents</title></head><body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${toc}</ol></nav></body></html>`);
  const nav=book.chapters.map((c,i)=>`<navPoint id="n${i+1}" playOrder="${i+1}"><navLabel><text>${esc(c.title)}</text></navLabel><content src="c${i+1}.xhtml"/></navPoint>`).join('');
  z.file('OEBPS/toc.ncx',`<?xml version="1.0" encoding="UTF-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${uid}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${esc(title)}</text></docTitle><navMap>${nav}</navMap></ncx>`);
  const modified=new Date().toISOString().replace(/\.\d+Z$/,'Z');
  z.file('OEBPS/content.opf',`<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${lang}">\n<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n<dc:identifier id="bookid">${uid}</dc:identifier>\n<dc:title>${esc(title)}</dc:title>\n${author?`<dc:creator>${esc(author)}</dc:creator>\n`:''}<dc:language>${lang}</dc:language>\n<meta property="dcterms:modified">${modified}</meta>\n${o.cover&&doc.cover?'<meta name="cover" content="cover-img"/>\n':''}</metadata>\n<manifest>\n<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>\n<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>\n<item id="css" href="style.css" media-type="text/css"/>\n${man.join('\n')}\n</manifest>\n<spine toc="ncx">\n${spine.join('\n')}\n</spine>\n</package>`);
  const blob=await z.generateAsync({type:'blob',mimeType:'application/epub+zip',compression:'DEFLATE',compressionOptions:{level:6}});
  const safe=title.replace(/[\\/:*?"<>|\u0000-\u001F]+/g,'').replace(/\s+/g,' ').trim().slice(0,120)||'book';
  return {blob,filename:safe+(kepub?'.kepub.epub':'.epub')};
}

/* ---------- Kindle MOBI (version 6) ----------
   Kindle's web browser downloads .mobi but not .epub, so Kindle gets this.
   Layout follows the format as calibre and KindleUnpack read it:
   PalmDB header, record 0 (PalmDOC + MOBI + EXTH headers), 4096-byte text
   records with a multibyte trailing entry, image records, FLIS, FCIS, EOF. */
const enc=new TextEncoder();
const LOCALE={en:9,de:7,fr:12,es:10,it:16,nl:19,pt:22,ru:25,ja:17,zh:4,sv:29,da:6,fi:11,no:20,pl:21};
function u32(v){return [(v>>>24)&255,(v>>>16)&255,(v>>>8)&255,v&255]}
function u16(v){return [(v>>>8)&255,v&255]}
function cat(parts){let n=0;for(const p of parts)n+=p.length;const out=new Uint8Array(n);let o=0;for(const p of parts){out.set(p,o);o+=p.length}return out}
const bytes=a=>Uint8Array.from(a);
async function shrinkJpeg(blob,maxBytes){
  // Older Kindles ignore images over about 127 KB inside a MOBI.
  if(blob.size<=maxBytes) return new Uint8Array(await blob.arrayBuffer());
  const bmp=await createImageBitmap(blob);
  let w=Math.min(bmp.width,1072),q=0.8,out=null;
  for(let i=0;i<8;i++){
    const h=Math.round(bmp.height*w/bmp.width),c=document.createElement('canvas');c.width=w;c.height=h;
    const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(bmp,0,0,w,h);
    out=await new Promise(r=>c.toBlob(r,'image/jpeg',q));
    if(out.size<=maxBytes)break;
    if(q>0.5)q-=0.12;else w=Math.round(w*0.8);
  }
  bmp.close&&bmp.close();
  return new Uint8Array(await out.arrayBuffer());
}
function mobiHtml(book,o,imgIndex){
  // Returns HTML bytes with filepos links filled in.
  const parts=[];const marks=[];const links=[];
  const add=s=>parts.push(enc.encode(s));
  const P0=o.para==='spaced'?'<p width="0pt" height="1em">':'<p width="1.5em" height="0pt">',PF=o.para==='spaced'?P0:'<p width="0pt" height="0pt">';
  add('<html><head><guide><reference type="toc" title="Contents" filepos=');links.push({part:parts.length,target:'toc'});add('0000000000');add(' /></guide></head><body>');
  book.chapters.forEach((ch,ci)=>{
    if(ci>0)add('<mbp:pagebreak/>');
    marks.push({id:'c'+ci,part:parts.length});add('<a></a>');
    let afterHead=true;
    for(const b of ch.blocks){
      if(b.k==='h'){add(`<h${b.lvl}>${esc(b.t)}</h${b.lvl}>`);afterHead=true;continue}
      if(b.k==='img'){const n=imgIndex.get(b.img);if(n)add(`<p width="0pt" height="0pt" align="center"><img recindex="${String(n).padStart(5,'0')}" /></p>`);continue}
      add((afterHead?PF:P0)+esc(b.t)+'</p>');afterHead=false;
    }
  });
  add('<mbp:pagebreak/>');marks.push({id:'toc',part:parts.length});add('<h2>Contents</h2>');
  book.chapters.forEach((ch,ci)=>{add('<p width="0pt" height="0.5em"><a filepos=');links.push({part:parts.length,target:'c'+ci});add('0000000000');add('>'+esc(ch.title)+'</a></p>')});
  add('</body></html>');
  // byte offsets
  const offs=[];let pos=0;for(const p of parts){offs.push(pos);pos+=p.length}
  const at=Object.fromEntries(marks.map(m=>[m.id,offs[m.part]]));
  for(const l of links)parts[l.part]=enc.encode(String(at[l.target]).padStart(10,'0'));
  return cat(parts);
}
async function buildMobi(f,o){
  const doc=f.doc,book=structure(doc,o);
  const title=(f.title.trim()||doc.title).slice(0,250),author=f.author.trim(),lang=(doc.lang||'en').split('-')[0].toLowerCase();
  // images: cover first, then pages kept as pictures
  const imgs=[],imgIndex=new Map();let coverIdx=-1;
  if(o.cover&&doc.cover){imgs.push(await shrinkJpeg(doc.cover.blob,126*1024));coverIdx=0}
  for(const ch of book.chapters)for(const b of ch.blocks)if(b.k==='img'&&!imgIndex.has(b.img)){imgs.push(await shrinkJpeg(b.img.blob,126*1024));imgIndex.set(b.img,imgs.length)}
  const text=mobiHtml(book,o,imgIndex);
  const RS=4096,textRecs=[];
  for(let off=0;off<text.length;off+=RS){
    const end=Math.min(off+RS,text.length);let ov=0;
    while(end+ov<text.length&&ov<3&&(text[end+ov]&0xC0)===0x80)ov++;
    textRecs.push(cat([text.subarray(off,end),text.subarray(end,end+ov),bytes([ov])]));
  }
  const nText=textRecs.length,firstImg=imgs.length?nText+1:0xFFFFFFFF,lastContent=nText+imgs.length;
  const flisIdx=lastContent+1,fcisIdx=lastContent+2;
  // EXTH
  const ex=[];const exRec=(type,data)=>ex.push(cat([bytes(u32(type)),bytes(u32(data.length+8)),data]));
  if(author)exRec(100,enc.encode(author));
  exRec(503,enc.encode(title));
  exRec(524,enc.encode(lang));
  exRec(204,bytes(u32(201)));
  if(coverIdx>=0){exRec(201,bytes(u32(coverIdx)));exRec(202,bytes(u32(coverIdx)));exRec(203,bytes(u32(0)))}
  const exBody=cat(ex),exLen=12+exBody.length,exPad=(4-exLen%4)%4;
  const exth=cat([enc.encode('EXTH'),bytes(u32(exLen)),bytes(u32(ex.length)),exBody,new Uint8Array(exPad)]);
  const titleBytes=enc.encode(title),fullNameOff=16+232+exth.length;
  const mh=new Uint8Array(232);const dv=new DataView(mh.buffer);
  mh.set(enc.encode('MOBI'),0);dv.setUint32(4,232);dv.setUint32(8,2);dv.setUint32(12,65001);
  dv.setUint32(16,(Math.random()*0xFFFFFFFF)>>>0);dv.setUint32(20,6);
  for(let i=24;i<64;i+=4)dv.setUint32(i,0xFFFFFFFF);           // indexes: none
  dv.setUint32(64,nText+1);                                     // first non-book record
  dv.setUint32(68,fullNameOff);dv.setUint32(72,titleBytes.length);
  dv.setUint32(76,LOCALE[lang]||0);dv.setUint32(80,0);dv.setUint32(84,0);
  dv.setUint32(88,6);dv.setUint32(92,firstImg);
  dv.setUint32(96,0);dv.setUint32(100,0);dv.setUint32(104,0);dv.setUint32(108,0);
  dv.setUint32(112,0x50);                                       // EXTH present
  dv.setUint32(148,0xFFFFFFFF);dv.setUint32(152,0xFFFFFFFF);dv.setUint32(156,0);dv.setUint32(160,0);dv.setUint32(164,0);
  dv.setUint16(176,1);dv.setUint16(178,lastContent);dv.setUint32(180,1);
  dv.setUint32(184,fcisIdx);dv.setUint32(188,1);dv.setUint32(192,flisIdx);dv.setUint32(196,1);
  dv.setUint32(208,0xFFFFFFFF);dv.setUint32(212,0);dv.setUint32(216,0xFFFFFFFF);dv.setUint32(220,0xFFFFFFFF);
  dv.setUint32(224,1);                                          // trailing entries: multibyte
  dv.setUint32(228,0xFFFFFFFF);                                 // no INDX
  const palmdoc=bytes([...u16(1),...u16(0),...u32(text.length),...u16(nText),...u16(RS),...u16(0),...u16(0)]);
  let rec0=cat([palmdoc,mh,exth,titleBytes,new Uint8Array(2)]);
  rec0=cat([rec0,new Uint8Array((4-rec0.length%4)%4)]);
  const FLIS=bytes([70,76,73,83,0,0,0,8,0,65,0,0,0,0,0,0,255,255,255,255,0,1,0,3,0,0,0,3,0,0,0,1,255,255,255,255]);
  const FCIS=cat([enc.encode('FCIS'),bytes([0,0,0,20,0,0,0,16,0,0,0,2,0,0,0,0]),bytes(u32(text.length)),bytes([0,0,0,0,0,0,0,40,0,0,0,0,0,0,0,40,0,0,0,8,0,1,0,1,0,0,0,0])]);
  const EOF=bytes([0xE9,0x8E,0x0D,0x0A]);
  const records=[rec0,...textRecs,...imgs,FLIS,FCIS,EOF];
  // PalmDB header
  const n=records.length,hdrLen=78+8*n+2;
  const name=new Uint8Array(32);name.set(enc.encode(title.normalize('NFKD').replace(/[^\x20-\x7E]/g,'').replace(/\s+/g,'_').slice(0,31)||'book'));
  const now=Math.floor(Date.now()/1000);
  const hdr=[name,bytes([...u16(0),...u16(0),...u32(now),...u32(now),...u32(0),...u32(0),...u32(0),...u32(0)]),enc.encode('BOOKMOBI'),bytes([...u32(2*n-1),...u32(0),...u16(n)])];
  let off=hdrLen;const list=[];
  records.forEach((r,i)=>{list.push(bytes([...u32(off),0,(2*i>>>16)&255,(2*i>>>8)&255,(2*i)&255]));off+=r.length});
  const out=cat([...hdr,...list,new Uint8Array(2),...records]);
  const safe=title.replace(/[\\/:*?"<>|\u0000-\u001F]+/g,'').replace(/\s+/g,' ').trim().slice(0,120)||'book';
  return {blob:new Blob([out],{type:'application/x-mobipocket-ebook'}),filename:safe+'.mobi'};
}
window.Engine={workerUrl,libsOk,parse,structure,buildEpub,buildMobi,build:(f,o)=>o.fmt==='mobi'?buildMobi(f,o):buildEpub(f,o)};

})();
