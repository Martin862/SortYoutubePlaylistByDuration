/* jshint esversion: 8 */
// ==UserScript==
// @name              Sort YouTube Playlist by Duration
// @namespace         https://github.com/KohGeek/SortYoutubePlaylistByDuration
// @version           3.2.5
// @description       Sort an editable YouTube playlist (Watch-Later, etc.) by video length.
// @author            KohGeek
// @match             http://*.youtube.com/*
// @match             https://*.youtube.com/*
// @require           https://greasyfork.org/scripts/374849-library-onelementready-es7/code/Library%20%7C%20onElementReady%20ES7.js
// @run-at            document-start
// ==/UserScript==

/*──────── 1. SETTINGS ────────*/
const debug       = false;
let   scrollDelay = 600;                   // ms between incremental scrolls
let   sortMode    = 'asc';                 // 'asc' | 'desc'
let   preloadAll  = true;                  // true = load full list first
let   stopSort    = false;

/* current selectors */
const SEL_DRAG   = 'ytd-playlist-video-renderer yt-icon#reorder';
const SEL_ANCHOR = 'ytd-playlist-video-renderer a#thumbnail';
const SEL_STATS  = '.metadata-stats';

/*──────── 2. CSS & UI ────────*/
const css = `
  .sort-playlist-div{font-size:12px;padding:3px 1px}
  .sort-button-wl{border:1px #a0a0a0;border-radius:2px;padding:3px;cursor:pointer}
  .sort-button-wl-default{background:#30d030}.sort-button-wl-stop{background:#d03030}
  .sort-button-wl-default:active{background:#209020}.sort-button-wl-stop:active{background:#902020}
  .sort-log{padding:3px;margin-top:3px;border-radius:2px;background:#202020;color:#e0e0e0}
  .sort-margin-right-3px{margin-right:3px}
`;
const logDiv = document.createElement('div');
const log    = m => { logDiv.textContent = m; if (debug) console.log(m); };

/*──────── 3. HELPERS ────────*/
const fire = (e, el, x, y) =>
  el.dispatchEvent(new MouseEvent(e, { view: window, bubbles: true, cancelable: true, clientX: x, clientY: y }));

function drag(from, to) {
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect(),
        x1 = (a.left + a.right) >> 1, y1 = (a.top + a.bottom) >> 1,
        x2 = (b.left + b.right) >> 1, y2 = (b.top + b.bottom) >> 1;

  ['mousemove', 'mouseenter', 'mouseover', 'mousedown', 'dragstart', 'drag', 'mousemove']
    .forEach(ev => fire(ev, from, x1, y1));
  ['drag', 'mousemove', 'mouseenter', 'dragenter', 'mouseover', 'dragover']
    .forEach(ev => fire(ev, to, x2, y2));
  ['drop', 'dragend', 'mouseup']
    .forEach(ev => fire(ev, from, x2, y2));
}

/* incremental scroll that actually loads rows */
async function autoScroll() {
  const scroller = document.scrollingElement;
  let previous   = -1;
  while (!stopSort) {
    scroller.scrollBy({ top: window.innerHeight * 0.9, behavior: 'instant' });
    await new Promise(r => setTimeout(r, scrollDelay));
    if (scroller.scrollTop === previous) break;   // bottom reached
    previous = scroller.scrollTop;
  }
}

const playlistCount = () => {
  const t = document.querySelector(SEL_STATS)?.textContent || '';
  const m = t.match(/([\d.,]+)\s+videos?/i);
  return m ? parseInt(m[1].replace(/[.,]/g, ''), 10) : 0;
};
const arrays = () => ({
  handles: document.querySelectorAll(SEL_DRAG),
  thumbs : document.querySelectorAll(SEL_ANCHOR)
});

/*──────── 4. SORTING ────────*/
function sortChunk(thumbs, handles, total) {
  if (handles.length !== total || thumbs.length !== total) { log('Waiting for playlist to load…'); return 0; }

  const vids = [];
  for (let i = 0; i < total; i++) {
    const p = thumbs[i].querySelector('#text')?.innerText.trim().split(':').reverse() || [];
    let s   = sortMode === 'asc' ? Number.MAX_SAFE_INTEGER : -1;
    if (p.length > 1) s = (+p[0]) + (+p[1]) * 60 + (+p[2] || 0) * 3600;
    vids.push({ h: handles[i], s, o: i });
  }
  vids.sort((a, b) => sortMode === 'asc' ? a.s - b.s : b.s - a.s);

  for (let i = 0; i < vids.length; i++) {
    if (vids[i].o !== i) { log(`Drag ${vids[i].o} → ${i}`); drag(vids[i].h, vids.find(v => v.o === i).h); return i + 1; }
    if (stopSort) break;
  }
  return vids.length;
}

async function sortPlaylist() {
  stopSort = false;
  let target = playlistCount();
  let { handles } = arrays();
  let total = handles.length, retries = 0;

  /* preload */
  while (preloadAll && target && total < target && !stopSort) {
    log(`Loading more videos – ${total}/${target}`);
    if (++retries > 10) { log('Scrolling exhausted, continuing…'); break; }
    await autoScroll();
    ({ handles } = arrays()); total = handles.length;
  }
  if (!target) target = total;
  log(`${total} videos loaded.`);

  /* sort loop */
  let done = 0;
  while (done < total && !stopSort) {
    const { handles: h, thumbs: t } = arrays();
    done = sortChunk(t, h, total);
    if (done === 0) await autoScroll();
    await new Promise(r => setTimeout(r, scrollDelay * 4));
  }
  log(stopSort ? 'Sort cancelled.' : `Sort complete – ${done} videos processed.`);
  stopSort = false;
}

/*──────── 5. UI ────────*/
function addCss() { const s = document.createElement('style'); s.textContent = css; document.head.appendChild(s); }

/* Mount exactly like your first version: inside div.thumbnail-and-metadata-wrapper */
function injectUI() {
  if (document.querySelector('.sort-playlist')) return;

  const wrap = document.createElement('div');
  wrap.className = 'sort-playlist sort-playlist-div';
  wrap.style.paddingBottom = '16px';  // match the original spacing
  wrap.innerHTML = `
    <div class="sort-playlist-div sort-playlist-button"></div>
    <div class="sort-playlist-div sort-playlist-select"></div>
  `;

  const slot = document.querySelector('div.thumbnail-and-metadata-wrapper');
  if (slot) {
    slot.appendChild(wrap);  // append (not prepend) to mirror the original placement
  } else {
    // fallback to header if YouTube tweaks the DOM
    document.querySelector('ytd-playlist-header-renderer')?.appendChild(wrap);
  }

  const mkBtn = (txt, fn, red = false) => {
    const b = document.createElement('button');
    b.className = `style-scope sort-button-wl ${red ? 'sort-button-wl-stop' : 'sort-button-wl-default'} sort-margin-right-3px`;
    b.textContent = txt; b.onclick = fn;
    wrap.querySelector('.sort-playlist-button').appendChild(b);
  };
  mkBtn('Sort videos', sortPlaylist);
  mkBtn('Stop sort', () => { stopSort = true; }, true);

  const mkSel = (opts, onchange) => {
    const s = document.createElement('select'); s.className = 'style-scope sort-margin-right-3px';
    opts.forEach(o => { const op = document.createElement('option'); op.value = o.value; op.textContent = o.label; s.appendChild(op); });
    s.onchange = e => onchange(e.target.value);
    wrap.querySelector('.sort-playlist-select').appendChild(s);
  };
  mkSel([{ value: 'asc', label: 'Shortest first' }, { value: 'desc', label: 'Longest first' }], v => sortMode = v);
  mkSel([{ value: true, label: 'Sort all' }, { value: false, label: 'Sort only loaded' }], v => preloadAll = (v === 'true'));

  const n = document.createElement('div'); n.className = 'sort-playlist-div sort-margin-right-3px'; n.textContent = 'Scroll retry time (ms)';
  const input = document.createElement('input'); input.type = 'number'; input.value = scrollDelay; input.oninput = e => scrollDelay = +e.target.value;
  n.appendChild(input); wrap.appendChild(n);

  logDiv.className = 'style-scope sort-log'; logDiv.textContent = 'Ready.'; wrap.appendChild(logDiv);
}

/*──────── 6. BOOTSTRAP ────────*/
function init() { if (location.pathname.includes('playlist')) injectUI(); }
function spaHook() {
  const nav = window.navigation;
  if (nav && nav.addEventListener) {
    nav.addEventListener('navigate', e => {
      if (new URL(e.destination.url).pathname.includes('playlist')) injectUI();
    });
  }
}
onElementReady('ytd-playlist-header-renderer', false, () => { addCss(); init(); });
spaHook();
