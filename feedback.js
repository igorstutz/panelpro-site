/*
 * PanelPro — review notes on the preview site (DEMO_MODE only).
 * Click "Add note", click any spot on the page, write the change and press "Save note".
 * Notes are stored in a Google Sheet through an Apps Script web app (data-endpoint on the <script> tag;
 * backend in docs/feedback-apps-script.gs). No login for the reviewer.
 * "Notes" lists the notes of every page, grouped by page, with filters; clicking one goes to it.
 * Every note shows up as a numbered pin on its page/element: yellow = open, green = done
 * (Status column set to "done" in the sheet).
 * The team answers in the sheet's "Reply" column: on a "done" note it shows as "What we did"; with Status
 * "question" the pin turns red and a banner on every page points to it. The reviewer can reopen a done note
 * (or answer a question): the reply is saved as a new note and the original goes back to "open".
 * Every note popup has Prev / Next ("Skip" on questions) to step through all pages: questions and open notes
 * form one "to review" queue (questions first), done notes another.
 */
;(function () {
  'use strict'
  var me = document.currentScript
  var ENDPOINT = me && me.getAttribute('data-endpoint')
  if (!ENDPOINT) return
  var CACHE_KEY = 'pp_notes_v4'
  var CACHE_MS = 30 * 1000
  var NAME_KEY = 'pp_name'
  var BASE = (function () {
    var src = (me && me.getAttribute('src')) || ''
    var m = src.match(/^(\/.*?)\/?feedback\.js/)
    return m ? m[1].replace(/\/$/, '') : ''
  })()

  function pagePath(p) {
    p = p || location.pathname
    if (BASE && p.indexOf(BASE) === 0) p = p.slice(BASE.length) || '/'
    if (p.charAt(p.length - 1) !== '/' && p.indexOf('.') < 0) p += '/'
    return p
  }

  // ---------- styles ----------
  var css =
    '.nf-root{--nf-y:#facc15;--nf-g:#22c55e;--nf-ink:#111827;--nf-bg:#fff;--nf-mut:#6b7280;--nf-line:#e5e7eb;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--nf-ink)}' +
    '.nf-root *{box-sizing:border-box}' +
    '.nf-bar{position:fixed;left:16px;bottom:16px;z-index:2147483000;display:flex;gap:6px;align-items:center;background:var(--nf-ink);color:#fff;border-radius:999px;padding:5px;box-shadow:0 8px 24px rgba(0,0,0,.28)}' +
    '@media (max-width:899px){.nf-bar{bottom:84px;left:12px}}' +
    '.nf-btn{all:unset;cursor:pointer;display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:999px;font-weight:600;font-size:13px;line-height:1;color:#fff;white-space:nowrap}' +
    '.nf-btn:focus-visible{outline:2px solid var(--nf-y);outline-offset:2px}' +
    '.nf-btn--add{background:var(--nf-y);color:var(--nf-ink)}' +
    '.nf-btn--add[aria-pressed=true]{background:#fff}' +
    '.nf-btn:hover{filter:brightness(1.08)}' +
    '.nf-count{display:inline-grid;place-items:center;min-width:20px;height:20px;padding:0 6px;border-radius:999px;background:rgba(255,255,255,.16);font-size:12px}' +
    '.nf-hint{position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483001;background:var(--nf-ink);color:#fff;padding:10px 16px;border-radius:999px;font-weight:600;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,.28);max-width:calc(100vw - 32px);text-align:center}' +
    '.nf-hl{position:absolute;z-index:2147482998;pointer-events:none;border:2px dashed var(--nf-y);background:rgba(250,204,21,.12);border-radius:4px;transition:all .06s}' +
    'html.nf-picking,html.nf-picking *{cursor:crosshair!important}' +
    '.nf-pins{position:absolute;left:0;top:0;width:0;height:0;z-index:2147482999}' +
    '.nf-pins[hidden]{display:none}' +
    '.nf-pin{all:unset;position:absolute;cursor:pointer;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50% 50% 50% 4px;display:grid;place-items:center;background:var(--nf-y);color:var(--nf-ink);font:700 12px/1 system-ui,sans-serif;box-shadow:0 2px 0 2px var(--nf-ink),0 6px 14px rgba(0,0,0,.3)}' +
    '.nf-pin--done{background:var(--nf-g);color:#fff}' +
    '.nf-pin--new{background:#fff;outline:2px dashed var(--nf-ink)}' +
    '.nf-pin:focus-visible{outline:3px solid #2563eb}' +
    '.nf-pop{position:absolute;z-index:2147483002;width:330px;max-width:calc(100vw - 24px);background:var(--nf-bg);border-radius:12px;box-shadow:0 16px 40px rgba(0,0,0,.3);border:1px solid var(--nf-line);padding:14px}' +
    '.nf-pop h4{margin:0 0 6px;font:700 14px/1.3 system-ui,sans-serif;color:var(--nf-ink)}' +
    '.nf-pop p{margin:0 0 8px;color:var(--nf-ink);white-space:pre-wrap;word-break:break-word}' +
    '.nf-pop small,.nf-mut{color:var(--nf-mut);font-size:12px}' +
    '.nf-pop textarea,.nf-pop input{display:block;width:100%;border:1px solid #d1d5db;border-radius:8px;padding:9px 10px;font:14px/1.45 system-ui,sans-serif;color:var(--nf-ink);background:#fff}' +
    '.nf-pop textarea{min-height:110px;resize:vertical}' +
    '.nf-pop input{margin-bottom:8px}' +
    '.nf-pop textarea:focus,.nf-pop input:focus{outline:2px solid var(--nf-y);border-color:var(--nf-ink)}' +
    '.nf-row{display:flex;gap:8px;justify-content:flex-end;align-items:center;margin-top:10px;flex-wrap:wrap}' +
    '.nf-err{color:#b91c1c;font-size:12px;margin-top:8px}' +
    '.nf-pop .nf-btn{color:var(--nf-ink);border:1px solid var(--nf-line)}' +
    '.nf-pop .nf-btn--primary{background:var(--nf-ink);color:#fff;border-color:var(--nf-ink)}' +
    '.nf-pop .nf-btn--primary[disabled]{opacity:.4;pointer-events:none}' +
    '.nf-tag{display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:700;background:var(--nf-y);color:var(--nf-ink);margin-right:6px}' +
    '.nf-tag--done{background:var(--nf-g);color:#fff}' +
    '.nf-quote{border-left:3px solid var(--nf-line);padding:2px 0 2px 8px;margin:0 0 10px;color:var(--nf-mut);font-size:12px;max-height:3.2em;overflow:hidden}' +
    '.nf-panel{position:fixed;left:16px;bottom:72px;z-index:2147483001;width:340px;max-width:calc(100vw - 32px);max-height:min(60vh,520px);overflow:auto;background:#fff;border-radius:12px;border:1px solid var(--nf-line);box-shadow:0 16px 40px rgba(0,0,0,.3)}' +
    '@media (max-width:899px){.nf-panel{bottom:140px;left:12px}}' +
    '.nf-panel header{position:sticky;top:0;background:#fff;padding:12px 14px;border-bottom:1px solid var(--nf-line);display:flex;justify-content:space-between;align-items:center;gap:8px}' +
    '.nf-panel header b{font-size:14px}' +
    '.nf-panel ul{list-style:none;margin:0;padding:6px}' +
    '.nf-panel li button{all:unset;cursor:pointer;display:block;width:100%;padding:10px;border-radius:8px}' +
    '.nf-panel li button:hover,.nf-panel li button:focus-visible{background:#f3f4f6}' +
    '.nf-panel .nf-t{display:block;font-weight:600;color:var(--nf-ink);margin:2px 0}' +
    '.nf-panel .nf-empty{padding:16px 14px;color:var(--nf-mut)}' +
    '.nf-panel label{display:flex;gap:6px;align-items:center;font-size:12px;color:var(--nf-mut);cursor:pointer}' +
    '.nf-panel{width:400px;max-height:min(72vh,640px);overflow-x:hidden}' +
    '.nf-panel li button{box-sizing:border-box}' +
    '.nf-panel header{flex-wrap:wrap}' +
    '.nf-filters{display:flex;gap:6px;flex-wrap:wrap;width:100%}' +
    '.nf-filters button{all:unset;cursor:pointer;padding:5px 10px;border-radius:999px;border:1px solid var(--nf-line);font-size:12px;font-weight:600;color:var(--nf-ink)}' +
    '.nf-filters button[aria-pressed=true]{background:var(--nf-ink);border-color:var(--nf-ink);color:#fff}' +
    '.nf-filters button:focus-visible{outline:2px solid var(--nf-y)}' +
    '.nf-group{padding:4px 6px 6px}' +
    '.nf-group + .nf-group{border-top:1px solid var(--nf-line)}' +
    '.nf-group h5{margin:0;padding:10px 10px 4px;font:700 11px/1.3 system-ui,sans-serif;letter-spacing:.05em;text-transform:uppercase;color:var(--nf-mut);display:flex;justify-content:space-between;gap:8px}' +
    '.nf-group h5 em{font-style:normal;color:#b45309}' +
    '.nf-group ul{padding:0}' +
    '.nf-go{float:right;color:var(--nf-mut);font-size:12px;margin-left:8px}' +
    '.nf-pin--ask{background:#dc2626;color:#fff;animation:nf-pulse 1.6s ease-out infinite}' +
    '@keyframes nf-pulse{0%{box-shadow:0 2px 0 2px var(--nf-ink),0 0 0 0 rgba(220,38,38,.7)}100%{box-shadow:0 2px 0 2px var(--nf-ink),0 0 0 18px rgba(220,38,38,0)}}' +
    '.nf-tag--ask{background:#dc2626;color:#fff}' +
    '.nf-ask{position:fixed;left:50%;top:88px;transform:translateX(-50%);z-index:2147483000;display:flex;align-items:center;gap:10px;background:#b91c1c;color:#fff;padding:6px 6px 6px 16px;border-radius:999px;box-shadow:0 10px 28px rgba(0,0,0,.35);max-width:calc(100vw - 24px)}' +
    '.nf-ask__txt{font-weight:600;font-size:14px;line-height:1.25}' +
    '.nf-ask__dot{flex:none;width:10px;height:10px;border-radius:50%;background:#fff;animation:nf-blink 1.2s ease-in-out infinite}' +
    '@keyframes nf-blink{50%{opacity:.25}}' +
    '.nf-ask .nf-btn--view{background:#fff;color:#b91c1c}' +
    '.nf-ask .nf-btn--x{padding:8px 10px;color:#fff;opacity:.8}' +
    '@media (max-width:599px){.nf-ask{top:auto;bottom:140px;left:12px;right:12px;transform:none}.nf-ask__more{display:none}}' +
    'html.nf-picking .nf-ask{display:none}' +
    '.nf-reply{background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:10px 12px;margin:8px 0 10px}' +
    '.nf-reply b{display:block;font-size:12px;color:#b91c1c;margin-bottom:4px;text-transform:uppercase;letter-spacing:.04em}' +
    '.nf-reply p{margin:0}' +
    '.nf-reply--done{background:#f0fdf4;border-color:#bbf7d0}.nf-reply--done b{color:#15803d}' +
    '.nf-reply--info{background:#f9fafb;border-color:var(--nf-line)}.nf-reply--info b{color:var(--nf-mut)}' +
    '.nf-row--split{justify-content:space-between}' +
    '.nf-nav{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid var(--nf-line)}' +
    '.nf-pop .nf-nav .nf-btn{padding:6px 10px;font-size:12px}' +
    '.nf-pop .nf-btn--skip{background:#fef2f2;border-color:#fecaca;color:#b91c1c}' +
    '.nf-flash{animation:nf-flash 1.2s ease-out 2}' +
    '@keyframes nf-flash{0%{box-shadow:0 0 0 0 rgba(250,204,21,.9)}100%{box-shadow:0 0 0 18px rgba(250,204,21,0)}}'

  // ---------- helpers ----------
  function h(tag, attrs, kids) {
    var el = document.createElement(tag)
    if (attrs) for (var k in attrs) {
      if (k === 'text') el.textContent = attrs[k]
      else if (k === 'class') el.className = attrs[k]
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), attrs[k])
      else if (attrs[k] != null && attrs[k] !== false) el.setAttribute(k, attrs[k] === true ? '' : attrs[k])
    }
    ;(kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c) })
    return el
  }
  function ours(el) { return el && el.closest && el.closest('.nf-root') }
  function clean(s, n) { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return n && s.length > n ? s.slice(0, n - 1) + '…' : s }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k) || ''; localStorage.setItem(k, v) } catch (e) { return '' } }

  function cssPath(el) {
    var parts = []
    while (el && el.nodeType === 1 && el !== document.body && el !== document.documentElement) {
      if (el.id && /^[A-Za-z][\w-]*$/.test(el.id) && document.querySelectorAll('#' + el.id).length === 1) {
        parts.unshift('#' + el.id)
        break
      }
      var tag = el.tagName.toLowerCase(), i = 1, s = el
      while ((s = s.previousElementSibling)) if (s.tagName === el.tagName) i++
      parts.unshift(tag + ':nth-of-type(' + i + ')')
      el = el.parentElement
    }
    if (!parts.length || parts[0].charAt(0) !== '#') parts.unshift('body')
    return parts.join(' > ')
  }
  function describe(el) {
    var t = clean(el.getAttribute('aria-label') || el.alt || el.innerText || el.textContent, 90)
    var tag = el.tagName.toLowerCase()
    return t ? tag + ' — “' + t + '”' : tag
  }
  function visible(el) { var r = el.getBoundingClientRect(); return !!(r.width || r.height) }
  // innerText follows CSS (uppercase, hidden submenus); textContent doesn't — accept either, ignoring case
  function sameText(el, want, n) {
    want = want.toLowerCase().slice(0, n || 60)
    return [el.innerText, el.textContent].some(function (t) { return clean(t, 60).toLowerCase().slice(0, n || 60) === want })
  }
  function find(meta) {
    var el = null
    try { el = meta.sel ? document.querySelector(meta.sel) : null } catch (e) {}
    if (el && meta.text && !sameText(el, meta.text, 20)) {
      // the structure moved: try matching by text among visible same-tag elements
      var tag = (meta.sel.match(/([a-z0-9]+):nth-of-type\(\d+\)$/) || [])[1]
      if (tag) {
        var all = document.getElementsByTagName(tag)
        for (var i = 0; i < all.length; i++) if (all[i] !== el && visible(all[i]) && sameText(all[i], meta.text)) return all[i]
      }
    }
    return el
  }
  function docXY(el, fx, fy) {
    var r = el.getBoundingClientRect()
    if (!r.width && !r.height) return null
    return { x: r.left + scrollX + r.width * (fx == null ? 0.5 : fx), y: r.top + scrollY + r.height * (fy == null ? 0.5 : fy) }
  }

  // ---------- backend (Google Sheet via Apps Script) ----------
  function fromRow(r) {
    if (!r || r.ID === '' || r.ID == null) return null
    var st = String(r.Status || '').toLowerCase().trim()
    var it = {
      n: r.ID, note: String(r.Note || ''), done: st === 'done', ask: st === 'question',
      reply: String(r.Reply || '').trim(), user: clean(r.Name, 40), at: r.Created,
      meta: { path: String(r.Page || ''), sel: String(r.Selector || ''), text: String(r.Text || ''), x: Number(r.X), y: Number(r.Y) },
    }
    return it
  }
  function loadNotes(force) {
    try {
      var c = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null')
      if (!force && c && Date.now() - c.t < CACHE_MS) return Promise.resolve(c.list)
    } catch (e) {}
    return fetch(ENDPOINT, { redirect: 'follow' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() })
      .then(function (d) {
        var list = ((d && d.notes) || []).map(fromRow).filter(Boolean)
        try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), list: list })) } catch (e) {}
        return list
      })
  }
  function saveNote(payload) {
    // text/plain keeps it a "simple" request (no CORS preflight, which Apps Script doesn't answer)
    return fetch(ENDPOINT, { method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() })
      .then(function (d) { if (!d || !d.ok) throw new Error((d && d.error) || 'save_failed'); return d })
  }

  // ---------- UI ----------
  var root, addBtn, listBtn, countEl, pinsLayer, hl, hint, pop, panel
  var picking = false, notes = [], showPins = true, draftPin = null, loaded = false

  function build() {
    document.head.appendChild(h('style', { text: css }))
    root = h('div', { class: 'nf-root' })
    pinsLayer = h('div', { class: 'nf-pins' })
    addBtn = h('button', { class: 'nf-btn nf-btn--add', type: 'button', 'aria-pressed': 'false', onclick: togglePick }, ['＋ Add note'])
    countEl = h('span', { class: 'nf-count', text: '…' })
    listBtn = h('button', { class: 'nf-btn', type: 'button', 'aria-expanded': 'false', onclick: togglePanel }, ['Notes ', countEl])
    root.appendChild(pinsLayer)
    root.appendChild(h('div', { class: 'nf-bar', role: 'toolbar', 'aria-label': 'Review notes' }, [addBtn, listBtn]))
    document.body.appendChild(root)
  }

  var BLOCKED = ['mousedown', 'pointerdown', 'submit']
  function togglePick() { picking ? stopPick() : startPick() }
  function startPick() {
    closePop(); closePanel()
    picking = true
    addBtn.setAttribute('aria-pressed', 'true')
    addBtn.textContent = '✕ Cancel'
    document.documentElement.classList.add('nf-picking')
    hint = h('div', { class: 'nf-root' }, [h('div', { class: 'nf-hint', role: 'status', text: 'Click the spot you want to change — Esc to cancel' })])
    hl = h('div', { class: 'nf-hl nf-root' })
    document.body.appendChild(hint)
    document.body.appendChild(hl)
    document.addEventListener('mousemove', onMove, true)
    document.addEventListener('click', onPick, true)
    document.addEventListener('keydown', onKey, true)
    BLOCKED.forEach(function (t) { document.addEventListener(t, block, { capture: true, passive: false }) })
  }
  function stopPick() {
    picking = false
    addBtn.setAttribute('aria-pressed', 'false')
    addBtn.textContent = '＋ Add note'
    document.documentElement.classList.remove('nf-picking')
    if (hint) hint.remove()
    if (hl) hl.remove()
    hint = hl = null
    document.removeEventListener('mousemove', onMove, true)
    document.removeEventListener('click', onPick, true)
    document.removeEventListener('keydown', onKey, true)
    BLOCKED.forEach(function (t) { document.removeEventListener(t, block, { capture: true }) })
  }
  function block(e) { if (!ours(e.target)) { e.preventDefault(); e.stopPropagation() } }
  function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); stopPick() } }
  function onMove(e) {
    var el = e.target
    if (!hl || ours(el) || el === document.body || el === document.documentElement) { if (hl) hl.style.display = 'none'; return }
    var r = el.getBoundingClientRect()
    hl.style.display = 'block'
    hl.style.left = r.left + scrollX - 3 + 'px'
    hl.style.top = r.top + scrollY - 3 + 'px'
    hl.style.width = r.width + 6 + 'px'
    hl.style.height = r.height + 6 + 'px'
  }
  function onPick(e) {
    if (ours(e.target)) return
    e.preventDefault(); e.stopPropagation()
    var el = e.target
    if (el === document.documentElement) el = document.body
    var r = el.getBoundingClientRect()
    var fx = r.width ? Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) : 0.5
    var fy = r.height ? Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) : 0.5
    stopPick()
    compose(el, fx, fy, e.pageX, e.pageY)
  }

  function compose(el, fx, fy, px, py, prefix, reopen) {
    draftPin = h('span', { class: 'nf-pin nf-pin--new', 'aria-hidden': 'true', text: '+' })
    draftPin.style.left = px + 'px'
    draftPin.style.top = py + 'px'
    pinsLayer.hidden = false
    pinsLayer.appendChild(draftPin)
    var name = h('input', { type: 'text', placeholder: 'Your name', 'aria-label': 'Your name', maxlength: '80', autocomplete: 'name' })
    name.value = store(NAME_KEY)
    var ta = h('textarea', { placeholder: 'What should change here?', 'aria-label': 'Your note', maxlength: '4000' })
    var send = h('button', { class: 'nf-btn nf-btn--primary', type: 'button', disabled: true }, ['Save note'])
    var err = h('div', { class: 'nf-err', role: 'alert' })
    if (prefix) ta.value = prefix
    ta.addEventListener('input', function () { send.disabled = !ta.value.trim() || ta.value.trim() === (prefix || '').trim() })
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && ta.value.trim()) send.click() })
    send.addEventListener('click', function () {
      var who = clean(name.value, 80)
      if (who) store(NAME_KEY, who)
      var payload = {
        name: who, page: pagePath(), note: ta.value.trim(), element: describe(el), selector: cssPath(el),
        text: clean(el.innerText || el.textContent, 60), x: +fx.toFixed(3), y: +fy.toFixed(3),
        screen: innerWidth + '×' + innerHeight + (innerWidth < 900 ? ' mobile' : ' desktop'),
      }
      if (reopen != null) payload.reopen = reopen
      send.disabled = true
      send.textContent = 'Saving…'
      err.textContent = ''
      saveNote(payload).then(
        function (d) {
          try { sessionStorage.removeItem(CACHE_KEY) } catch (e) {}
          if (d.reopened != null) notes.forEach(function (o) { if (String(o.n) === String(d.reopened)) { o.done = false; o.ask = false } })
          notes.push({ n: d.id, note: payload.note, done: false, reply: '', ask: false, user: who, at: d.created, meta: { path: payload.page, sel: payload.selector, text: payload.text, x: payload.x, y: payload.y } })
          closePop()
          refreshCount()
          renderPins()
          var it = notes[notes.length - 1]
          if (it._pin) { it._pin.classList.add('nf-flash') }
        },
        function () {
          send.disabled = false
          send.textContent = 'Save note'
          err.textContent = 'Could not save. Check your connection and try again.'
        },
      )
    })
    openPop(px, py, [
      h('h4', { text: reopen != null ? 'Reply to #' + reopen + ' (reopens it)' : 'New note' }),
      h('div', { class: 'nf-quote', text: describe(el) }),
      name,
      ta,
      err,
      h('div', { class: 'nf-row' }, [h('button', { class: 'nf-btn', type: 'button', onclick: function () { closePop() } }, ['Cancel']), send]),
    ])
    setTimeout(function () { var f = name.value ? ta : name; f.focus(); if (f === ta) ta.setSelectionRange(ta.value.length, ta.value.length) }, 0)
  }

  function openPop(px, py, kids) {
    closePop(true)
    pop = h('div', { class: 'nf-pop nf-root', role: 'dialog', 'aria-label': 'Review note' }, kids)
    document.body.appendChild(pop)
    var w = pop.offsetWidth, hgt = pop.offsetHeight
    var x = Math.min(Math.max(scrollX + 12, px + 18), scrollX + innerWidth - w - 12)
    var y = py + 18
    if (y + hgt > scrollY + innerHeight - 12) y = Math.max(scrollY + 12, py - hgt - 18)
    pop.style.left = x + 'px'
    pop.style.top = y + 'px'
    document.addEventListener('keydown', popKey, true)
    setTimeout(function () { document.addEventListener('mousedown', popOutside, true) }, 0)
  }
  function popKey(e) { if (e.key === 'Escape') closePop() }
  function popOutside(e) { if (pop && !pop.contains(e.target) && !(e.target.closest && e.target.closest('.nf-pin'))) closePop() }
  function closePop(keepDraft) {
    if (pop) pop.remove()
    pop = null
    if (keepDraft !== true && draftPin) { draftPin.remove(); draftPin = null }
    document.removeEventListener('keydown', popKey, true)
    document.removeEventListener('mousedown', popOutside, true)
    if (pinsLayer) pinsLayer.hidden = !showPins && !draftPin
  }

  function tagFor(it, numbered) {
    return h('span', { class: 'nf-tag' + (it.done ? ' nf-tag--done' : it.ask ? ' nf-tag--ask' : ''), text: it.done ? 'Done' : it.ask ? 'Question for you' : numbered ? '#' + it.n : 'Open' })
  }
  // navegação entre notas: perguntas e notas abertas formam uma fila só ("to review", perguntas primeiro);
  // as feitas, outra. O revisor pode pular uma pergunta que não sabe responder agora e seguir para a próxima
  function byPage(a, b) {
    var pa = a.meta.path || '/', pb = b.meta.path || '/'
    return (pa < pb ? -1 : pa > pb ? 1 : 0) || a.n - b.n
  }
  function siblings(it) {
    if (it.done) return notes.filter(function (i) { return i.done }).sort(byPage)
    return notes.filter(function (i) { return !i.done }).sort(function (a, b) { return (b.ask ? 1 : 0) - (a.ask ? 1 : 0) || byPage(a, b) })
  }
  function goTo(it) {
    closePop()
    if ((it.meta.path || '/') === pagePath()) return focusNote(it, true)
    location.href = hrefFor(it)
  }
  function navRow(it) {
    var list = siblings(it)
    var i = list.indexOf(it)
    if (list.length < 2 || i < 0) return null
    var prev = list[(i - 1 + list.length) % list.length], next = list[(i + 1) % list.length]
    function where(o) { return (o.meta.path || '/') === pagePath() ? '' : ' · ' + pageLabel(o.meta.path) }
    function name(o) { return (o.ask ? 'question' : 'note') + ' #' + o.n + where(o) }
    return h('div', { class: 'nf-nav' }, [
      h('button', { class: 'nf-btn', type: 'button', title: 'Previous: ' + name(prev), onclick: function () { goTo(prev) } }, ['‹ Prev']),
      h('span', { class: 'nf-mut', text: (i + 1) + ' of ' + list.length + (it.done ? ' done' : ' to review') }),
      h('button', { class: 'nf-btn' + (it.ask ? ' nf-btn--skip' : ''), type: 'button', title: (it.ask ? 'Skip for now. Next: ' : 'Next: ') + name(next), onclick: function () { goTo(next) } }, [it.ask ? 'Skip · Next ›' : 'Next ›']),
    ])
  }
  function showNote(it, px, py) {
    var when = it.at ? new Date(it.at) : null
    var meta = h('small', { text: [it.user, when && !isNaN(when) ? when.toLocaleDateString('en-US') : ''].filter(Boolean).join(' · ') })
    var el = find(it.meta)
    // the reviewer's reply lands next to the original pin and reopens the original note
    function reply() { compose(el, Math.min(1, (it.meta.x || 0.5) + 0.04), it.meta.y, px, py, 'Re #' + it.n + ': ', it.n) }
    if (it.ask)
      return openPop(px, py, [
        h('h4', {}, [tagFor(it), '#' + it.n]),
        h('div', { class: 'nf-reply' }, [h('b', { text: 'Question from the web team' }), h('p', { text: it.reply })]),
        h('div', { class: 'nf-quote', text: it.note }),
        h('div', { class: 'nf-row nf-row--split' }, [
          h('span', { class: 'nf-mut', text: 'Your answer is saved as a new note.' }),
          el ? h('button', { class: 'nf-btn nf-btn--primary', type: 'button', onclick: reply }, ['Answer']) : null,
        ]),
        navRow(it),
      ])
    if (it.done)
      return openPop(px, py, [
        h('h4', {}, [tagFor(it), '#' + it.n]),
        h('div', { class: 'nf-quote', text: it.note }),
        h('div', { class: 'nf-reply nf-reply--done' }, [h('b', { text: 'What we did' }), h('p', { text: it.reply || 'Marked as done.' })]),
        h('div', { class: 'nf-row nf-row--split' }, [
          meta,
          el ? h('button', { class: 'nf-btn', type: 'button', title: 'Add a reply and move this request back to open', onclick: reply }, ['Not quite? Reopen']) : null,
        ]),
        navRow(it),
      ])
    openPop(px, py, [
      h('h4', {}, [tagFor(it), '#' + it.n]),
      h('p', { text: it.note }),
      it.reply ? h('div', { class: 'nf-reply nf-reply--info' }, [h('b', { text: 'Last reply from the web team' }), h('p', { text: it.reply })]) : null,
      meta,
      navRow(it),
    ])
  }

  function here() { var p = pagePath(); return notes.filter(function (i) { return i.meta.path === p }) }

  function renderPins() {
    if (!pinsLayer) return
    Array.prototype.slice.call(pinsLayer.querySelectorAll('.nf-pin:not(.nf-pin--new)')).forEach(function (p) { p.remove() })
    pinsLayer.hidden = !showPins && !draftPin
    here().forEach(function (it) {
      var el = find(it.meta)
      var pos = el && docXY(el, it.meta.x, it.meta.y)
      it._pos = pos
      it._pin = null
      if (!pos) return
      var pin = h('button', { class: 'nf-pin' + (it.done ? ' nf-pin--done' : it.ask ? ' nf-pin--ask' : ''), type: 'button', 'aria-label': 'Note #' + it.n + (it.done ? ' (done)' : it.ask ? ' (question for you)' : ''), title: clean(it.ask ? it.reply : it.note, 80), text: it.done ? '✓' : it.ask ? '?' : String(it.n) })
      pin.style.left = pos.x + 'px'
      pin.style.top = pos.y + 'px'
      pin.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); showNote(it, pos.x, pos.y) })
      it._pin = pin
      pinsLayer.appendChild(pin)
    })
  }

  // nome legível da página a partir do caminho: /shop/metal-roofing/standing-seam-panel/ -> Shop › Metal Roofing › Standing Seam Panel
  function pageLabel(p) {
    if (!p || p === '/') return 'Home'
    return p.split('/').filter(Boolean).map(function (s) {
      return s.replace(/-/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase() })
    }).join(' › ')
  }
  var FILTERS = [
    ['all', 'All', function () { return true }],
    ['ask', 'Questions', function (i) { return i.ask }],
    ['open', 'Open', function (i) { return !i.done && !i.ask }],
    ['done', 'Done', function (i) { return i.done }],
  ]
  var filter = store('nf_filter') || 'all'
  function rank(i) { return i.ask ? 0 : i.done ? 2 : 1 }

  function togglePanel() { panel ? closePanel() : openPanel() }
  function closePanel() { if (panel) panel.remove(); panel = null; if (listBtn) listBtn.setAttribute('aria-expanded', 'false') }
  // painel com as notas de TODAS as páginas, agrupadas por página (a atual primeiro); clicar leva até a nota
  function openPanel() {
    closePop()
    var cur = pagePath()
    var pass = (FILTERS.filter(function (f) { return f[0] === filter })[0] || FILTERS[0])[2]
    var openN = notes.filter(function (i) { return !i.done }).length
    var toggle = h('input', { type: 'checkbox' })
    toggle.checked = showPins
    toggle.addEventListener('change', function () { showPins = toggle.checked; renderPins() })
    var chips = FILTERS.map(function (f) {
      var n = notes.filter(f[2]).length
      return h('button', { type: 'button', 'aria-pressed': String(filter === f[0]), onclick: function () { filter = f[0]; store('nf_filter', filter); closePanel(); openPanel() } }, [f[1] + ' ' + n])
    })
    var groups = {}, order = []
    notes.filter(pass).forEach(function (it) {
      var p = it.meta.path || '/'
      if (!groups[p]) { groups[p] = []; order.push(p) }
      groups[p].push(it)
    })
    order.sort(function (a, b) { return (a === cur ? -1 : b === cur ? 1 : 0) || (a < b ? -1 : a > b ? 1 : 0) })
    var body = order.map(function (p) {
      var list = groups[p].sort(function (a, b) { return rank(a) - rank(b) || a.n - b.n })
      var ul = h('ul')
      list.forEach(function (it) {
        var away = p !== cur
        ul.appendChild(h('li', {}, [h('button', { type: 'button', title: away ? 'Go to ' + pageLabel(p) : 'Show on this page', onclick: function () {
          if (!away) return focusNote(it, true)
          closePanel()
          location.href = hrefFor(it)
        } }, [
          away ? h('span', { class: 'nf-go', 'aria-hidden': 'true', text: 'Go →' }) : null,
          tagFor(it, true),
          it.ask || it.done ? h('span', { class: 'nf-mut', text: '#' + it.n }) : null,
          h('span', { class: 'nf-t', text: clean(it.note, 140) }),
          it.reply ? h('span', { class: 'nf-mut', text: (it.ask ? 'Question: ' : it.done ? 'Done: ' : 'Reply: ') + clean(it.reply, 110) }) : null,
          !away && !it._pos ? h('span', { class: 'nf-mut', text: 'Element not found on this page anymore' }) : null,
        ])]))
      })
      return h('div', { class: 'nf-group' }, [h('h5', {}, [pageLabel(p), p === cur ? h('em', { text: 'This page' }) : null]), ul])
    })
    panel = h('div', { class: 'nf-panel nf-root', role: 'dialog', 'aria-label': 'All review notes' }, [
      h('header', {}, [h('b', { text: 'All notes · ' + openN + ' open' }), h('label', {}, [toggle, 'Show pins']), h('div', { class: 'nf-filters' }, chips)]),
    ].concat(body.length ? body : [h('div', { class: 'nf-empty', text: !loaded ? 'Loading notes…' : notes.length ? 'No notes match this filter.' : 'No notes yet. Use “Add note” to leave one.' })]))
    document.body.appendChild(panel)
    listBtn.setAttribute('aria-expanded', 'true')
  }
  function focusNote(it, open) {
    closePanel()
    showPins = true
    renderPins()
    // elemento não existe mais nesta página: abre a nota no topo da tela mesmo assim
    if (!it._pos) { if (open) showNote(it, scrollX + Math.max(12, innerWidth / 2 - 165), scrollY + 90); return }
    scrollTo({ top: Math.max(0, it._pos.y - innerHeight / 3), behavior: 'smooth' })
    if (it._pin) { it._pin.classList.remove('nf-flash'); void it._pin.offsetWidth; it._pin.classList.add('nf-flash') }
    if (open) setTimeout(function () { renderPins(); if (it._pos) showNote(it, it._pos.x, it._pos.y) }, 700)
  }

  // ---------- questions for the reviewer: banner on every page ----------
  var askBar
  function hrefFor(it) { return BASE + it.meta.path + '#nf-' + it.n }
  function renderAsk() {
    if (askBar) askBar.remove()
    askBar = null
    var asks = notes.filter(function (i) { return i.ask })
    var key = asks.map(function (i) { return i.n }).join(',')
    if (!asks.length || store('nf_ask_hide') === key) return
    var first = asks.filter(function (i) { return i.meta.path === pagePath() })[0] || asks[0]
    var n = asks.length
    askBar = h('div', { class: 'nf-root' }, [h('div', { class: 'nf-ask', role: 'status' }, [
      h('span', { class: 'nf-ask__dot', 'aria-hidden': 'true' }),
      h('span', { class: 'nf-ask__txt' }, [n + (n > 1 ? ' questions need' : ' question needs') + ' your answer', h('span', { class: 'nf-ask__more', text: ' · from the web team' })]),
      h('a', { class: 'nf-btn nf-btn--view', href: hrefFor(first), onclick: function (e) {
        if (first.meta.path !== pagePath()) return
        e.preventDefault(); focusNote(first, true)
      } }, [n > 1 ? 'See first' : 'See it']),
      h('button', { class: 'nf-btn nf-btn--x', type: 'button', 'aria-label': 'Hide until there is a new question', title: 'Hide', onclick: function () { store('nf_ask_hide', key); renderAsk() } }, ['✕']),
    ])])
    document.body.appendChild(askBar)
  }
  function fromHash() {
    var m = location.hash.match(/^#nf-(\d+)$/)
    if (!m) return
    var it = here().filter(function (i) { return String(i.n) === m[1] })[0]
    if (it) setTimeout(function () { focusNote(it, true) }, 600)
  }

  function refreshCount() {
    var openAll = notes.filter(function (i) { return !i.done }).length
    var openHere = here().filter(function (i) { return !i.done }).length
    countEl.textContent = String(openAll)
    renderAsk()
    countEl.title = openAll + ' open on all pages · ' + openHere + ' on this page · ' + notes.length + ' total'
  }

  function init() {
    build()
    loadNotes().then(
      function (l) { notes = l; loaded = true; refreshCount(); renderPins(); fromHash(); if (panel) { closePanel(); openPanel() } },
      function () { countEl.textContent = '!'; countEl.title = 'Could not load notes' },
    )
    // pins follow layout changes (fonts, images, scroll-in animations, resize)
    var t
    function relayout() { clearTimeout(t); t = setTimeout(renderPins, 120) }
    addEventListener('resize', relayout)
    addEventListener('load', relayout)
    if (window.ResizeObserver) new ResizeObserver(relayout).observe(document.body)
    setTimeout(relayout, 1500)
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init)
  else init()
})()
