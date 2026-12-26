// The open volume is a projection of two boards and a variable stack of leaves.
// Text stays in the DOM for selection, keyboard input, search and accessibility.
const root = document.documentElement;
const layout = document.querySelector('.layout');
const nav = document.getElementById('modeNav');
const desktop = matchMedia('(min-width: 768px)');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const active = () => desktop.matches && root.dataset.betaLayout === 'book';
const style = document.createElement('link');
style.rel = 'stylesheet';
style.href = new URL('../css/book-reader.css' + new URL(import.meta.url).search, import.meta.url);
document.head.append(style);
const limit = (v, min, max) => Math.min(max, Math.max(min, v));
const pi = Math.PI;

// Distance from the hinge, normalized to one board. The joint dips into the
// spine, the signatures arch up and the fore-edge relaxes toward the board.
function lift(u, stack) {
  return (1 - Math.exp(-u * 15)) * (5 + 12 * stack + 8 * Math.sin(u * pi)) - 6 * u;
}

function bendMap(id, begin, end, progress) {
  const map = document.createElement('canvas');
  map.width = Math.ceil(layout.clientWidth * devicePixelRatio * (end-begin)/1.72);
  map.height = 2;
  const ctx = map.getContext('2d');
  const pixels = ctx.createImageData(map.width, 2);
  for (let i = 0; i < map.width; i++) {
    const x = begin + (end - begin) * i / (map.width - 1);
    const z = lift(Math.abs(x), x < 0 ? progress : 1 - progress);
    const dy = (z - 14) * .56;
    for (let row = 0; row < 2; row++) {
      const base = Math.floor(dy * devicePixelRatio) / devicePixelRatio;
      pixels.data.set([128, Math.round(127.5 + base * 255 / 28), Math.round((dy-base) * devicePixelRatio * 255), 255], 4 * (row * map.width + i));
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
  svg.innerHTML = '<defs><filter id="' + id + '" x="0%" y="-5%" width="100%" height="110%" color-interpolation-filters="sRGB">' +
    '<feImage preserveAspectRatio="none" result="heightMap"/><feDisplacementMap in="SourceGraphic" in2="heightMap" scale="28" xChannelSelector="R" yChannelSelector="G" result="lower"/>' +
    '<feOffset in="lower" dy="-' + (1/devicePixelRatio) + '" result="upper"/>' +
    '<feColorMatrix in="heightMap" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0" result="weight"/>' +
    '<feComposite in="lower" in2="weight" operator="out" result="a"/><feComposite in="upper" in2="weight" operator="in" result="b"/>' +
    '<feComposite in="a" in2="b" operator="arithmetic" k2="1" k3="1"/></filter></defs>';
  svg.querySelector('feImage').setAttribute('href', map.toDataURL());
  const previous = document.getElementById(id)?.closest('svg');
  if (previous) previous.replaceWith(svg);
  else document.body.append(svg);
}

function bindVolume(spread, front) {
  const canvas = document.createElement('canvas');
  canvas.className = 'book-projection';
  canvas.setAttribute('aria-hidden', 'true');
  spread.prepend(canvas);
  const ctx = canvas.getContext('2d');
  let key;
  function draw(progress) {
    if (!active() || !canvas.clientWidth || !ctx) return;
    const scale = Math.min(3, Math.max(1.5, devicePixelRatio));
    const w = Math.round(canvas.clientWidth * scale / 2) * 2;
    const h = Math.round(canvas.clientHeight * scale);
    const nextKey = [w, h, progress].join('-');
    if (key === nextKey) return;
    key = nextKey;
    canvas.width = w;
    canvas.height = h;
    const half = spread.clientWidth / 2, height = spread.clientHeight;
    ctx.setTransform(scale,0,0,scale,w/2,h*.097/1.24);
    const grain = document.createElement('canvas');
    grain.width = grain.height = 180;
    const gc = grain.getContext('2d'), noise = gc.createImageData(180,180);
    let seed = 352;
    for (let i=0;i<noise.data.length;i+=4) {
      seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
      noise.data.set([78,36,10,seed>>>27],i);
    }
    gc.putImageData(noise,0,0);
    const texture = ctx.createPattern(grain,'repeat');
    function ramp(width, stops) {
      const fill = ctx.createLinearGradient(0,0,width,0);
      for (const [offset,color] of stops) fill.addColorStop(offset,color);
      return fill;
    }
    ctx.fillStyle = ramp(25,[[0,'#281310'],[.5,'#6a3429'],[1,'#27120e']]);
    ctx.beginPath();
    ctx.roundRect(-24,-17,48,height+70,18);
    ctx.fill();
    for (const sign of [-1,1]) {
      ctx.save();
      ctx.scale(sign,1);
      const stack = sign < 0 ? progress : 1-progress;
      const width = half+12, depth = 5+18*stack;
      const curve = u => (14-lift(u,stack))*.56;
      const edge = height+10+curve(1);
      spread.style.setProperty(sign<0?'--corner-l':'--corner-r', (height-edge)+'px');
      // Rounded leather boards with a recessed joint and two gilt fillets.
      const board = new Path2D();
      const outer = width+31;
      board.moveTo(6,-12);
      board.bezierCurveTo(32,-32,half*.65,-34,outer-14,-29);
      board.quadraticCurveTo(outer,-29,outer,-16);
      board.lineTo(outer,height+35);
      board.quadraticCurveTo(outer,height+49,outer-14,height+49);
      board.bezierCurveTo(half*.75,height+47,40,height+37,6,height+49);
      board.closePath();
      for (let i=8;i>=0;i--) {
        ctx.save();
        ctx.translate(0,i);
        ctx.fillStyle = i ? (i===5?'#81472c':'#2d1210') : ramp(outer,[[0,'#341718'],[.06,'#81412b'],[.35,'#552027'],[.96,'#682a22'],[1,'#361711']]);
        ctx.fill(board);
        ctx.restore();
      }
      ctx.fillStyle = texture;
      ctx.fill(board);
      for (const [line,color] of [[3,'#371614'],[1,'#b1854c']]) {
        ctx.lineWidth=line;
        ctx.strokeStyle=color;
        ctx.stroke(board);
      }
      ctx.save();
      ctx.translate(6,6);
      ctx.scale((outer-13)/outer,(height+63)/(height+77));
      ctx.stroke(board);
      ctx.setLineDash([2,3]);
      ctx.translate(-3,3);
      ctx.stroke(board);
      ctx.restore();
      // Brass guards wrap the exposed corners of each board.
      for (const lower of [false,true]) {
        ctx.save();
        ctx.translate(outer-1,lower ? height+48 : -28);
        ctx.scale(-1,lower ? -1 : 1);
        const guard = new Path2D('M0 51 L0 13 Q0 0 13 0 L51 0 Q44 10 32 9 Q12 9 9 32 Q10 44 0 51');
        ctx.fillStyle = ramp(48,[[0,'#97602f'],[.18,'#ebc886'],[.4,'#9d6833'],[.85,'#d2ad60'],[1,'#74401c']]);
        ctx.fill(guard);
        ctx.strokeStyle = '#633a1c';
        ctx.stroke(guard);
        for (const [x,y] of [[5,29],[29,5],[9,9]]) {
          ctx.beginPath(); ctx.arc(x,y,1.6,0,pi*2);
          ctx.fillStyle='#fff0ba'; ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      }
      // Each leaf follows the same surface used for the ink displacement.
      for (let i=Math.ceil(depth);i>=0;i--) {
        const page = new Path2D();
        const end = width+i*.76;
        const y = u => curve(u)+i*(.42+.58*u);
        for (let k=0;k<=100;k++) page.lineTo(end*k/100,y(k/100)-10);
        page.lineTo(end,height+10+y(1));
        for (let k=99;k>=0;k--) page.lineTo(end*k/100,height+10+y(k/100));
        page.closePath();
        ctx.fillStyle = i ? ['#93683d','#d5b67b','#ead5a1','#b08b5c','#e7c68f'][i%5] :
          ramp(width,[[0,'#805a38'],[.009,'#a88458'],[.035,'#cfb17d'],[.1,sign<0?'#ead3a2':'#f1dbb0'],[.29,'#fff2cf'],[.78,'#f9e9c5'],[.97,'#eed8a8'],[1,'#d8b680']]);
        if (i===Math.ceil(depth)) { ctx.shadowColor='#1b0806'; ctx.shadowBlur=9*scale; ctx.shadowOffsetY=5*scale; }
        ctx.fill(page);
        ctx.shadowColor='transparent';
        if (!i) {
          ctx.fillStyle=texture;
          ctx.globalAlpha=.46;
          ctx.fill(page);
          ctx.globalAlpha=1;
          ctx.strokeStyle='#99704188';
          ctx.stroke(page);
        }
      }
      ctx.restore();
    }
    if (!front) for (const button of nav.querySelectorAll('[data-leaf]')) {
      const x = parseFloat(button.style.left)/50-1;
      const z = lift(Math.abs(x)*half/(half+12),x<0?progress:1-progress);
      button.style.setProperty('--seam',(10+(z-14)*.56)+'px');
    }
    spread.classList.add('book-bound');
    if (!front) {
      bendMap('bend-verso', -.86, -.06, progress);
      bendMap('bend-recto', .06, .86, progress);
      bendMap('bend-spread', -.86, .86, progress);
    }
  }
  const refresh = () => draw(front ? .08 : position);
  new ResizeObserver(refresh).observe(canvas);
  refresh();
  return draw;
}

// Woven silk. Sample a folded height field, then compute Lambert diffuse and
// anisotropic microfacet highlights using the warp and weft as tangent axes.
function shadeRibbon(canvas, dye, angle, seed) {
  const w = canvas.width, h = canvas.height;
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(w, h);
  const ca = Math.cos(angle), sa = Math.sin(angle);
  const lx = -.41 * ca - .75 * sa;
  const ly = -.52;
  const lz = .75 * ca - .41 * sa;
  const hx = lx - sa, hy = ly, hz = lz + ca;
  const hl = Math.hypot(hx, hy, hz);
  for (let y = 0; y < h; y++) {
    const v = y/h;
    const sy = .24 * Math.sin(4.2*v + seed) + .44 * Math.exp(-((v - .76)**2)/.005);
    for (let x = 0; x < w; x++) {
      const u = x/w;
      const edge = Math.min(u, 1-u);
      const cord = edge < .042;
      const sx = .22 * Math.cos(u*6.28 + seed) + .065 * Math.sin(u*23 + v*3) + (cord ? .28 : .065) * Math.sin(x*2.5);
      const n = Math.hypot(sx, sy, 1);
      const nl = Math.max(0, (sx*lx + sy*ly + lz)/n);
      const nh = Math.max(.02, (sx*hx + sy*hy + hz)/(n*hl));
      const tx = (hx - sx * hz) / (hl * Math.hypot(1,sx));
      const ty = (hy - sy * hz) / (hl * Math.hypot(1,sy));
      const gloss = Math.exp(-((tx/.48)**2 + (ty/.18)**2)/(nh*nh));
      const weave = .95 + .05 * Math.cos(x*pi + Math.floor(y/2)*pi) + .03*Math.sin(y*2);
      const base = cord ? [180,125,54] : dye;
      const i = (y*w+x)*4;
      for (let c = 0; c < 3; c++) pixels.data[i+c] = weave * (base[c]*(.38+.74*nl) + [52,42,29][c]*gloss*nl);
      pixels.data[i+3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
}

const dyes = [[41,81,75],[47,64,91],[100,57,47],[64,52,89],[61,76,49],[68,48,58],[65,54,40]];
const silk = new WeakMap();
function ribbon(button, index, side, current, fraction) {
  let canvas = silk.get(button);
  if (!canvas) {
    canvas = document.createElement('canvas');
    canvas.width = 100;
    canvas.height = 78;
    canvas.setAttribute('aria-hidden','true');
    button.prepend(canvas);
    silk.set(button, canvas);
  }
  const distance = 6 + index * 6.6;
  const angle = fraction * pi;
  const x = 50 + Math.cos(angle) * distance;
  button.style.left = x + '%';
  const height = Math.sin(angle) * 22;
  button.style.transform = 'translate(-50%,' + (-height) + 'px) scaleX(' + Math.max(.045,Math.abs(Math.cos(angle))) + ') rotate(' + ((index%3-1)*2) + 'deg)';
  button.dataset.leaf = side;
  button.toggleAttribute('data-current',current);
  const facing = angle > pi/2 ? angle - pi : angle;
  shadeRibbon(canvas, current ? [125,35,44] : dyes[index % dyes.length], facing, index * 1.41);
}

let position = .08;
const paint = bindVolume(layout, false);
const home = document.querySelector('.home-inner');
if (home) bindVolume(home, true);
let frame, last = -1;
function arrange() {
  if (!active()) return;
  const buttons = [...nav.querySelectorAll('.mode-btn,.beta-world-bookmark')];
  const world = layout.classList.contains('beta-world-open');
  const selected = world ? buttons.length-1 : Math.max(0,buttons.findIndex(b => b.classList.contains('active')));
  if (!buttons.length || (last === selected && nav.dataset.bound === 'true')) return;
  const old = last;
  last = selected;
  nav.dataset.bound = 'true';
  const start = performance.now();
  const from = position;
  const target = (selected + .5) / buttons.length;
  const origins = buttons.map(b => Number(b.dataset.progress || 0));
  cancelAnimationFrame(frame);
  function draw(now) {
    const t = reduced.matches || old < 0 ? 1 : limit((now-start)/540,0,1);
    const k = (1 - Math.cos(t*pi)) / 2;
    position = from + k * (target-from);
    buttons.forEach((button,index) => {
      const left = index < selected;
      const u = origins[index] + k * (Number(left) - origins[index]);
      if (t === 1 || origins[index] !== Number(left)) {
        ribbon(button,index,left?'left':'right',index === selected,u);
        button.dataset.progress = String(u);
      }
    });
    if (t === 1) paint(position);
    if (t < 1 && active()) frame = requestAnimationFrame(draw);
  }
  draw(start);
}
function reset() {
  if (active()) { last = -1; arrange(); return; }
  cancelAnimationFrame(frame);
  for (const b of nav.querySelectorAll('[data-leaf]')) {
    b.style.removeProperty('left');
    b.style.removeProperty('transform');
    b.removeAttribute('data-leaf');
    b.removeAttribute('data-current');
    b.removeAttribute('data-progress');
  }
  delete nav.dataset.bound;
}
new MutationObserver(arrange).observe(layout,{attributes:true,attributeFilter:['class','data-chapter']});
new MutationObserver(reset).observe(root,{attributes:true,attributeFilter:['data-beta-layout']});
desktop.addEventListener('change',reset);
reset();

// The writer follows the last line in the same flow as the transcript.
const letters = document.getElementById('messages');
const chat = document.getElementById('chatArea');
const pen = document.getElementById('userInput');
const inputHint = pen.placeholder;
letters.addEventListener('click', event => {
  if (!active() || !event.target.closest('.user-bubble') || event.target.closest('button,textarea') ||
      !getSelection().isCollapsed || layout.classList.contains('beta-tools-open')) return;
  layout.querySelector('.beta-desk-quill').click();
});

// The ink runs from the nib toward the facing sheet only when the reader
// actually writes. Do not schedule submissions on pause or focus loss.
function inkTrail(field) {
  if (!active() || reduced.matches || !field.offsetWidth) return;
  const r = field.getBoundingClientRect(), book = layout.getBoundingClientRect();
  const dot = document.createElement('i');
  dot.className = 'book-ink-drop';
  const x = r.right - book.left - 22, y = r.bottom - book.top - 12;
  const destination = field === pen ? r.left-book.left+12 : book.width*.57;
  const toY = field === pen ? 20 : 70-y;
  dot.style.cssText = 'left:' + x + 'px;top:' + y + 'px';
  layout.append(dot);
  const trace = dot.animate([
    { transform:'scale(.4)',opacity:0 },
    { transform:'scale(1)',opacity:1, offset:.17 },
    { transform:'translate(' + ((destination-x)/2) + 'px,-48px) scale(.8)',opacity:1, offset:.53 },
    { transform:'translate(' + (destination-x) + 'px,' + toY + 'px) scale(1.6)',opacity:0 }
  ],{duration:620,easing:'ease-in-out'});
  trace.onfinish = trace.oncancel = () => dot.remove();
}
document.addEventListener('beta-write-letter', () => inkTrail(pen));
const translation = document.getElementById('trInput');
const manuscript = document.querySelector('.beta-manuscript');
translation.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing && !event.shiftKey && !event.repeat && translation.value.trim()) inkTrail(translation);
});
manuscript.addEventListener('keydown', event => {
  if (active() && event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing && !event.repeat) {
    event.preventDefault();
    document.querySelector('[data-action="submit-writing"]').click();
  }
});
layout.addEventListener('click', event => {
  if (!active()) return;
  if (event.target.closest('[data-action="submit-writing"]')) inkTrail(manuscript);
  if (event.target.closest('[data-action="edit-writing-topic"],[data-action="start-writing"],[data-action="clear-writing"]')) delete layout.dataset.reply;
});
const writingToggle = document.createElement('button');
writingToggle.type = 'button';
writingToggle.className = 'book-return';
writingToggle.textContent = '收起批注';
writingToggle.addEventListener('click', () => {
  delete layout.dataset.reply;
  manuscript.focus();
});
document.getElementById('analysisSection').prepend(writingToggle);

function syncReading() {
  pen.placeholder = active() ? 'Write a line in English…' : inputHint;
  if (!active()) delete layout.dataset.reply;
}
desktop.addEventListener('change',syncReading);
new MutationObserver(syncReading).observe(root,{attributes:true,attributeFilter:['data-beta-layout']});
syncReading();


// The settings index uses native details so opening a section programmatically
// (for example the microphone shortcut) still lands on the same controls.
function settingsBook() {
  const modal = document.getElementById('settingsModal');
  if (!modal) return;
  const chapters = [...modal.querySelectorAll('.modal-body > details.settings-section')];
  if (!active()) {
    chapters.forEach(chapter => chapter.removeAttribute('name'));
    modal.removeAttribute('data-book-index');
    return;
  }
  if (!chapters.length || modal.hasAttribute('data-book-index')) return;
  modal.setAttribute('data-book-index','');
  const selected = chapters.find(chapter => chapter.dataset.requested) || chapters[0];
  chapters.forEach(chapter => {
    chapter.open = chapter === selected;
    chapter.setAttribute('name','book-preferences');
    const body = chapter.querySelector('.section-body');
    body.dataset.heading = chapter.querySelector('summary').textContent.replace(/^[^\p{L}\p{N}]+/u, '');
  });
}
new MutationObserver(() => queueMicrotask(settingsBook)).observe(document.body,{childList:true});
new MutationObserver(settingsBook).observe(root,{attributes:true,attributeFilter:['data-beta-layout']});
desktop.addEventListener('change',settingsBook);
settingsBook();

// Keep the question and the response together. Source and filters live
// under one marginal note until the reader wants to change the exercise.
const config = document.querySelector('#translateArea .translate-config');
const nextQuestion = config.querySelector('.tr-next-btn');
const selector = document.createElement('button');
selector.type = 'button';
selector.className = 'book-source';
selector.setAttribute('aria-expanded','false');
selector.textContent = '选择题册';
config.prepend(selector);
selector.addEventListener('click', () => {
  selector.setAttribute('aria-expanded',String(selector.getAttribute('aria-expanded') !== 'true'));
});
nextQuestion.addEventListener('click', () => {
  if (!active()) return;
  selector.setAttribute('aria-expanded','false');
  layout.dispatchEvent(new CustomEvent('beta-page-turn',{detail:1}));
});


// Move the channel selector and microphone to the desk without duplicating
// controls or listeners. Restore their exact positions on leaving the book.
const desk = document.createElement('details');
desk.className = 'book-stationery';
desk.innerHTML = '<summary>通信</summary><div></div>';
layout.querySelector('.beta-desk-left').append(desk);
const channel = document.getElementById('bellweather-chat-channel');
const deskItems = [channel?.closest('div'),chat.querySelector('.chat-voice-bar')].filter(Boolean).map(el => {
  const marker = document.createComment('chat tools');
  el.before(marker);
  return { el, marker };
});
function placeDesk() {
  for (const {el,marker} of deskItems) {
    if (active()) desk.lastElementChild.append(el);
    else marker.after(el);
  }
  desk.open = false;
}
desktop.addEventListener('change',placeDesk);
new MutationObserver(placeDesk).observe(root,{attributes:true,attributeFilter:['data-beta-layout']});
document.addEventListener('pointerdown',event => {
  if (desk.open && !desk.contains(event.target)) desk.open = false;
});
placeDesk();

// Follow the measured lines, including wrapped English and mixed Chinese
// text, instead of revealing a rectangular block from top to bottom.
const freshInk = new WeakSet();
function traceLines(text) {
  if (!active() || reduced.matches || !text?.isConnected || freshInk.has(text) || !text.innerText.trim()) return;
  const box = text.getBoundingClientRect();
  if (!box.width || box.height > chat.clientHeight || text.getClientRects().length !== 1) return;
  const range = document.createRange();
  range.selectNodeContents(text);
  const lines = [];
  for (const rect of range.getClientRects()) {
    if (rect.height > 44 || rect.width < 1) continue;
    const top = Math.max(0,rect.top-box.top);
    const bottom = Math.min(box.height,rect.bottom-box.top);
    if (!lines.length || top >= lines.at(-1).bottom - 3) lines.push({ top,bottom });
    else lines.at(-1).bottom = Math.max(lines.at(-1).bottom,bottom);
  }
  if (!lines.length || lines.length > 18) return;
  freshInk.add(text);
  const frames = [];
  for (const {top,bottom} of lines) {
    for (const x of [0,100]) frames.push({
      clipPath: 'polygon(0 0,100% 0,100% ' + top + 'px,' + x + '% ' + top + 'px,' + x + '% ' + bottom + 'px,0 ' + bottom + 'px)'
    });
  }
  text.animate(frames,{duration:limit(lines.length*290,420,1800),easing:'ease-in-out'});
}
new MutationObserver(changes => {
  if (!active() || reduced.matches) return;
  const targets = new Set();
  for (const change of changes) {
    const parent = change.target.nodeType === 3 ? change.target.parentElement : change.target;
    const text = parent?.closest('.ai-text');
    if (text) targets.add(text);
    for (const el of change.addedNodes) {
      if (el.nodeType === 1 && el.matches('.msg.ai')) targets.add(el.querySelector('.ai-text'));
    }
  }
  if (targets.size) requestAnimationFrame(() => targets.forEach(traceLines));
}).observe(letters,{childList:true,subtree:true,characterData:true});

