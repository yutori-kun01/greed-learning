#!/usr/bin/env python3
"""Builds distribution/manual/MANUAL.html from the Markdown manuals.

The Markdown files stay the single source; this turns them into one
self-contained page (styles, script and screenshots inlined, nothing fetched
from the network) that a buyer opens by double-clicking.

Standard library only. Handles the subset of Markdown the manuals use:
headings, paragraphs, nested lists, tables, fenced code, **bold**, `code`,
bare URLs, horizontal rules and image markers of the form
<!-- image: NAME | caption -->, where NAME is a file in manual/img/ (.jpg).

Usage: python3 distribution/make-manual.py [output path]

With no argument it also writes manual/MANUAL_wordpress.html, a fragment
for a WordPress Custom HTML block (e.g. a SWELL LP page).
"""

import base64
import html
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PARTS = [
    ("setup", "設定編", HERE / "note" / "01_設定マニュアル.md"),
    ("ops", "操作編", HERE / "note" / "02_操作マニュアル.md"),
    ("ai", "AI活用", HERE / "zip-root" / "docs" / "AI_ASSIST.md"),
]
IMG_DIR = HERE / "manual" / "img"

LIST_RE = re.compile(r"^(\s*)([-*]|\d+\.)\s+(.*)$")
IMAGE_RE = re.compile(r"^<!--\s*image:\s*([\w-]+)\s*\|\s*(.*?)\s*-->$")
URL_RE = re.compile(r"(https?://[^\s<>（）、。]+)")


def inline(text):
    """Escapes text and applies `code`, **bold** and bare-URL links."""
    out = []
    for i, chunk in enumerate(re.split(r"`([^`]*)`", text)):
        if i % 2:
            out.append('<code class="copy" title="クリックでコピー">%s</code>' % html.escape(chunk))
            continue
        chunk = html.escape(chunk, quote=False)
        chunk = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", chunk)
        chunk = URL_RE.sub(r'<a href="\1" target="_blank" rel="noopener noreferrer">\1</a>', chunk)
        out.append(chunk)
    return "".join(out)


def render_list(items):
    """items: list of (indent, marker, text). Returns nested <ul>/<ol> HTML."""
    def build(pos, base):
        ordered = items[pos][1][0].isdigit()
        start = int(items[pos][1][:-1]) if ordered else 1
        tag = "ol" if ordered else "ul"
        attr = ' start="%d"' % start if ordered and start != 1 else ""
        parts = ["<%s%s>" % (tag, attr)]
        while pos < len(items) and items[pos][0] >= base:
            indent, _, text = items[pos]
            if indent > base:
                sub, pos = build(pos, indent)
                parts[-1] = parts[-1][: -len("</li>")] + sub + "</li>"
                continue
            parts.append("<li>%s</li>" % inline(text))
            pos += 1
        parts.append("</%s>" % tag)
        return "".join(parts), pos

    out, pos = [], 0
    while pos < len(items):
        block, pos = build(pos, items[pos][0])
        out.append(block)
    return "".join(out)


def render_table(rows):
    cells = [[c.strip() for c in r.strip().strip("|").split("|")] for r in rows]
    head, body = cells[0], [r for r in cells[2:]]
    out = ['<div class="table-wrap"><table><thead><tr>']
    out += ["<th>%s</th>" % inline(c) for c in head]
    out.append("</tr></thead><tbody>")
    for r in body:
        out.append("<tr>" + "".join("<td>%s</td>" % inline(c) for c in r) + "</tr>")
    out.append("</tbody></table></div>")
    return "".join(out)


def image(name, caption):
    path = IMG_DIR / ("%s.jpg" % name)
    raw = path.read_bytes()
    data = base64.b64encode(raw).decode()
    # JPEG SOF0/SOF2 marker carries the pixel size; fixing it in the markup
    # keeps anchors from jumping when the image decodes.
    m = re.search(rb"\xff[\xc0\xc2]..\x08(..)(..)", raw, re.S)
    h, w = (int.from_bytes(m.group(1), "big"), int.from_bytes(m.group(2), "big")) if m else (875, 1400)
    return ('<figure><img src="data:image/jpeg;base64,%s" alt="%s" width="%d" height="%d">'
            "<figcaption>%s</figcaption></figure>" % (data, html.escape(caption), w, h, inline(caption)))


def render_part(key, label, text, toc):
    """Converts one manual. Appends (level, id, title, checkable) to toc."""
    lines = text.splitlines()
    out, i, n2, n3 = [], 0, 0, 0
    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        if not stripped or stripped == "---":
            i += 1
            continue
        if stripped.startswith("```"):
            j = i + 1
            while j < len(lines) and not lines[j].strip().startswith("```"):
                j += 1
            code = "\n".join(lines[i + 1 : j])
            out.append('<div class="code"><pre><code>%s</code></pre>'
                       '<button type="button" class="copy-btn">コピー</button></div>' % html.escape(code))
            i = j + 1
            continue
        m = re.match(r"^(#{1,3})\s+(.*)$", line)
        if m:
            level, title = len(m.group(1)), m.group(2)
            if level == 1:
                out.append('<h1 id="%s"><span class="part">%s</span>%s</h1>' % (key, label, inline(title)))
                toc.append((1, key, label, False))
            elif level == 2:
                n2 += 1
                n3 = 0
                hid = "%s-%d" % (key, n2)
                step = key == "setup" and re.match(r"^\d+\.", title) is not None
                box = ('<label class="done"><input type="checkbox" data-step="%s"> 完了</label>' % hid) if step else ""
                out.append('<h2 id="%s">%s%s</h2>' % (hid, inline(title), box))
                toc.append((2, hid, title, step))
            else:
                n3 += 1
                hid = "%s-%d-%d" % (key, n2, n3)
                out.append('<h3 id="%s">%s</h3>' % (hid, inline(title)))
            i += 1
            continue
        m = IMAGE_RE.match(stripped)
        if m:
            out.append(image(m.group(1), m.group(2)))
            i += 1
            continue
        if stripped.startswith("|"):
            j = i
            while j < len(lines) and lines[j].strip().startswith("|"):
                j += 1
            out.append(render_table(lines[i:j]))
            i = j
            continue
        if LIST_RE.match(line):
            items = []
            while i < len(lines) and lines[i].strip():
                lm = LIST_RE.match(lines[i])
                if lm:
                    items.append((len(lm.group(1)), lm.group(2), lm.group(3)))
                else:  # continuation of the previous item
                    ind, mk, txt = items[-1]
                    items[-1] = (ind, mk, txt + " " + lines[i].strip())
                i += 1
            out.append(render_list(items))
            continue
        para = []
        while i < len(lines) and lines[i].strip() and not LIST_RE.match(lines[i]) \
                and not lines[i].strip().startswith(("```", "#", "|", "<!--")):
            para.append(lines[i].strip())
            i += 1
        out.append("<p>%s</p>" % inline(" ".join(para)))
    return "\n".join(out)


CSS = """
:root{--navy:#14213d;--gold:#c9a227;--ink:#1f2937;--mute:#6b7280;--line:#e5e7eb;--bg:#f8f7f3;--panel:#fff;--code:#f3f4f6}
*{box-sizing:border-box}
html{scroll-behavior:smooth;scroll-padding-top:16px}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Meiryo",sans-serif;color:var(--ink);background:var(--bg);line-height:1.85;font-size:16px}
.layout{display:flex;min-height:100vh}
nav{width:290px;flex-shrink:0;background:var(--navy);color:#e5e7eb;position:sticky;top:0;height:100vh;overflow-y:auto;padding:24px 18px 40px}
nav .brand{font-weight:700;color:#fff;font-size:17px;margin-bottom:4px}
nav .sub{font-size:12px;color:#9ca3af;margin-bottom:18px}
.progress{background:rgba(255,255,255,.08);border-radius:10px;padding:12px;margin-bottom:18px;font-size:13px}
.bar{height:6px;background:rgba(255,255,255,.15);border-radius:3px;margin-top:8px;overflow:hidden}
.bar i{display:block;height:100%;width:0;background:var(--gold);transition:width .3s}
nav a{display:block;color:#d1d5db;text-decoration:none;font-size:13.5px;padding:5px 8px;border-radius:6px;line-height:1.5}
nav a:hover{background:rgba(255,255,255,.08);color:#fff}
nav a.l1{color:var(--gold);font-weight:700;font-size:12px;letter-spacing:.08em;margin-top:16px}
nav a.is-done{color:#9ca3af}
nav a.is-done::after{content:" ✓";color:var(--gold)}
main{flex:1;min-width:0;padding:40px 56px 120px;max-width:920px}
h1{font-size:28px;color:var(--navy);margin:56px 0 8px;padding-top:8px;border-top:4px solid var(--gold)}
h1:first-child{margin-top:0}
h1 .part{display:block;font-size:13px;color:var(--gold);letter-spacing:.12em;margin-bottom:4px}
h2{font-size:21px;color:var(--navy);margin:44px 0 12px;padding-bottom:8px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:12px;flex-wrap:wrap}
h3{font-size:17px;margin:28px 0 8px;color:var(--navy)}
.done{margin-left:auto;font-size:13px;font-weight:400;color:var(--mute);display:flex;align-items:center;gap:6px;cursor:pointer;background:#fff;border:1px solid var(--line);border-radius:999px;padding:3px 12px}
.done input{width:16px;height:16px;accent-color:var(--gold)}
p,li{margin:8px 0}
ul,ol{padding-left:1.6em}
strong{color:#9a3412}
a{color:#1d4ed8;word-break:break-all}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.88em;background:var(--code);padding:2px 6px;border-radius:5px;border:1px solid var(--line);word-break:normal;overflow-wrap:anywhere}
code.copy{cursor:copy}
.code{position:relative;margin:12px 0}
pre{margin:0;background:#111827;color:#f9fafb;padding:44px 18px 16px;border-radius:10px;overflow-x:auto;font-size:14px;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere}
pre code{background:none;border:0;padding:0;color:inherit;font-size:inherit}
.copy-btn{position:absolute;top:10px;right:10px;background:var(--gold);color:#111;border:0;border-radius:6px;padding:5px 12px;font-size:13px;font-weight:700;cursor:pointer}
.table-wrap{overflow-x:auto;margin:14px 0}
table{border-collapse:collapse;width:100%;background:var(--panel);font-size:14.5px}
th,td{border:1px solid var(--line);padding:9px 12px;text-align:left;vertical-align:top}
th{background:#eef0f4;color:var(--navy)}
td:first-child code{white-space:nowrap;word-break:normal}
figure{margin:18px 0;background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px}
figure img{width:100%;height:auto;display:block;border-radius:6px}
figcaption{font-size:13px;color:var(--mute);margin-top:8px}
.notice{background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:14px 18px;margin:0 0 28px;font-size:14.5px}
.toast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:var(--navy);color:#fff;padding:8px 18px;border-radius:999px;font-size:14px;opacity:0;transition:opacity .2s;pointer-events:none}
.toast.show{opacity:1}
.menu-btn{display:none}
@media (max-width:900px){
  .layout{display:block}
  nav{position:fixed;inset:0 auto 0 0;z-index:10;transform:translateX(-100%);transition:transform .25s;width:84%;max-width:320px;padding-top:64px;box-shadow:0 0 40px rgba(0,0,0,.35)}
  nav.open{transform:none}
  html{scroll-padding-top:68px}
  main{padding:72px 20px 100px}
  pre{padding:44px 14px 14px}
  .copy-btn{top:8px;right:8px}
  .menu-btn{display:block;position:fixed;top:12px;left:12px;z-index:11;background:var(--navy);color:#fff;border:0;border-radius:8px;padding:8px 14px;font-size:14px}
}
@media print{nav,.menu-btn,.copy-btn,.done{display:none!important}main{padding:0;max-width:none}pre{white-space:pre-wrap}}
"""

JS = """
(function(){
  var KEY='greed-learning-manual-done';
  var done={};try{done=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
  var boxes=document.querySelectorAll('input[data-step]');
  function refresh(){
    var n=0;boxes.forEach(function(b){
      var on=!!done[b.dataset.step];b.checked=on;if(on)n++;
      var a=document.querySelector('nav a[href="#'+b.dataset.step+'"]');if(a)a.classList.toggle('is-done',on);
    });
    document.getElementById('count').textContent=n+' / '+boxes.length;
    document.getElementById('bar').style.width=(boxes.length?n*100/boxes.length:0)+'%';
  }
  boxes.forEach(function(b){b.addEventListener('change',function(){
    done[b.dataset.step]=b.checked;try{localStorage.setItem(KEY,JSON.stringify(done))}catch(e){}refresh();
  })});
  refresh();
  var toast=document.getElementById('toast'),timer;
  function copy(text){
    function ok(){toast.textContent='コピーしました';toast.classList.add('show');clearTimeout(timer);timer=setTimeout(function(){toast.classList.remove('show')},1200)}
    if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(text).then(ok,fallback)}else{fallback()}
    function fallback(){var t=document.createElement('textarea');t.value=text;document.body.appendChild(t);t.select();try{document.execCommand('copy');ok()}catch(e){}document.body.removeChild(t)}
  }
  document.querySelectorAll('.copy-btn').forEach(function(b){b.addEventListener('click',function(){copy(b.parentNode.querySelector('code').textContent)})});
  document.querySelectorAll('code.copy').forEach(function(c){c.addEventListener('click',function(){copy(c.textContent)})});
  var nav=document.querySelector('nav');
  document.querySelector('.menu-btn').addEventListener('click',function(){nav.classList.toggle('open')});
  nav.addEventListener('click',function(e){if(e.target.tagName==='A')nav.classList.remove('open')});
})();
"""


# --- WordPress (SWELL etc.) version ---------------------------------------
# One <iframe srcdoc> for a "Custom HTML" block. Theme CSS cannot reach into
# an iframe, so the manual looks the same whatever the theme does to post
# content. The page inside sizes the iframe to its own height (so the page
# scrolls as one), sends in-page links to the outer page's scroll, and adds a
# small "back to contents" button to the outer page. A srcdoc frame shares
# the outer page's origin, which is what lets it do that.
READ_CSS = """
:root{--navy:#14213d;--gold:#c9a227;--ink:#2b2f36;--mute:#6b7280;--line:#e6e8ec;--soft:#f6f7f9;--warn:#b45309}
*{box-sizing:border-box}
html,body{margin:0;padding:0;background:transparent}
body{font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic UI","Meiryo",sans-serif;color:var(--ink);font-size:17px;line-height:2;letter-spacing:.02em;-webkit-text-size-adjust:100%;overflow-wrap:anywhere}
.wrap{max-width:760px;margin:0 auto;padding:8px 4px 40px}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:28px 32px;margin:0 0 28px;box-shadow:0 1px 2px rgba(20,33,61,.04)}
.hero{background:var(--navy);color:#fff;border:0}
.hero .title{font-size:24px;font-weight:700;line-height:1.5;margin:0 0 6px}
.hero .sub{font-size:14px;color:#c7ccd6;margin:0 0 18px;line-height:1.7}
.progress{background:rgba(255,255,255,.1);border-radius:12px;padding:12px 16px;font-size:14px;line-height:1.6}
.progress b{font-size:16px}
.bar{height:8px;background:rgba(255,255,255,.18);border-radius:4px;margin-top:8px;overflow:hidden}
.bar i{display:block;height:100%;width:0;background:var(--gold);transition:width .3s}
.toc h2{all:unset;display:block;font-size:18px;font-weight:700;color:var(--navy);margin:0 0 12px}
.toc .group{font-size:13px;font-weight:700;color:var(--gold);letter-spacing:.1em;margin:18px 0 6px}
.toc .group:first-of-type{margin-top:0}
.toc ol{list-style:none;margin:0;padding:0;columns:2 280px;column-gap:24px}
.toc li{margin:0;padding:0;break-inside:avoid}
.toc a{display:block;color:var(--ink);text-decoration:none;font-size:15px;line-height:1.6;padding:7px 10px;border-radius:8px}
.toc a:hover{background:var(--soft);color:var(--navy)}
.toc a.is-done{color:var(--mute)}
.toc a.is-done::after{content:"　✓ 完了";color:var(--gold);font-size:13px;font-weight:700}
.howto{background:var(--soft);border-radius:12px;padding:16px 20px;font-size:15px;line-height:1.9;color:#444;margin:0 0 36px}
.howto p{margin:0}
.part-head{margin:64px 0 8px}
.part-head .part{display:inline-block;background:var(--gold);color:#1a1a1a;font-size:13px;font-weight:700;letter-spacing:.12em;padding:2px 12px;border-radius:999px;margin-bottom:10px}
h1{font-size:27px;line-height:1.5;color:var(--navy);margin:0 0 20px;font-weight:700}
h2{font-size:21px;line-height:1.55;color:var(--navy);font-weight:700;margin:0 0 18px;display:flex;align-items:flex-start;gap:14px;flex-wrap:wrap}
h2 .t{flex:1;min-width:12em}
h3{font-size:18px;line-height:1.6;color:var(--navy);font-weight:700;margin:32px 0 10px;padding-left:12px;border-left:4px solid var(--gold)}
section.step{background:#fff;border:1px solid var(--line);border-radius:16px;padding:28px 32px 20px;margin:0 0 24px;scroll-margin-top:24px}
.done{font-size:14px;font-weight:400;color:var(--mute);display:inline-flex;align-items:center;gap:8px;cursor:pointer;background:var(--soft);border:1px solid var(--line);border-radius:999px;padding:4px 14px;line-height:1.6;white-space:nowrap}
.done input{width:18px;height:18px;margin:0;accent-color:var(--gold)}
.done:has(input:checked){background:#fdf6dc;border-color:#ecd98a;color:#7a5d00}
p{margin:0 0 16px}
ul,ol{margin:0 0 16px;padding-left:1.5em}
li{margin:0 0 8px;padding-left:.2em}
li>ul,li>ol{margin:8px 0 0}
li::marker{color:var(--gold);font-weight:700}
strong{font-weight:700;color:var(--navy);background:linear-gradient(transparent 62%,#fbe8a6 62%)}
a{color:#1d5fd1;text-decoration:underline;text-underline-offset:3px}
code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.86em;background:var(--soft);color:#1f2937;padding:2px 7px;border-radius:6px;border:1px solid var(--line);overflow-wrap:anywhere;letter-spacing:0}
code.copy{cursor:copy}
code.copy:hover{border-color:var(--gold)}
.code{position:relative;margin:8px 0 20px}
pre{margin:0;background:#14213d;color:#f4f6fb;padding:46px 20px 18px;border-radius:12px;font-size:14.5px;line-height:1.75;white-space:pre-wrap;overflow-wrap:anywhere}
pre code{background:none;border:0;padding:0;color:inherit;font-size:inherit}
.copy-btn{position:absolute;top:10px;right:10px;background:var(--gold);color:#1a1a1a;border:0;border-radius:8px;padding:5px 14px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit}
.table-wrap{overflow-x:auto;margin:8px 0 20px;border:1px solid var(--line);border-radius:12px}
table{border-collapse:collapse;width:100%;font-size:15px;line-height:1.7}
th,td{padding:12px 14px;text-align:left;vertical-align:top;border-bottom:1px solid var(--line)}
tr:last-child td{border-bottom:0}
th{background:var(--soft);color:var(--navy);font-weight:700;white-space:nowrap}
td:first-child code{white-space:nowrap}
figure{margin:8px 0 24px}
figure img{display:block;width:100%;height:auto;border-radius:10px;border:1px solid var(--line)}
figcaption{font-size:13.5px;color:var(--mute);margin-top:8px;line-height:1.7}
.toast{position:fixed;left:50%;top:20px;transform:translateX(-50%);background:var(--navy);color:#fff;padding:8px 20px;border-radius:999px;font-size:14px;opacity:0;transition:opacity .2s;pointer-events:none;z-index:10}
.toast.show{opacity:1}
@media (max-width:640px){
body{font-size:16px;line-height:1.95}
.wrap{padding:4px 0 32px}
.card,section.step{padding:20px 18px 14px;border-radius:12px}
.hero .title{font-size:21px}
h1{font-size:23px}
h2{font-size:19px}
pre{padding:44px 14px 14px;font-size:14px}
}
@media print{.copy-btn,.done{display:none}section.step,.card{break-inside:avoid-page;box-shadow:none}}
"""

READ_JS = """
(function(){
  var frame=window.frameElement, outer=frame?window.parent:null;
  var KEY='greed-learning-manual-done';
  var done={};try{done=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
  var boxes=document.querySelectorAll('input[data-step]');
  function refresh(){
    var n=0;boxes.forEach(function(b){
      var on=!!done[b.dataset.step];b.checked=on;if(on)n++;
      var a=document.querySelector('.toc a[href="#'+b.dataset.step+'"]');if(a)a.classList.toggle('is-done',on);
    });
    document.getElementById('count').textContent=n+' / '+boxes.length;
    document.getElementById('bar').style.width=(boxes.length?n*100/boxes.length:0)+'%';
  }
  boxes.forEach(function(b){b.addEventListener('change',function(){
    done[b.dataset.step]=b.checked;try{localStorage.setItem(KEY,JSON.stringify(done))}catch(e){}refresh();
  })});
  refresh();
  var toast=document.getElementById('toast'),timer;
  function copy(text){
    function ok(){toast.textContent='コピーしました';toast.classList.add('show');clearTimeout(timer);timer=setTimeout(function(){toast.classList.remove('show')},1200)}
    function fallback(){var t=document.createElement('textarea');t.value=text;t.style.position='fixed';t.style.opacity='0';document.body.appendChild(t);t.select();try{document.execCommand('copy');ok()}catch(e){}document.body.removeChild(t)}
    if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(text).then(ok,fallback)}else{fallback()}
  }
  document.querySelectorAll('.copy-btn').forEach(function(b){b.addEventListener('click',function(){copy(b.parentNode.querySelector('code').textContent)})});
  document.querySelectorAll('code.copy').forEach(function(c){c.addEventListener('click',function(){copy(c.textContent)})});
  if(!frame)return;
  // Grow the iframe to the page's height, so the outer page scrolls.
  function imp(el,k,v){el.style.setProperty(k,v,'important')}
  function fit(){imp(frame,'height',Math.ceil(document.documentElement.scrollHeight)+'px')}
  imp(frame,'width','100%');imp(frame,'max-width','100%');imp(frame,'aspect-ratio','auto');imp(frame,'border','0');imp(frame,'display','block');
  fit();window.addEventListener('load',fit);
  if(window.ResizeObserver)new ResizeObserver(fit).observe(document.body);
  // Keep the toast in view: place it at the top of the visible part.
  function frameTop(){return frame.getBoundingClientRect().top}
  outer.addEventListener('scroll',function(){toast.style.top=Math.max(20,20-frameTop())+'px'},{passive:true});
  // In-page links scroll the outer page.
  var OFFSET=90;
  function go(id){
    var el=document.getElementById(id);if(!el)return;
    outer.scrollTo({top:outer.scrollY+frameTop()+el.getBoundingClientRect().top-OFFSET,behavior:'smooth'});
  }
  document.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('a[href^="#"]');if(!a)return;
    e.preventDefault();go(a.getAttribute('href').slice(1));
  });
  // A "back to contents" button on the outer page, shown once the reader is
  // past the table of contents and still inside the manual.
  var od=outer.document,btn=od.createElement('button');btn.type='button';btn.textContent='↑ 目次に戻る';
  var css={position:'fixed',left:'16px',bottom:'20px','z-index':'2147483000',background:'#14213d',color:'#fff',border:'0','border-radius':'999px',padding:'10px 18px','font-size':'14px','font-weight':'700','line-height':'1.4','box-shadow':'0 4px 16px rgba(0,0,0,.25)',cursor:'pointer',display:'none',width:'auto',height:'auto',margin:'0','font-family':'inherit','letter-spacing':'0'};
  for(var k in css)imp(btn,k,css[k]);
  od.body.appendChild(btn);
  btn.addEventListener('click',function(){go('toc')});
  var tocEl=document.getElementById('toc');
  function toggle(){
    var r=frame.getBoundingClientRect(),past=r.top+tocEl.getBoundingClientRect().bottom<0,inside=r.bottom>outer.innerHeight*0.5;
    imp(btn,'display',past&&inside?'block':'none');
  }
  outer.addEventListener('scroll',toggle,{passive:true});toggle();
})();
"""


def build_reading_page(toc, bodies):
    """The page shown inside the WordPress iframe: one column, steps as cards."""
    groups, current = [], None
    for level, hid, title, _ in toc:
        if level == 1:
            current = [title, []]
            groups.append(current)
        else:
            current[1].append('<li><a href="#%s">%s</a></li>' % (hid, html.escape(re.sub(r"[`*]", "", title))))
    toc_html = "".join('<div class="group">%s</div><ol>%s</ol>' % (html.escape(g), "".join(items)) for g, items in groups)
    body = "\n".join(bodies)
    # Each h2 and what follows it, up to the next h2 or h1, becomes a card.
    body = re.sub(r'<h1 id="([^"]+)"><span class="part">([^<]*)</span>(.*?)</h1>',
                  r'</section><div class="part-head"><span class="part">\2</span><h1 id="\1">\3</h1></div><section>', body)
    body = re.sub(r'<h2 id="([^"]+)">(.*?)(<label class="done">.*?</label>)?</h2>',
                  lambda m: '</section><section class="step" id="%s"><h2><span class="t">%s</span>%s</h2>' % (m.group(1), m.group(2), m.group(3) or ""),
                  body)
    body = ("<section>" + body + "</section>").replace("<section></section>", "")
    body = re.sub(r"<section>\s*</section>", "", body)
    return """<!DOCTYPE html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><base target="_blank">
<style>%s</style></head>
<body><div class="wrap">
<div class="card hero"><div class="title">会員サイト マニュアル</div>
<div class="sub">「設定編」でサイトを公開し、「操作編」で講座づくりや会員の招待をします。</div>
<div class="progress">設定の進み具合　<b id="count">0 / 0</b><div class="bar"><i id="bar"></i></div></div></div>
<div class="card toc" id="toc"><h2>目次</h2>%s</div>
<div class="howto"><p>・設定編の各手順は、終わったら右上の「完了」にチェックを入れてください。進み具合はお使いのブラウザに記録されます。<br>・灰色の枠の文字（<code>greed-learning-db</code> など）と、紺色の枠の「コピー」ボタンは、クリックでコピーできます。</p></div>
%s
</div><div class="toast" id="toast"></div>
<script>%s</script></body></html>""" % (READ_CSS, toc_html, body, READ_JS)


def build_wordpress(toc, bodies):
    """Returns one line: an iframe whose srcdoc holds the reading page."""
    inner = build_reading_page(toc, bodies)
    # Links in the manual open in a new tab (base target), except in-page ones,
    # which the page's script handles.
    srcdoc = html.escape(inner, quote=True).replace("\n", "&#10;")
    return ('<iframe class="no-lazy skip-lazy" data-skip-lazy="1" data-no-lazy="1" loading="eager" '
            'title="会員サイト マニュアル" style="display:block;width:100%%;height:2400px;border:0;margin:0;" '
            'srcdoc="%s"></iframe>\n' % srcdoc)


def main():
    toc, bodies = [], []
    for key, label, path in PARTS:
        bodies.append(render_part(key, label, path.read_text(encoding="utf-8"), toc))
    nav = []
    for level, hid, title, _ in toc:
        cls = "l1" if level == 1 else "l2"
        nav.append('<a class="%s" href="#%s">%s</a>' % (cls, hid, html.escape(re.sub(r"[`*]", "", title))))
    page = """<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<meta name="referrer" content="no-referrer">
<title>会員サイト マニュアル</title>
<style>%s</style>
</head>
<body>
<button type="button" class="menu-btn">☰ 目次</button>
<div class="layout">
<nav>
<div class="brand">会員サイト マニュアル</div>
<div class="sub">設定編 → 操作編 の順に進めます</div>
<div class="progress">設定の進み具合 <b id="count">0 / 0</b><div class="bar"><i id="bar"></i></div></div>
%s
</nav>
<main>
<div class="notice">各手順の「完了」にチェックを入れると、進み具合がこのパソコンのブラウザに記録されます。<br>灰色の枠で囲まれた文字（<code>greed-learning-db</code> など）や黒い枠は、クリックでコピーできます。</div>
%s
</main>
</div>
<div class="toast" id="toast"></div>
<script>%s</script>
</body>
</html>
""" % (CSS, "\n".join(nav), "\n".join(bodies), JS)
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "manual" / "MANUAL.html"
    out.write_text(page, encoding="utf-8")
    print("作成しました: %s" % out)
    if len(sys.argv) == 1:
        wp_out = HERE / "manual" / "MANUAL_wordpress.html"
        wp_out.write_text(build_wordpress(toc, bodies), encoding="utf-8")
        print("作成しました: %s（WordPress のカスタムHTMLブロック用）" % wp_out)


if __name__ == "__main__":
    main()
