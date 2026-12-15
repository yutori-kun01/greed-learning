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
# A fragment for a "Custom HTML" block. Themes style headings, lists, tables
# and links inside post content (often with ::before/::after decorations), so
# every element under #glm is first reverted to browser defaults, then styled
# here; selectors start with #glm so they outrank theme class selectors. No
# fixed full-height sidebar: the theme's own header and menus stay usable,
# and a floating button opens the table of contents instead.
WP_CSS = """
#glm,#glm *,#glm *::before,#glm *::after{all:revert;box-sizing:border-box}
#glm *::before,#glm *::after{content:none}
#glm{--navy:#14213d;--gold:#c9a227;--ink:#1f2937;--mute:#6b7280;--line:#e5e7eb;--code:#f3f4f6;display:block;max-width:880px;margin:0 auto;font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Meiryo",sans-serif;color:var(--ink);line-height:1.85;font-size:16px;text-align:left;letter-spacing:normal}
#glm div,#glm p,#glm ul,#glm ol,#glm li,#glm figure,#glm table,#glm h1,#glm h2,#glm h3,#glm pre{background:none;border:0;box-shadow:none;text-align:left}
#glm .glm-head{background:var(--navy);color:#e5e7eb;border-radius:14px;padding:24px 24px 18px;margin:0 0 20px}
#glm .glm-title{color:#fff;font-size:22px;font-weight:700;margin:0 0 4px;line-height:1.5}
#glm .glm-sub{font-size:13px;color:#9ca3af;margin:0 0 14px}
#glm .glm-progress{background:rgba(255,255,255,.08);border-radius:10px;padding:10px 14px;font-size:13.5px;color:#e5e7eb}
#glm .glm-progress b{color:#fff;font-weight:700}
#glm .glm-bar{display:block;height:6px;background:rgba(255,255,255,.15);border-radius:3px;margin-top:8px;overflow:hidden}
#glm .glm-bar i{display:block;height:100%;width:0;background:var(--gold);transition:width .3s}
#glm .glm-toc{margin:14px 0 0;color:#e5e7eb}
#glm .glm-toc summary{cursor:pointer;font-size:14px;font-weight:700;color:var(--gold);list-style:revert}
#glm .glm-tocbody{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:2px 16px;margin-top:8px}
#glm .glm-nav a{display:block;color:#d1d5db;text-decoration:none;font-size:13.5px;padding:5px 8px;border-radius:6px;line-height:1.5;word-break:normal}
#glm .glm-nav a:hover{background:rgba(255,255,255,.08);color:#fff}
#glm .glm-nav a.l1{color:var(--gold);font-weight:700;font-size:12px;letter-spacing:.08em;margin-top:10px;grid-column:1/-1}
#glm .glm-nav a.is-done{color:#9ca3af}
#glm .glm-nav a.is-done::after{content:" ✓";color:var(--gold)}
#glm .glm-notice{background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:14px 18px;margin:0 0 28px;font-size:14.5px;line-height:1.8}
#glm h1,#glm h2,#glm h3{scroll-margin-top:96px;font-family:inherit;letter-spacing:normal;position:static}
#glm h1{font-size:26px;font-weight:700;color:var(--navy);margin:56px 0 8px;padding:8px 0 0;border-top:4px solid var(--gold);line-height:1.5}
#glm h1 .part{display:block;font-size:13px;color:var(--gold);letter-spacing:.12em;margin-bottom:4px}
#glm h2{font-size:20px;font-weight:700;color:var(--navy);margin:44px 0 12px;padding:0 0 8px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:12px;flex-wrap:wrap;line-height:1.5}
#glm h3{font-size:17px;font-weight:700;margin:28px 0 8px;padding:0;color:var(--navy);line-height:1.5}
#glm .done{margin-left:auto;font-size:13px;font-weight:400;color:var(--mute);display:inline-flex;align-items:center;gap:6px;cursor:pointer;background:#fff;border:1px solid var(--line);border-radius:999px;padding:3px 12px;line-height:1.6}
#glm .done input{width:16px;height:16px;margin:0;accent-color:var(--gold)}
#glm p{margin:10px 0;padding:0}
#glm ul,#glm ol{margin:10px 0;padding:0 0 0 1.6em}
#glm ul{list-style:disc outside}
#glm ul ul{list-style:circle outside}
#glm ol{list-style:decimal outside}
#glm li{display:list-item;margin:6px 0;padding:0}
#glm strong{font-weight:700;color:#9a3412;background:none}
#glm a{color:#1d4ed8;text-decoration:underline;word-break:break-all}
#glm code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.88em;background:var(--code);color:#111827;padding:2px 6px;border-radius:5px;border:1px solid var(--line);word-break:normal;overflow-wrap:anywhere}
#glm code.copy{cursor:copy}
#glm .code{position:relative;margin:12px 0}
#glm pre{display:block;margin:0;background:#111827;color:#f9fafb;padding:44px 18px 16px;border-radius:10px;overflow-x:auto;font-size:14px;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere}
#glm pre code{background:none;border:0;padding:0;color:inherit;font-size:inherit;word-break:normal}
#glm .copy-btn{position:absolute;top:10px;right:10px;background:var(--gold);color:#111;border:0;border-radius:6px;padding:5px 12px;font-size:13px;font-weight:700;cursor:pointer;line-height:1.5;font-family:inherit}
#glm .table-wrap{overflow-x:auto;margin:14px 0}
#glm table{display:table;border-collapse:collapse;width:100%;background:#fff;font-size:14.5px;margin:0}
#glm thead{display:table-header-group}
#glm tbody{display:table-row-group}
#glm tr{display:table-row;background:none}
#glm th,#glm td{display:table-cell;border:1px solid var(--line);padding:9px 12px;text-align:left;vertical-align:top;background:#fff;color:var(--ink);font-weight:400}
#glm th{background:#eef0f4;color:var(--navy);font-weight:700}
#glm td:first-child code{white-space:nowrap;word-break:normal}
#glm figure{display:block;margin:18px 0;background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px}
#glm figure img{display:block;width:100%;max-width:100%;height:auto;border:0;border-radius:6px;margin:0}
#glm figcaption{display:block;font-size:13px;color:var(--mute);margin-top:8px}
#glm .glm-fab{position:fixed;left:16px;bottom:20px;z-index:99990;background:var(--navy);color:#fff;border:0;border-radius:999px;padding:10px 18px;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.25);font-family:inherit;line-height:1.4}
#glm .glm-drawer{position:fixed;top:0;bottom:0;left:0;z-index:99991;width:86%;max-width:340px;background:var(--navy);color:#e5e7eb;overflow-y:auto;padding:20px 16px 40px;transform:translateX(-105%);transition:transform .25s;box-shadow:0 0 40px rgba(0,0,0,.35)}
#glm .glm-drawer.open{transform:none}
#glm .glm-close{display:block;margin:0 0 12px auto;background:rgba(255,255,255,.12);color:#fff;border:0;border-radius:8px;padding:6px 12px;font-size:13px;cursor:pointer;font-family:inherit}
#glm .glm-toast{position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:99992;background:var(--navy);color:#fff;padding:8px 18px;border-radius:999px;font-size:14px;opacity:0;transition:opacity .2s;pointer-events:none}
#glm .glm-toast.show{opacity:1}
@media (max-width:700px){
#glm{font-size:15.5px}
#glm .glm-head{padding:18px 16px 14px;border-radius:10px}
#glm pre{padding:44px 14px 14px}
#glm .copy-btn{top:8px;right:8px}
#glm .glm-fab{bottom:84px}
#glm h1{font-size:22px}
#glm h2{font-size:18px}
}
@media print{#glm .glm-fab,#glm .glm-drawer,#glm .copy-btn,#glm .done{display:none}}
"""

WP_JS = """
(function(){
  var root=document.getElementById('glm');if(!root)return;
  var KEY='greed-learning-manual-done';
  var done={};try{done=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
  var boxes=root.querySelectorAll('input[data-step]');
  function refresh(){
    var n=0;boxes.forEach(function(b){
      var on=!!done[b.dataset.step];b.checked=on;if(on)n++;
      root.querySelectorAll('.glm-nav a[href="#'+b.dataset.step+'"]').forEach(function(a){a.classList.toggle('is-done',on)});
    });
    root.querySelector('.glm-count').textContent=n+' / '+boxes.length;
    root.querySelector('.glm-bar i').style.width=(boxes.length?n*100/boxes.length:0)+'%';
  }
  boxes.forEach(function(b){b.addEventListener('change',function(){
    done[b.dataset.step]=b.checked;try{localStorage.setItem(KEY,JSON.stringify(done))}catch(e){}refresh();
  })});
  refresh();
  var toast=root.querySelector('.glm-toast'),timer;
  function copy(text){
    function ok(){toast.textContent='コピーしました';toast.classList.add('show');clearTimeout(timer);timer=setTimeout(function(){toast.classList.remove('show')},1200)}
    function fallback(){var t=document.createElement('textarea');t.value=text;t.style.position='fixed';t.style.opacity='0';document.body.appendChild(t);t.select();try{document.execCommand('copy');ok()}catch(e){}document.body.removeChild(t)}
    if(navigator.clipboard&&window.isSecureContext){navigator.clipboard.writeText(text).then(ok,fallback)}else{fallback()}
  }
  root.querySelectorAll('.copy-btn').forEach(function(b){b.addEventListener('click',function(){copy(b.parentNode.querySelector('code').textContent)})});
  root.querySelectorAll('code.copy').forEach(function(c){c.addEventListener('click',function(){copy(c.textContent)})});
  var drawer=root.querySelector('.glm-drawer');
  root.querySelector('.glm-fab').addEventListener('click',function(){drawer.classList.add('open')});
  root.querySelector('.glm-close').addEventListener('click',function(){drawer.classList.remove('open')});
  drawer.addEventListener('click',function(e){if(e.target.tagName==='A')drawer.classList.remove('open')});
})();
"""


def build_wordpress(nav_html, bodies):
    """Returns the fragment for a WordPress Custom HTML block (no blank lines,
    which the editor could turn into stray paragraphs)."""
    frag = (
        '<div id="glm">'
        "<style>%s</style>"
        '<div class="glm-head"><div class="glm-title">会員サイト マニュアル</div>'
        '<div class="glm-sub">設定編 → 操作編 の順に進めます</div>'
        '<div class="glm-progress">設定の進み具合 <b class="glm-count">0 / 0</b><span class="glm-bar"><i></i></span></div>'
        '<details class="glm-toc" open><summary>目次</summary><div class="glm-nav glm-tocbody">%s</div></details></div>'
        '<div class="glm-notice">各手順の「完了」にチェックを入れると、進み具合がお使いのブラウザに記録されます。<br>'
        "灰色の枠で囲まれた文字（<code>greed-learning-db</code> など）や黒い枠は、クリックでコピーできます。<br>"
        "画面左下の「目次」ボタンから、いつでも各手順に移動できます。</div>"
        "%s"
        '<button type="button" class="glm-fab">☰ 目次</button>'
        '<div class="glm-drawer glm-nav"><button type="button" class="glm-close">閉じる ✕</button>%s</div>'
        '<div class="glm-toast"></div>'
        "<script>%s</script>"
        "</div>"
    ) % (WP_CSS, nav_html, "\n".join(bodies), nav_html, WP_JS)
    # Newlines inside code blocks become entities, so the copied text keeps
    # its blank lines while the fragment itself has none.
    frag = re.sub(r"<pre>.*?</pre>", lambda m: m.group(0).replace("\n", "&#10;"), frag, flags=re.S)
    return "\n".join(line for line in frag.splitlines() if line.strip()) + "\n"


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
        wp_out.write_text(build_wordpress("\n".join(nav), bodies), encoding="utf-8")
        print("作成しました: %s（WordPress のカスタムHTMLブロック用）" % wp_out)


if __name__ == "__main__":
    main()
