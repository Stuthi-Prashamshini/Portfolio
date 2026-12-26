const header = document.querySelector('.header');
const toggle = document.querySelector('.menu-toggle');
const menu = document.querySelector('.nav-links');
const links = Array.from(menu.querySelectorAll('a'));
const sections = links.map(link => document.querySelector(link.hash));
const progress = document.querySelector('.progress');
const mobile = matchMedia('(max-width: 810px)');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
document.querySelector('#current-year').textContent = new Date().getFullYear();

function setMenu(open) {
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  menu.classList.toggle('active', open);
}
toggle.addEventListener('click', () => setMenu(!menu.classList.contains('active')));
document.addEventListener('click', event => {
  if (!toggle.contains(event.target)) setMenu(false);
});
document.addEventListener('focusin', event => {
  if (!header.contains(event.target)) setMenu(false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && menu.classList.contains('active')) {
    setMenu(false);
    toggle.focus();
  }
});
mobile.addEventListener('change', () => setMenu(false));

// Section navigation and reading progress share a single frame update.
let pending = false;
let active = -1;
function updateNavigation() {
  pending = false;
  const max = document.documentElement.scrollHeight - innerHeight;
  const fraction = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
  const marker = header.offsetHeight + innerHeight * 0.28;
  let index = 0;
  sections.forEach((section, i) => {
    if (section.getBoundingClientRect().top <= marker) index = i;
  });
  if (fraction > .998) index = links.length - 1;
  progress.style.transform = 'scaleX(' + fraction + ')';
  if (index !== active) {
    links[active]?.removeAttribute('aria-current');
    links[index].setAttribute('aria-current', 'location');
    active = index;
  }
}
function scheduleNavigation() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(updateNavigation);
}
window.addEventListener('scroll', scheduleNavigation, { passive: true });
window.addEventListener('resize', scheduleNavigation);
window.addEventListener('pageshow', scheduleNavigation);
document.fonts.ready.then(scheduleNavigation);
updateNavigation();

const copyButton = document.querySelector('.copy');
const feedback = document.querySelector('.copy-msg');
const email = document.querySelector('#email');
let clearMessage;
if (navigator.clipboard && navigator.clipboard.writeText) {
  copyButton.hidden = false;
  copyButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(email.textContent);
      feedback.textContent = 'Email copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(email);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      feedback.textContent = 'Email selected. Choose Copy.';
    }
    clearTimeout(clearMessage);
    clearMessage = setTimeout(() => { feedback.textContent = ''; }, 3000);
  });
}

// The pencil uses the dimensions of the rendered text and images. The original
// content stays in the page for keyboard navigation, search, print and no JS.
const layer = document.querySelector('.pencil-layer');
const pencil = layer.querySelector('.pencil');
const root = document.documentElement;
const jobs = [];
const clamp = n => Math.max(0, Math.min(n, 1));
const mix = (a,b,t) => a + (b-a)*t;
const smooth = t => t*t*(3-2*t);
const svgNS = 'http://www.w3.org/2000/svg';
const svgNode = type => document.createElementNS(svgNS, type);

function addJob(el, duration, draw, point, options = {}) {
  const job = {el, duration, draw, point, ...options, value: -1, time: 0};
  jobs.push(job);
  return job;
}
function setProgress(job, value) {
  if (job.value === value) return;
  job.draw(value);
  job.value = value;
}

// A single path controls both the changing stroke and the nib. getScreenCTM
// follows layout changes, scrolling, rotated paper and scaling of the SVG.
function vectorJob(host, duration, options = {}) {
  const svg = svgNode('svg');
  svg.setAttribute('class','pencil-mark');
  svg.setAttribute('aria-hidden','true');
  const path = svgNode('path');
  svg.append(path);
  host.append(svg);
  return followPath(svg, path, duration, options);
}
function followPath(svg, path, duration, options) {
  let length;
  function ink(t) {
    path.style.strokeDasharray = length + ' ' + (length + 1);
    path.style.strokeDashoffset = (1-t)*length;
    path.style.visibility = t === 0 ? 'hidden' : 'visible';
    options.onInk?.(t);
  }
  function location(t) {
    const p = path.getPointAtLength(t*length);
    return p.matrixTransform(svg.getScreenCTM());
  }
  const job = addJob(svg, duration, ink, location, options);
  job.measure = () => {
    const shape = options.shape?.();
    if (shape) {
      const {w,h,x,y,d} = shape;
      svg.style.width = w+'px';
      svg.style.height = h+'px';
      if (x != null) svg.style.left = x+'px';
      if (y != null) svg.style.top = y+'px';
      path.setAttribute('d',d);
    }
    length = path.getTotalLength();
    ink(Math.max(0,job.value));
  };
  return job;
}

// Collect the actual line breaks (including text-wrap:balance) and pen heights.
// No fixed coordinates for a person's name or for a particular device.
function textLines(ink) {
  const bounds = ink.getBoundingClientRect();
  const walk = document.createTreeWalker(ink, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const lines = [];
  const lineHeight = parseFloat(getComputedStyle(ink).lineHeight);
  while (walk.nextNode()) {
    const node = walk.currentNode;
    for (const match of node.data.matchAll(/\S+/g)) {
      range.setStart(node,match.index);
      range.setEnd(node,match.index + match[0].length);
      for (const r of range.getClientRects()) {
        if (!r.width || !r.height) continue;
        const left = r.left - bounds.left;
        const right = r.right - bounds.left;
        const middle = r.top + r.height/2 - bounds.top;
        let line = lines.at(-1);
        if (!line || middle-line.middle > lineHeight*.55) {
          line = {left,right,middle,letters:0};
          lines.push(line);
        }
        line.right = Math.max(line.right,right);
        line.letters += match[0].length;
      }
    }
  }
  if (!lines.length) lines.push({left:0,right:bounds.width,middle:lineHeight/2,letters:1});
  let total = 0;
  for (const [i,line] of lines.entries()) {
    line.top = i*lineHeight;
    line.bottom = (i+1)*lineHeight;
    line.start = total;
    total += Math.max(1,line.right-line.left);
    line.end = total;
    if (i < lines.length-1) total += Math.min(120,bounds.width*.24);
  }
  return {lines,total,lineHeight};
}

function lettering(host, ms, style = '') {
  const ink = document.createElement('span');
  ink.className = 'ink';
  ink.append(...host.childNodes);
  const tracing = ink.cloneNode(true);
  tracing.className = 'tracing';
  tracing.setAttribute('aria-hidden','true');
  tracing.querySelectorAll('svg').forEach(s => s.remove());
  host.classList.add('paper-heading');
  host.append(ink,tracing);
  let metrics;
  function pen(t) {
    const {lines,total,lineHeight:h} = metrics;
    const distance = t*total;
    const index = lines.findIndex(line => line.end >= distance);
    const line = lines[index < 0 ? lines.length-1 : index];
    const phase = clamp((distance-line.start)/(line.end-line.start));
    const wave = Math.sin(phase * line.letters * Math.PI * 2);
    let x = mix(line.left-2,line.right+2,phase);
    let y = line.top + h*(.66 + .115*wave + .042*Math.sin(phase*46));
    if (distance < line.start && index > 0) {
      const prev = lines[index-1];
      const lift = (distance-prev.end)/(line.start-prev.end);
      x = mix(prev.right,line.left,smooth(lift));
      y = mix(prev.top+h*.65,y,lift)-Math.sin(Math.PI*lift)*h*.49;
    }
    return {x,y,line,phase};
  }
  function write(t) {
    host.classList.toggle('written',t>=1);
    if (t===1) { ink.style.clipPath = 'none'; return; }
    if (!t) { ink.style.clipPath = 'inset(0 100% 0 0)'; return; }
    const {x,line,phase} = pen(t);
    const top = line.top ? line.top+'px' : '-20%';
    const bottom = line === metrics.lines.at(-1) ? '120%' : line.bottom+'px';
    const edge = phase ? x+'px' : '-10%';
    ink.style.clipPath = 'polygon(-10% -20%,110% -20%,110% '+top+','+
      edge+' '+top+','+edge+' '+bottom+',-10% '+bottom+')';
  }
  const textJob = addJob(host, ms, write, t => {
    const box = ink.getBoundingClientRect();
    const p = pen(t);
    return {x:box.left+p.x, y:box.top+p.y};
  }, {writing:true});
  textJob.measure = () => {
    metrics = textLines(ink);
    write(Math.max(0,textJob.value));
  };
  if (!style) return;
  // End each chapter with a different loose stroke under the last words.
  const home = style === 'home';
  vectorJob(host, home ? 700 : 440, {
    rest:home,
    shape() {
      const end = metrics.lines.at(-1);
      const width = Math.max(50,end.right-end.left);
      const w = Math.min(width*(home ? .44 : .54),home ? 256 : 192);
      const h = Math.min(26,metrics.lineHeight*.25);
      const y = ink.offsetHeight - (home ? .015 : .02)*metrics.lineHeight;
      const x = Math.max(0,end.right - w);
      const loop = 'M1 '+h*.63+' Q'+w*.42+' '+(-h*.02)+' '+w*.98+' '+h*.52+
        ' C'+w*1.08+' '+h*.7+' '+w*.45+' '+h*.42+' '+w*.28+' '+h*.85+
        ' Q'+w*.66+' '+h*.33+' '+w+' '+h*.79;
      const slash = 'M0 '+h*.68+' Q'+w*.5+' '+(-h*.13)+' '+w+' '+h*.42;
      return {w,h,x,y,d:home ? loop : slash};
    }
  });
}

// A loose zig-zag lays down the colours over a monochrome edge study.
// The moving polygon is the area already touched by the tip of the pencil.
function paint(host) {
  const image = host.querySelector('img');
  const pad = document.createElement('div');
  pad.className = 'sketchpad';
  const study = image.cloneNode();
  study.className = 'study';
  study.alt = '';
  study.setAttribute('aria-hidden','true');
  image.before(pad);
  image.classList.add('pigment');
  const origin = svgNode('svg');
  origin.setAttribute('aria-hidden','true');
  origin.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none';
  pad.append(study,image,origin);
  const arc = u => .10*Math.sin(Math.PI*u);
  function edge(t,u) {
    return (1.19*t-.096 + .08*(u-.5) + .016*Math.sin(u*19+t*13) + .011*Math.cos(u*33))*100;
  }
  const introArt = host.classList.contains('artwork');
  function paintClip(t) {
    if (introArt && !mobile.matches) t = 1;
    study.hidden = t===1;
    if (t===1) { image.style.clipPath = 'none'; return; }
    if (t===0) { image.style.clipPath = 'inset(0 100% 0 0)'; return; }
    const points = ['0% 0%'];
    for (let k=0;k<=32;k++) points.push(edge(t,k/32).toFixed(2)+'% '+(100*k/32)+'%');
    points.push('0% 100%');
    image.style.clipPath = 'polygon('+points.join(',')+')';
  }
  addJob(pad, 1490, paintClip, t => {
    // Ease the vertical reversals, keeping the nib on the colour boundary.
    const u = .5 - (.25 + arc(t))*Math.cos(4*Math.PI*t);
    const x = clamp(edge(t,u)/100);
    return new DOMPoint(x*pad.offsetWidth,u*pad.offsetHeight).matrixTransform(origin.getScreenCTM());
  }, {picture:true, introArt});
}

function compose() {
  lettering(document.querySelector('#name'),1540,'home');
  paint(document.querySelector('.artwork'));
  const cue = document.querySelector('.scroll-cue');
  vectorJob(cue,600,{
    startOnScroll:true,
    shape() {
      const narrow = innerWidth < 630;
      const w = narrow ? 68 : 118;
      return {x:cue.offsetWidth-3,y:-5,w,h:52,
        d:'M1 24 C'+w*.4+' 36 '+w*.71+' -7 '+w*.38+' 5 C'+w*.12+' 13 '+w*.57+' 46 '+w+' 32'};
    }
  });
  aboutStart = jobs.length;
  function aboutTitle() { lettering(document.querySelector('#about h2'),860,'underline'); }
  if (!mobile.matches) aboutTitle();
  paint(document.querySelector('.polaroid'));
  if (mobile.matches) aboutTitle();
  lettering(document.querySelector('.philosophy p'),1250);
  lettering(document.querySelector('#skills h2'),760,'underline');
  for (const item of document.querySelectorAll('.skill-list article')) {
    vectorJob(item, 630, {
      shape(){
        const w = item.clientWidth;
        return {w,h:10,d:'M0 6q'+w*.18+' -2 '+w*.4+' -1T'+w+' 5'};
      },
      onInk(t) { item.classList.toggle('filled', t>.33); }
    });
    lettering(item.querySelector('h3'),535);
  }
  lettering(document.querySelector('#projects h2'),840,'underline');
  for (const card of document.querySelectorAll('.project')) {
    paint(card.querySelector('.project-art'));
    lettering(card.querySelector('h3'),620,'underline');
  }
  lettering(document.querySelector('#journey h2'),850,'underline');
  for (const item of document.querySelectorAll('.timeline li')) {
    vectorJob(item,420,{
      shape() {
        const dist = item.previousElementSibling?.offsetHeight || 0;
        const d = 'M11 '+(dist ? 14 : -4)+(dist ? ' q-2 '+dist/2+' 0 '+(dist-18) : '')+
          ' a10 10 0 1 1 -.01 0';
        return {w:24,h:dist+30,x:-10,y:8-dist,d};
      },
      trigger:item,
      onInk(t){item.classList.toggle('filled',t>.94);}
    });
    lettering(item.querySelector('h3'),590);
  }
  lettering(document.querySelector('.contact h2'),1100);
  const sign = document.querySelector('.signature');
  followPath(sign,sign.querySelector('path'),1120,{rest:true,signature:true});
}

// A short flight between strokes keeps a single pencil on screen. When several
// jobs enter at once, skip anything above the viewport and shorten the others.
let cursor = 0, frameId = 0, lastTime = 0, lastScroll = 0;
let from = null, lastPoint = null, flight = 0, angle = -52, lift = 0;
let idleAt = 0, ready = false, needsLayout = true, aboutStart;
let parking = null, parkingStart = 0;
let tipWidth = 0, barHeight = 0, narrowLayout = false;

function measurePage() {
  tipWidth = pencil.offsetWidth;
  barHeight = header.offsetHeight;
  for (const job of jobs) job.measure?.();
  for (const job of jobs) {
    const target = job.trigger || job.el;
    const box = target.getBoundingClientRect();
    job.top = box.top + scrollY;
    job.bottom = box.bottom + scrollY;
    if (target.closest('.journey .section-heading')) {
      const diff = target.closest('.section-heading').getBoundingClientRect().top -
        document.querySelector('.journey-grid').getBoundingClientRect().top;
      job.top -= diff;
      job.bottom -= diff;
    }
    if (job.startOnScroll) job.top = Math.max(innerHeight*.86 + 18,job.top - innerHeight*.12);
    if (job.introArt) {
      if (!mobile.matches) job.top = innerHeight*.86 + 16;
      job.draw(Math.max(0,job.value));
    }
  }
  needsLayout = false;
}
function place(point, raised, t, dt) {
  const x = point.x, y = point.y;
  const distance = root.clientWidth - x - 12;
  const lean = -49 + 5*Math.sin(t*Math.PI*3) + (raised ? -9 : 0);
  const desired = Math.min(lean, -Math.acos(clamp(distance/tipWidth))*180/Math.PI);
  angle = mix(angle,desired,1-Math.exp(-dt/65));
  const rotation = Math.min(angle,-Math.acos(clamp(distance/tipWidth))*180/Math.PI);
  const height = 1 + lift*.045;
  pencil.style.transform = 'translate3d('+x+'px,'+y+'px,0) rotate('+rotation+'deg) scale('+height+') translateY(-50%)';
  pencil.classList.toggle('airborne',raised);
  lastPoint = {x, y:y + scrollY};
}
function requestDraw() {
  if (ready && !frameId && !reduced.matches) frameId = requestAnimationFrame(renderPencil);
}
function resetBelowFold() {
  // Drawing upward keeps everything legible. Re-arm once a section has
  // completely left the screen so it can be drawn again on the next pass.
  let end = Math.min(jobs.length-1,cursor);
  const limit = scrollY + innerHeight + 28;
  while (end >= 2 && jobs[end].top > limit) {
    if (jobs[end].value===0 && end===cursor && flight===0) {end--; continue;}
    jobs[end].time = 0;
    setProgress(jobs[end],0);
    cursor = end--;
    flight = 0;
    from = null;
    parking = null;
  }
}
// When the next heading is still below the fold the pencil tucks into
// the spare outer margin. The page can move independently underneath it.
function park(now, dt) {
  const home = scrollY < 14 && cursor>=2;
  const end = cursor === jobs.length && scrollY + innerHeight > root.scrollHeight-65;
  const appearance = home ? 'title' : end ? 'signature' : 'edge';
  const margin = Math.min(54,Math.max(15,root.clientWidth * (mobile.matches ? .048 : .038)));
  const point = home ? jobs[1].point(1) : end ? jobs.at(-1).point(1) :
    {x:root.clientWidth-margin, y:innerHeight*.62 + 12*Math.sin(scrollY/136)};
  if (parking !== appearance || !from) {
    parking = appearance;
    parkingStart = now;
    from = lastPoint ? {x:lastPoint.x,y:lastPoint.y-scrollY} : point;
  }
  const elapsed = now-parkingStart;
  const travel = smooth(clamp(elapsed/530));
  const bob = 2.4*Math.sin(elapsed/730);
  lift = Math.sin(Math.PI*travel);
  pencil.style.opacity = appearance === 'edge' && now-idleAt > 1400 ? '.64' : '1';
  place({x:mix(from.x,point.x,travel), y:mix(from.y,point.y,travel) - lift*38 + bob},lift>.2,1,dt);
  if (elapsed < 1700 || home || end) requestDraw();
}
function drawFrame(now) {
  if (needsLayout) measurePage();
  const dt = Math.max(1,Math.min(96,now-lastTime || 16));
  lastTime = now;
  const dy = scrollY-lastScroll;
  lastScroll = scrollY;
  if (dy) idleAt = now;
  if (dy < 0) resetBelowFold();
  if (scrollY < 14 && cursor > 2 && dy < 0) {
    const cue = jobs[3];
    if (cue.value > 0) setProgress(cue,0);
    cue.time = 0;
    if (jobs[2].value === 1) {
      cursor = 3;
    } else {
      cursor = 2;
      jobs[2].time = 0;
      setProgress(jobs[2],0);
    }
    flight = 0;
  }
  const threshold = scrollY + innerHeight*.86;
  const pageEnd = scrollY + innerHeight > root.scrollHeight - 3;
  const due = j => j && (j.top <= threshold || pageEnd);
  // On direct anchor visits avoid running the animation for past sections.
  while (cursor < jobs.length && due(jobs[cursor]) &&
    ((jobs[cursor].introArt && !mobile.matches) ||
     jobs[cursor].bottom < scrollY + barHeight + 6)) {
    setProgress(jobs[cursor++],1);
    flight = 0;
    from = null;
  }
  const task = jobs[cursor];
  if (!task || (!due(task) && flight === 0)) {
    if (cursor > 0) park(now,dt);
    return;
  }
  parking = null;
  let backlog = 0;
  while (due(jobs[cursor+backlog+1])) backlog++;
  const above = clamp((scrollY+innerHeight*.52-task.top)/(innerHeight*.46));
  const speed = Math.min(5, 1 + backlog*.34 + above*1.45);
  const intro = cursor<3 && scrollY<25;
  const rate = intro ? 1 : task.picture ? Math.min(1.65,speed) : speed;
  pencil.style.opacity = '1';
  if (flight === 0) {
    const start = task.point(0);
    from = lastPoint ? {...lastPoint} : {x:start.x+Math.min(155,innerWidth*.32), y:Math.max(barHeight+10,start.y-130)+scrollY};
    const distance = Math.hypot(from.x-start.x,from.y-scrollY-start.y);
    from.ms = Math.min(440,Math.max(140,distance*.5+136));
    from.y = Math.min(scrollY + innerHeight+60,Math.max(scrollY + barHeight,from.y));
  }
  if (flight < 1) {
    flight = clamp(flight + dt*rate/from.ms);
    const amount = smooth(flight);
    const start = task.point(0);
    lift = Math.sin(Math.PI*flight);
    const arc = Math.min(66,Math.abs(from.x-start.x)*.12 + 23);
    place({ x:mix(from.x,start.x,amount),y:mix(from.y-scrollY,start.y,amount)-arc*lift },true,flight,dt);
  } else {
    // Ease the start and end of each line without stalling fast scrolls.
    task.time = Math.min(1,task.time + dt*rate/task.duration);
    const fraction = mix(task.time,smooth(task.time),.33);
    const tip = task.point(fraction);
    lift = 0;
    setProgress(task,fraction);
    place(tip,false,fraction,dt);
    if (task.time >= 1) {
      cursor++;
      flight = 0;
      from = null;
      idleAt = now;
      task.time = 0;
    }
  }
  requestDraw();
}
function stopPencil() {
  cancelAnimationFrame(frameId);
  frameId = 0;
  ready = false;
  layer.classList.remove('drawing');
  root.classList.remove('sketching');
  for (const job of jobs) {
    job.time = 0;
    setProgress(job,1);
  }
}
function renderPencil(now) {
  frameId = 0;
  try { drawFrame(now); }
  catch (e) {
    console.warn('Showing the completed portfolio.', e);
    stopPencil();
  }
}
function startPencil() {
  if (reduced.matches || !window.DOMPoint || !window.ResizeObserver) return;
  if (!jobs.length) {
    compose();
    narrowLayout = mobile.matches;
  }
  root.classList.add('sketching');
  layer.classList.add('drawing');
  ready = true;
  cursor = 0;
  lastScroll = scrollY;
  lastTime = performance.now();
  parking = from = lastPoint = null;
  flight = 0;
  measurePage();
  jobs.forEach(job => setProgress(job,0));
  requestDraw();
}
function resizeDrawing() {
  if (!ready) return;
  if (narrowLayout !== mobile.matches) {
    // About changes order when its photo stacks above the heading.
    const group = jobs.splice(aboutStart,3);
    if (mobile.matches) group.unshift(group.pop());
    else group.push(group.shift());
    jobs.splice(aboutStart,0,...group);
    if (cursor>=aboutStart && cursor<aboutStart+3) {
      group.forEach(job => setProgress(job,1));
      cursor = aboutStart+3;
      flight = 0;
    }
    if (cursor>2) {
      jobs[2].time = 0;
      setProgress(jobs[2],1);
    }
    narrowLayout = mobile.matches;
  }
  needsLayout = true;
  requestDraw();
}
if (window.ResizeObserver && window.DOMPoint) {
  const dimensions = new ResizeObserver(resizeDrawing);
  dimensions.observe(document.body);
  window.addEventListener('scroll',requestDraw,{passive:true});
  window.addEventListener('resize',resizeDrawing);
  window.addEventListener('pageshow',resizeDrawing);
  reduced.addEventListener('change',() => reduced.matches ? stopPencil() : startPencil());
  document.fonts.ready.then(startPencil).catch(stopPencil);
  // The monogram doubles as a replay control at the top of the page.
  document.querySelector('.logo').addEventListener('click', () => {
    if (scrollY < 14 && ready && !reduced.matches) {
      jobs.forEach(job => { job.time = 0; });
      startPencil();
    }
  });
}
