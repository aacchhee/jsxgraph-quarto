// SPDX-License-Identifier: MIT
// A portable classroom field. Distances are mm, angles clockwise from +x.
// The data model also runs without JSXGraph or a DOM, e.g. in an importer.
(function (JXG) {
  'use strict';
  const W = 1400, H = 720, FORMAT = 'robot-field', VERSION = 1;
  const palette = ['', '#202a38', '#3170d9', '#25945c', '#ffce26', '#e54536', '#fff', '#8a5530'];
  const devices = ['', 'touch', 'gyro', 'color', 'ultrasonic', 'infrared'];
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
  const radius = bot => Math.max(80, bot.spacing / 2 + 8);
  const wall = (x, y, w, h) => ({type: 'wall', x, y, w, h});
  const reflection = [0,8,22,35,62,47,78,17];
  function strip(x, y, w, h, color = 1, reflectance) {
    const patch = {type:'strip', x, y, w, h, color};
    if (reflectance !== undefined) {
      requireValue(Number.isInteger(reflectance), 'strip reflection');
      patch.reflection = number(reflectance, 0, 100, 'strip reflection');
    }
    return patch;
  }
  function paintStrip(item) {
    if (item.reflection === undefined || ![1,6].includes(item.color)) return palette[item.color];
    const shade = Math.round(255 * item.reflection / 100);
    return 'rgb(' + [shade,shade,shade].join(',') + ')';
  }
  const start = (x = 220, y = 360, heading = 0) => ({x, y, heading});

  function requireValue(ok, name) {
    if (!ok) throw new TypeError('Invalid robot field: ' + name);
  }
  function number(value, lo, hi, name) {
    requireValue(Number.isFinite(value) && value >= lo && value <= hi, name);
    return value;
  }
  function profile(p) {
    requireValue(p && typeof p.model === 'string' && /^[a-z0-9-]{0,64}$/.test(p.model), 'model');
    requireValue(typeof p.ports === 'string' && (p.ports === '' ||
      (/^[A-D]{2}$/.test(p.ports) && p.ports[0] !== p.ports[1])), 'wheel ports');
    requireValue([1, -1].includes(p.sign), 'direction');
    requireValue(Array.isArray(p.sensors) && p.sensors.length === 4 &&
      [...p.sensors].every(d => devices.includes(d)), 'sensor ports');
    const options = {};
    if (p.colorSpacing !== undefined) options.colorSpacing = number(p.colorSpacing, 0, 250, 'colour spacing');
    if (p.model === 'bare') {
      requireValue(!p.ports && Array.isArray(p.motors) && p.motors.length <= 4 &&
        new Set(p.motors).size === p.motors.length &&
        [...p.motors].every(m => typeof m === 'string' && /^[A-D]$/.test(m)), 'motor ports');
      options.motors = [...p.motors];
    }
    if (p.colorOrder !== undefined) {
      const ports = p.sensors.flatMap((kind,i) => kind === 'color' ? [i+1] : []);
      requireValue(Array.isArray(p.colorOrder) && p.colorOrder.length === ports.length &&
        ports.every(n => p.colorOrder.includes(n)), 'colour port order');
      options.colorOrder = [...p.colorOrder];
    }
    return {model: p.model, ports: p.ports, sign: p.sign, ...options,
      driveRatio: number(p.driveRatio === undefined ? 1 : p.driveRatio, .05, 10, 'drive ratio'),
      diameter: number(p.diameter, 20, 120, 'diameter'),
      spacing: number(p.spacing, 60, 250, 'spacing'), sensors: [...p.sensors],
      rangeOffset: number(p.rangeOffset, 0, radius(p), 'range offset'),
      colorOffset: number(p.colorOffset, -150, 150, 'colour offset'),
      sideOffset: number(p.sideOffset, -100, 100, 'side offset')};
  }
  function robot(options = {}) {
    return profile({model: '', ports: '', sign: 1, diameter: 56, spacing: 120,
      sensors: ['touch', 'gyro', 'color', 'ultrasonic'], rangeOffset: 80,
      colorOffset: 60, sideOffset: 0,
      ...(options.model === 'bare' ? {motors: [], sensors: ['', '', '', '']} : {}), ...options});
  }
  function preset(catalogue, id) {
    requireValue(catalogue && Object.hasOwn(catalogue,id), 'unknown robot ' + id);
    const entry = catalogue[id];
    const required = ['ports','sign','diameter','spacing','sensors'];
    const known = [...required,'colorOrder','colorSpacing','rangeOffset','colorOffset','sideOffset','driveRatio'];
    requireValue(entry && required.every(k => Object.hasOwn(entry,k)) &&
      Object.keys(entry).every(k => known.includes(k)), 'settings for ' + id);
    return robot({...entry, model:id});
  }
  function objects(items) {
    requireValue(Array.isArray(items) && items.length <= 24, 'items');
    return Array.from(items, item => {
      requireValue(item && ['wall', 'strip'].includes(item.type), 'item');
      const w = number(item.w, 10, W, 'width'), h = number(item.h, 10, H, 'height');
      const x = number(item.x, w / 2, W - w / 2, 'item x');
      const y = number(item.y, h / 2, H - h / 2, 'item y');
      if (item.type === 'wall') return wall(x, y, w, h);
      requireValue(Number.isInteger(item.color), 'strip colour');
      return strip(x, y, w, h, number(item.color, 1, 7, 'strip colour'), item.reflection);
    });
  }
  function blocked(s) {
    return s.items.some(i => i.type === 'wall' && Math.hypot(
      Math.max(0, Math.abs(s.x - i.x) - i.w / 2),
      Math.max(0, Math.abs(s.y - i.y) - i.h / 2)) < radius(s));
  }
  function field(items = [], pose = start(), bot, layout = 'track') {
    requireValue(['track', 'line', 'turn'].includes(layout), 'preset');
    const fixed = bot === undefined ? null : profile(bot);
    const r = fixed ? radius(fixed) : 80;
    requireValue(pose && typeof pose === 'object', 'start');
    const origin = start(number(pose.x, r, W - r, 'x'), number(pose.y, r, H - r, 'y'),
      number(pose.heading, -360, 360, 'heading'));
    const doc = {format: FORMAT, version: VERSION, units: 'mm',
      field: {width: W, height: H, layout, items: objects(items)}, start: origin};
    if (fixed) doc.robot = fixed;
    requireValue(!blocked({...origin, spacing: fixed ? fixed.spacing : 120, items: doc.field.items}), 'wall collision');
    return doc;
  }
  // Only transport known geometry and wiring. A program, trace, local recording
  // or answer key can never hitch a ride in data coming from an editor.
  function encode(setup, fieldOnly = false) {
    return field(setup.items, setup, fieldOnly ? undefined : setup, setup.layout);
  }
  function encodeRobot(setup) {
    return {format:'robot-profile', version:VERSION, units:'mm', robot:profile(setup)};
  }
  function decode(doc, current = robot()) {
    if (doc?.format === 'robot-profile') {
      requireValue(doc.version === VERSION && doc.units === 'mm' && doc.robot && current.items, 'profile');
      return decode(field(current.items, current, doc.robot, current.layout));
    }
    requireValue(doc && doc.format === FORMAT && doc.version === VERSION && doc.units === 'mm', 'format or version');
    const f = doc.field;
    requireValue(f && f.width === W && f.height === H && Array.isArray(f.items) &&
      typeof f.layout === 'string' && doc.start, 'mat');
    const clean = field(f.items, doc.start, doc.robot === undefined ? current : doc.robot, f.layout);
    return {...clean.robot, ...clean.start, items: clean.field.items, layout: f.layout};
  }
  function range(s) {
    const a = s.heading * Math.PI / 180, dx = Math.cos(a), dy = Math.sin(a);
    const x = s.x + dx * s.rangeOffset, y = s.y + dy * s.rangeOffset;
    // Use the same slab intersection and half-even rounding as Studio.
    const boundary = (origin, delta, size) => Math.abs(delta) <= 1e-12 ? Infinity :
      ((delta > 0 ? size : 0) - origin) / delta;
    let hit = Math.min(boundary(x, dx, W), boundary(y, dy, H));
    for (const box of s.items) {
      if (box.type !== 'wall') continue;
      let near = 0, far = Infinity;
      for (const [origin, delta, centre, size] of [[x, dx, box.x, box.w], [y, dy, box.y, box.h]]) {
        const lo = centre - size/2, hi = centre + size/2;
        if (Math.abs(delta) < 1e-12) {
          if (origin < lo || origin > hi) far = -1;
        } else {
          const a = (lo - origin) / delta, b = (hi - origin) / delta;
          near = Math.max(near, Math.min(a, b));
          far = Math.min(far, Math.max(a, b));
        }
      }
      if (far >= near) hit = Math.min(hit, near);
    }
    const floor = Math.floor(hit);
    return Math.max(0, hit - floor === .5 && floor % 2 === 0 ? floor : Math.round(hit));
  }

  let serial = 0;
  function createBoard(container, options = {}) {
    const element = typeof container === 'string' ? document.getElementById(container) : container;
    if (!element) throw new Error('Robot field needs a board container');
    if (!element.id) element.id = 'robot-field-' + (++serial);
    if (!element.hasAttribute('aria-label')) element.setAttribute('aria-label', 'Robot field');
    element.tabIndex = 0;
    const editable = options.editable ?? 'robot';
    requireValue(['robot', 'all', false].includes(editable), 'editing mode');
    const source = options.document || JXG.RobotField.course || field();
    let setup;
    try {
      const course = JXG.RobotField.selection;
      const selectedRobot = options.robot || (course && preset(course.catalogue, course.id));
      setup = options.setup || decode(selectedRobot ? {...source, robot:selectedRobot} : source);
    } catch (error) {
      element.setAttribute('role', 'alert');
      element.textContent = error.message;
      throw error;
    }
    let selected = -1, pose = null, trail = [], drag = null;
    const limits = [0, 0, W, -H];
    const board = JXG.JSXGraph.initBoard(element.id, {
      boundingbox: limits, keepaspectratio: true, renderer: 'svg',
      axis: false, showCopyright: false, showNavigation: false, showInfobox: false,
      zoom: {enabled: false, wheel: false}, pan: {enabled: false},
      keyboard: {enabled: false}, resize: {enabled: false}, registerEvents: false
    });
    const cm = options.cm || 'cm';
    const interactive = index => editable === 'all' || (editable === 'robot' && index === -1);
    let chassis = [], tiles = [], sight, spot, readout, badge, halo, route, scale;
    const empty = {fixed: true, highlight: false, withLabel: false, strokeWidth: 0, name: ''};

    // Board objects use Cartesian coordinates. Only this layer flips y.
    function put(curve, points) {
      curve.dataX = points.map(p => p[0]);
      curve.dataY = points.map(p => -p[1]);
      curve.needsUpdate = true;
    }
    function shape(points, fill, layer, attrs = {}, index) {
      const c = board.create('curve', [[], []], {...empty, layer, fillColor: fill,
        fillOpacity: fill === 'none' ? 0 : 1, strokeColor: fill, ...attrs});
      put(c, points);
      if (index !== undefined && interactive(index)) {
        c.rendNode.dataset.object = index;
        c.rendNode.style.cursor = 'grab';
        c.rendNode.style.pointerEvents = 'all';
        c.rendNode.style.touchAction = 'none';
      } else c.rendNode.style.pointerEvents = 'none';
      return c;
    }
    function label(text, layer) {
      const t = board.create('text', [0, 0, text], {...empty, layer, display: 'internal',
        parse: false, anchorX: 'middle', anchorY: 'middle', strokeColor: '#334865',
        cssStyle: 'font-weight:600;font-family:system-ui;'});
      t.rendNode.style.pointerEvents = 'none';
      return t;
    }
    const box = (x, y, w, h) => [[x-w/2,y-h/2],[x+w/2,y-h/2],[x+w/2,y+h/2],
      [x-w/2,y+h/2],[x-w/2,y-h/2]];
    const disk = (x, y, r) => Array.from({length: 33}, (_, k) =>
      [x + r * Math.cos(k * Math.PI / 16), y + r * Math.sin(k * Math.PI / 16)]);
    function paintMat() {
      const lines = [];
      for (let x = 0; x <= W; x += 100) lines.push([x,0], [x,H], [NaN,NaN]);
      for (let y = 0; y <= H; y += 100) lines.push([0,y], [W,y], [NaN,NaN]);
      shape(lines, 'none', 0, {strokeColor: '#d5dee8', strokeWidth: 1});
      shape([[40,650],[40,672],[40,661],[140,661],[140,650],[140,672]], 'none', 1,
        {strokeColor: '#546480', strokeWidth: 2});
      scale = label('10 ' + cm, 1);
      scale.setPosition(JXG.COORDS_BY_USER, [224,-661]);
      route = shape([], 'none', 4, {strokeColor: '#5841ce', strokeWidth: 3});
      sight = shape([], 'none', 5, {dash: 2, strokeColor: '#007b85', strokeWidth: 2.5});
      spot = shape([], '#007b85', 5);
      badge = shape([], '#006972', 9, {strokeColor:'white', strokeWidth:1.5});
      readout = label('', 9);
    }
    function makeRobot() {
      const s = setup;
      const part = (points, colour, attrs) => {
        const curve = shape([], colour, 8, attrs, -1);
        chassis.push({points, curve});
        return curve;
      };
      halo = part(disk(0,0,radius(s)), '#e2e8f0', {fillOpacity: 0.18, strokeWidth: 2.2});
      if (s.model !== 'bare') part(box(0,0,68,s.spacing), '#97abc0');
      const tyre = s.model === 'bobb3e' ? 126 : Math.max(52, s.diameter);
      if (s.model !== 'bare') for (const side of [-1,1]) {
        const y = side * s.spacing / 2;
        part(box(0,y,tyre,26), '#223246');
        const tread = [];
        for (let k = 8; k < tyre; k += 13)
          tread.push([k-tyre/2,y-11], [k-tyre/2,y+11], [NaN,NaN]);
        part(tread, 'none', {strokeColor: '#627589', strokeWidth: 1.5});
      }
      if (s.model === 'bobb3e') {
        for (const y of [-36,36]) part(box(84,y,84,10), '#4d5e74');
        part(box(55,0,11,80), '#d44336');
      }
      part(box(-5,0,120,82), '#f8fafc', {strokeColor:'#42536b', strokeWidth:2});
      part(box(-28,0,51,54), '#24364b');
      part(box(-28,0,39,39), '#c7dbb2');
      part([[10,0],[43,0],[NaN,NaN],[26,-16],[26,16]], 'none', {strokeColor:'#9aabbd', strokeWidth:4});
      part(disk(26,0,8), '#05966b');
      part([[-36,-13],[-20,0],[-36,13]], 'none', {strokeColor:'#173c45', strokeWidth:2});
      if (s.sensors.includes('touch')) part(box(radius(s)-4,0,10,56), '#dc323a');
      if (s.sensors.some(d => d === 'ultrasonic' || d === 'infrared')) {
        part(box(s.rangeOffset-13,0,26,51), '#d4dfeb', {strokeColor:'#526c82', strokeWidth:1});
        for (const y of [-14,14]) part(disk(s.rangeOffset-6,y,6), '#24354b');
      }
      const n = s.sensors.filter(d => d === 'color').length;
      for (let k = 0; k < n; k++)
        part(disk(s.colorOffset,s.sideOffset+(k-(n-1)/2)*(s.colorSpacing ?? 64),10), '#ee3243',
          {strokeColor:'white', strokeWidth:1});
    }
    function rebuild() {
      for (const obj of [...tiles, ...chassis.map(p => p.curve)]) board.removeObject(obj);
      tiles = [];
      chassis = [];
      setup.items.forEach((item, i) => {
        const solid = item.type === 'wall';
        const tile = shape([], solid ? '#e86146' : paintStrip(item), solid ? 3 : 2,
          {strokeWidth: 1}, i);
        tiles.push(tile);
      });
      makeRobot();
    }
    function measure(p, dx, dy) {
      const s = setup, ultrasonic = s.sensors.includes('ultrasonic');
      const ir = s.sensors.indexOf('infrared') + 1;
      const length = pose ? pose.range : range(s);
      if ((!ultrasonic && !ir) || length == null) {
        put(sight, []); put(spot, []); put(badge, []); readout.setText('');
        return;
      }
      const along = (d, offset = 0) => [p.x + dx * d - dy * offset, p.y + dy * d + dx * offset];
      const tip = along(s.rangeOffset + length);
      put(sight, [along(s.rangeOffset), tip]);
      put(spot, disk(tip[0],tip[1],9));
      const middle = s.rangeOffset + length / 2;
      const places = [0, -180, 180].flatMap(shift => [-130,130].map(d => along(middle+shift,d)))
        .map(([x,y]) => [clamp(x,100,W-100), clamp(y,45,H-45)]);
      const clear = ([x,y]) => Math.hypot(x-p.x,y-p.y) > radius(s) + 45 &&
        !s.items.some(o => Math.abs(o.x-x) < o.w/2+94 && Math.abs(o.y-y) < o.h/2+38);
      const [x,y] = places.find(clear) || places[0];
      const px = Math.max(1, 350 / board.canvasWidth);
      put(badge, box(x, y, px*185, px*70));
      readout.setPosition(JXG.COORDS_BY_USER, [x,-y]);
      const proximity = pose?.sensors?.['proximity' + ir] ?? Math.min(100,Math.round(length/7));
      readout.setText(ultrasonic ? (length/10 + ' ' + cm) : ('IR ' + proximity));
    }
    function paint() {
      const p = pose || setup, rad = p.heading * Math.PI / 180;
      const dx = Math.cos(rad), dy = Math.sin(rad);
      board.suspendUpdate();
      tiles.forEach((tile, i) => {
        const o = setup.items[i];
        put(tile, box(o.x,o.y,o.w,o.h));
        const active = selected === i && !pose;
        tile.setAttribute({strokeColor: active ? '#5841ce' : o.type === 'wall' ? '#a63626' :
          o.color === 6 ? '#b4c4d7' : palette[o.color], strokeWidth: active ? 3 : 1});
      });
      for (const part of chassis)
        put(part.curve, part.points.map(([x,y]) => [p.x+x*dx-y*dy,p.y+x*dy+y*dx]));
      halo.setAttribute({strokeColor: blocked(setup) || p.contact ? '#d62730' :
        selected === -1 && !pose && editable ? '#5841ce' : 'none'});
      put(route, trail);
      measure(p, dx, dy);
      board.unsuspendUpdate();
    }
    function signature(s) {
      return JSON.stringify([profile(s), s.items.map(i => [i.type, i.color, i.reflection])]);
    }
    let rendered = signature(setup);
    function setSetup(next, index = -1) {
      const key = signature(next);
      const changed = key !== rendered;
      rendered = key;
      setup = next;
      selected = index;
      pose = null;
      trail = [];
      if (changed) {
        board.suspendUpdate();
        rebuild();
        board.unsuspendUpdate();
      }
      paint();
    }
    function show(frame, points = []) {
      pose = frame;
      trail = points;
      paint();
    }
    function resize() {
      const w = element.clientWidth, h = element.clientHeight;
      if (!w || !h) return;
      if (w !== board.canvasWidth || h !== board.canvasHeight)
        board.resizeContainer(w, h, true, true);
      board.setBoundingBox(limits, true);
      scale.setAttribute({fontSize: clamp(w/43, 10, 22)});
      readout.setAttribute({fontSize: clamp(w/37, 11, 24), strokeColor:'#fff'});
      paint();
    }

    function target() { return selected === -1 ? setup : setup.items[selected]; }
    function move(x, y) {
      const obj = target();
      const rx = selected === -1 ? radius(setup) : obj.w/2;
      const ry = selected === -1 ? radius(setup) : obj.h/2;
      x = clamp(x, rx, W-rx);
      y = clamp(y, ry, H-ry);
      if (options.onMove) return options.onMove(selected, x, y);
      const before = {x:obj.x, y:obj.y};
      Object.assign(obj, {x,y});
      if (blocked(setup)) Object.assign(obj, before);
      show(null);
    }
    function position(event) {
      const rect = element.getBoundingClientRect();
      const screen = [(event.clientX-rect.left)*board.canvasWidth/rect.width,
        (event.clientY-rect.top)*board.canvasHeight/rect.height];
      const [,x,y] = new JXG.Coords(JXG.COORDS_BY_SCREEN, screen, board).usrCoords;
      return [x,-y];
    }
    const listeners = new AbortController();
    const listen = (type, fn) => element.addEventListener(type, fn, {signal:listeners.signal, passive:false});
    if (editable) {
      listen('touchstart', e => {
        if (e.cancelable && e.target.closest('[data-object]')) e.preventDefault();
      });
      listen('pointerdown', e => {
        const hit = e.target.closest('[data-object]');
        if (!hit || drag || e.button !== 0) return;
        selected = Number(hit.dataset.object);
        const obj = selected === -1 && pose ? pose : target();
        const [x, y] = position(e);
        drag = {id:e.pointerId, x:x-obj.x, y:y-obj.y};
        element.setPointerCapture(e.pointerId);
        element.focus({preventScroll:true});
        options.onSelect?.(selected);
        paint();
      });
      listen('pointermove', e => {
        if (e.pointerId !== drag?.id) return;
        const [x, y] = position(e);
        move(5*Math.round((x-drag.x)/5), 5*Math.round((y-drag.y)/5));
      });
      for (const type of ['pointercancel','pointerup','lostpointercapture'])
        listen(type, e => { if (drag?.id === e.pointerId) drag = null; });
      listen('keydown', e => {
        const delta = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
        if (!delta || !interactive(selected)) return;
        e.preventDefault();
        e.stopPropagation();
        const obj = target(), step = e.shiftKey ? 1 : 10;
        move(obj.x + step*delta[0], obj.y + step*delta[1]);
      });
    }
    board.suspendUpdate();
    paintMat();
    rebuild();
    board.unsuspendUpdate();
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    function response() {
      const doc = encode(setup, true);
      return {version:VERSION, pose:doc.start, ...(editable === 'all' ? {items:doc.field.items} : {})};
    }
    return {
      board, setSetup, show, resize, response,
      document: (fieldOnly = false) => encode(setup, fieldOnly),
      register(spec = {}) {
        if (!JXG.QuartoAssessment) throw new Error('Run the jsxgraph Quarto filter first');
        JXG.QuartoAssessment.register({...spec, board, response});
      },
      destroy() {
        observer.disconnect();
        listeners.abort();
        JXG.JSXGraph.freeBoard(board);
      }
    };
  }
  JXG.RobotField = {wall, strip, reflection, start, field, robot, preset, encode, encodeRobot, decode, range, createBoard};
})(typeof JXG === 'undefined' ? module.exports : JXG);
