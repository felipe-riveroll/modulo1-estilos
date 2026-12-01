'use strict';
// Escenas three.js que el plugin Anything inicializa en cada contenedor .escena3d
(function () {
  const W = 1740, H = 580, INK = '#12343b', COLORS = [0xff9f1c, 0x2ec4b6, 0xb8e04a, 0xc3a6ff, 0x1d4e89];

  function softmax(scores, temp) {
    const max = Math.max(...scores);
    const e = scores.map(s => Math.exp((s - max) / temp));
    const sum = e.reduce((a, b) => a + b, 0);
    return e.map(x => x / sum);
  }
  console.assert(Math.abs(softmax([2, 1, 0], 1).reduce((a, b) => a + b) - 1) < 1e-9 &&
    softmax([2, 1], 0.1)[0] > softmax([2, 1], 2)[0], 'softmax');

  function label(text, size) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), font = '700 64px Outfit, sans-serif';
    c.height = 90;
    g.font = font;
    c.width = Math.ceil(g.measureText(text).width) + 20;
    g.font = font; g.fillStyle = INK; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, 45);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    s.scale.set(size * c.width / c.height, size, 1);
    return s;
  }

  // Escena común: cámara, luces, giro con arrastre y render solo mientras la diapositiva está visible
  function stage(box, view, onPick, size = [W, H], host = box) {
    let renderer;
    const print = /print-pdf/i.test(location.search);
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: print }); }
    catch (e) { box.textContent = 'Este navegador no puede mostrar gráficos 3D (WebGL).'; return null; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(size[0], size[1]);
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene(), group = new THREE.Group();
    const camera = new THREE.PerspectiveCamera(35, size[0] / size[1], 0.1, 100);
    camera.position.set(...view); camera.lookAt(...(view.length > 3 ? view.slice(3) : [0, 0.8, 0]));
    const sun = new THREE.DirectionalLight(0xffffff, 0.6);
    sun.position.set(3, 8, 6);
    scene.add(group, sun, new THREE.AmbientLight(0xffffff, 0.65));

    const el = renderer.domElement, ray = new THREE.Raycaster();
    el.style.cursor = 'grab'; el.style.touchAction = 'none';
    let drag = null;
    el.addEventListener('pointerdown', e => { drag = { x: e.clientX, moved: 0 }; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      drag.x = e.clientX; drag.moved += Math.abs(dx);
      group.rotation.y = Math.max(-0.9, Math.min(0.9, group.rotation.y + dx * 0.005));
    });
    el.addEventListener('pointerup', e => {
      if (drag && drag.moved < 5 && onPick) {
        const r = el.getBoundingClientRect();
        ray.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: 1 - (e.clientY - r.top) / r.height * 2 }, camera);
        const hit = ray.intersectObjects(group.children).find(h => h.object.userData.i !== undefined);
        if (hit) onPick(hit.object.userData.i);
      }
      drag = null;
    });
    el.addEventListener('pointercancel', () => { drag = null; });

    let running = false, tick = () => {};
    function frame(t) {
      if (!Reveal.getCurrentSlide().contains(box)) { running = false; return; }
      tick(t);
      renderer.render(scene, camera);
      requestAnimationFrame(frame);
    }
    function start() {
      // al exportar a PDF ninguna diapositiva está "activa": se avanza la animación y se dibuja una vez
      if (print) { for (let k = 0; k < 60; k++) tick(0); renderer.render(scene, camera); return; }
      if (!running && Reveal.getCurrentSlide().contains(box)) { running = true; requestAnimationFrame(frame); }
    }
    Reveal.on('slidechanged', start);
    return { group, onTick: f => { tick = f; }, start };
  }

  // Botones y deslizador: soltar el foco tras usar el ratón para que las flechas vuelvan a navegar
  function controls(box, html) {
    const bar = document.createElement('div');
    bar.className = 'controles3d';
    bar.innerHTML = html;
    box.appendChild(bar);
    bar.addEventListener('pointerup', e => setTimeout(() => e.target.blur(), 0));
    return bar;
  }

  function tokens(box) {
    const words = ['París', 'una', 'la', 'conocida', 'Lyon'], scores = [5, 2.6, 2.2, 1.6, 1];
    const st = stage(box, [0, 3.5, 11]);
    if (!st) return;
    const bars = words.map((word, i) => {
      const x = (i - 2) * 2.4;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1, 1.4), new THREE.MeshLambertMaterial({ color: COLORS[i] }));
      bar.position.x = x;
      const name = label(word, 0.55);
      name.position.set(x, -0.55, 1);
      st.group.add(bar, name);
      return { bar, x, word, pct: null, h: 0.01 };
    });
    const ui = controls(box, '<label>Temperatura <input type="range" min="0.2" max="3" step="0.1" value="1"> <output></output></label>' +
      '<button type="button">Elegir siguiente token</button><p aria-live="polite">La capital de Francia es …</p>');
    const range = ui.querySelector('input'), out = ui.querySelector('output'), msg = ui.querySelector('p');
    let probs;
    function update() {
      probs = softmax(scores, Number(range.value));
      out.textContent = Number(range.value).toFixed(1);
      bars.forEach((b, i) => {
        b.h = Math.max(0.03, probs[i] * 4);
        if (b.pct) { st.group.remove(b.pct); b.pct.material.map.dispose(); b.pct.material.dispose(); }
        b.pct = label(Math.round(probs[i] * 100) + ' %', 0.5);
        b.pct.position.set(b.x, b.h + 0.4, 0);
        st.group.add(b.pct);
      });
    }
    range.addEventListener('input', update);
    ui.querySelector('button').addEventListener('click', () => {
      let r = Math.random(), i = 0;
      while (i < probs.length - 1 && r >= probs[i]) r -= probs[i++];
      msg.textContent = 'La capital de Francia es ' + words[i];
      bars.forEach((b, j) => b.bar.material.emissive.setHex(i === j ? 0x444444 : 0));
    });
    st.onTick(() => bars.forEach(b => {
      b.bar.scale.y += (b.h - b.bar.scale.y) * 0.15;
      b.bar.position.y = b.bar.scale.y / 2;
    }));
    update();
    st.start();
  }

  function ciclo(box) {
    const steps = [
      { name: '1. Planea', icon: 'fa-list-check', color: '#ff9f1c', text: 'Divide la meta en subtareas' },
      { name: '2. Actúa', icon: 'fa-bolt', color: '#2ec4b6', text: 'Consulta el clima y a un agente experto en surf' },
      { name: '3. Observa', icon: 'fa-eye', color: '#b8e04a', text: 'Mareas altas, sol y poca lluvia', note: '↻ Si falta información, revisa el plan y vuelve a actuar' },
      { name: '4. Entrega', icon: 'fa-flag-checkered', color: '#c3a6ff', text: 'Propone la mejor semana' }
    ];
    let current = 0, travel = null, timer = null;
    box.innerHTML = '<div class="ciclo3d"><div class="ciclo-esc"></div><aside class="ciclo-panel" aria-live="polite"></aside></div>';
    const host = box.querySelector('.ciclo-esc'), panel = box.querySelector('.ciclo-panel');
    const st = stage(box, [0, 9.6, 10.2, 0, 0.4, 1.0], select, [1040, 600], host);
    if (!st) return;
    const E = { a: 4.8, b: 2.7 }, ang = i => -Math.PI / 2 + i * Math.PI / 2;
    const onRing = a => new THREE.Vector3(Math.cos(a) * E.a, 0.7, Math.sin(a) * E.b);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshBasicMaterial({ color: 0xffe3a3, transparent: true, opacity: 0.55 }));
    floor.rotation.x = -Math.PI / 2; floor.scale.set(E.a + 1.6, E.b + 1.4, 1); floor.position.y = -0.02;
    st.group.add(floor);

    const ink = new THREE.MeshLambertMaterial({ color: 0x12343b });
    const curves = [];
    for (let i = 0; i < 3; i++) {
      const pts = [];
      for (let k = 0; k <= 24; k++) pts.push(onRing(ang(i) + Math.PI / 2 * (0.2 + 0.6 * k / 24)));
      const curve = new THREE.CatmullRomCurve3(pts);
      curves.push(curve);
      st.group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.07, 8), ink));
      const end = pts[pts.length - 1], dir = end.clone().sub(pts[pts.length - 2]).normalize();
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.55, 16), ink);
      tip.position.copy(end); tip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      st.group.add(tip);
    }
    // retorno punteado Observa → Planea («si falta información»)
    const back = new THREE.QuadraticBezierCurve3(onRing(ang(2)).setZ(onRing(ang(2)).z - 1.1), new THREE.Vector3(-1.6, 1.8, 0), onRing(ang(0)).setZ(onRing(ang(0)).z + 1.1));
    back.getPoints(16).forEach((p, k) => {
      if (!(k % 2)) return;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), new THREE.MeshBasicMaterial({ color: 0x47636a }));
      dot.position.copy(p);
      st.group.add(dot);
    });
    const loopTxt = label('↻ Si falta información', 0.4);
    loopTxt.position.set(2, 0.3, 0.2);
    st.group.add(loopTxt);

    const nodes = steps.map((s, i) => {
      const p = onRing(ang(i)), c = new THREE.Color(s.color);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.78, 40, 28), new THREE.MeshLambertMaterial({ color: c }));
      ball.position.copy(p); ball.userData.i = i;
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.08, 12, 48), new THREE.MeshBasicMaterial({ color: c }));
      halo.rotation.x = Math.PI / 2; halo.position.set(p.x, 0.02, p.z); halo.visible = false;
      const num = label(String(i + 1), 0.8); num.position.copy(p);
      const name = label(s.name.slice(3), 0.62);
      const out = new THREE.Vector3(p.x, 0, p.z).normalize();
      name.position.set(p.x + out.x * 0.2, p.y + (i === 0 ? 1.6 : i === 2 ? -1.7 : 1.35), p.z + (i === 2 ? 0.9 : 0));
      st.group.add(ball, halo, num, name);
      return { ball, halo };
    });
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    spark.visible = false; st.group.add(spark);

    const ui = controls(box, steps.map(s => '<button type="button">' + s.name + '</button>').join('') +
      '<button type="button" data-play aria-pressed="false"><i class="fa-solid fa-play"></i> Reproducir</button>');
    const buttons = [...ui.querySelectorAll('button:not([data-play])')], play = ui.querySelector('[data-play]');

    function select(i, silent) {
      if (!silent && i !== current && !/print-pdf/i.test(location.search)) travel = { from: current, to: i, t0: performance.now() };
      current = i;
      const s = steps[i], next = steps[(i + 1) % 4];
      panel.style.setProperty('--paso', s.color);
      panel.innerHTML = '<div class="ciclo-cab"><span class="ciclo-ico"><i class="fa-solid ' + s.icon + '"></i></span><h3>' + s.name + '</h3></div>' +
        '<p class="ciclo-txt">' + s.text + '</p>' + (s.note ? '<p class="ciclo-nota">' + s.note + '</p>' : '') +
        '<p class="ciclo-sig">' + (i < 3 ? 'Siguiente: ' + next.name : 'Fin del ciclo') + '</p>' +
        '<div class="ciclo-pasos" aria-hidden="true">' + steps.map((_, k) => '<b class="' + (k < i ? 'hecho' : k === i ? 'act' : '') + '"></b>').join('') + '</div>';
      buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
    }
    buttons.forEach((b, i) => b.addEventListener('click', () => select(i)));
    function stop() { clearInterval(timer); timer = null; play.setAttribute('aria-pressed', 'false'); play.innerHTML = '<i class="fa-solid fa-play"></i> Reproducir'; }
    play.addEventListener('click', () => {
      if (timer) return stop();
      play.setAttribute('aria-pressed', 'true'); play.innerHTML = '<i class="fa-solid fa-pause"></i> Pausar';
      timer = setInterval(() => { if (!Reveal.getCurrentSlide().contains(box)) return stop(); select((current + 1) % 4); }, 2400);
    });

    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    st.onTick(t => {
      nodes.forEach((n, i) => {
        const on = i === current, k = on ? (calm ? 1.25 : 1.25 + Math.sin(t / 260) * 0.06) : 1;
        n.ball.scale.setScalar(n.ball.scale.x + (k - n.ball.scale.x) * 0.2);
        n.halo.visible = on;
        n.halo.scale.setScalar(calm ? 1 : 1 + 0.12 * Math.sin(t / 260));
        n.ball.material.emissive.setHex(on ? 0x333333 : 0);
      });
      if (travel) {
        const p = Math.min(1, (performance.now() - travel.t0) / 800);
        const a = onRing(ang(travel.from)), b = onRing(ang(travel.to));
        spark.visible = p < 1;
        if (travel.to === travel.from + 1) spark.position.copy(curves[travel.from].getPoint(0.04 + p * 0.92));
        else spark.position.lerpVectors(a, b, p).setY(0.7 + Math.sin(p * Math.PI) * 1.2);
        if (p >= 1) travel = null;
      }
    });
    select(0, true);
    st.start();
  }

  // Comparador ReAct vs ReWOO: dos carriles visuales conectados con bucle, compuerta humana y modo de fallo
  const PASOS = {
    normal: {
      react: [
        { tipo: 'Piensa', texto: '«Necesito el clima»' },
        { tipo: 'Actúa', texto: 'Consulta el clima' },
        { tipo: 'Observa', texto: 'Mareas altas, sol y poca lluvia' },
        { tipo: 'Piensa', texto: '«Ahora busco al experto en surf»' },
        { tipo: 'Actúa', texto: 'Consulta al agente de surf' },
        { tipo: 'Observa', texto: 'Resultado del experto' },
        { tipo: 'Entrega', texto: 'Propone la mejor semana' }
      ],
      rewoo: [
        { tipo: 'Planifica', slot: 'plan', texto: 'Escribe el plan completo: clima y surf' },
        { tipo: 'Aprobación', slot: 'aprob', texto: 'Una persona revisa y aprueba el plan' },
        { tipo: 'Ejecuta', slot: 'exec1', texto: 'Consulta el clima' },
        { tipo: 'Ejecuta', slot: 'exec2', texto: 'Consulta al agente de surf' },
        { tipo: 'Combina', slot: 'comb', texto: 'Une el plan con los resultados' },
        { tipo: 'Entrega', slot: 'ent', texto: 'Propone la mejor semana' }
      ]
    },
    fallo: {
      react: [
        { tipo: 'Piensa', texto: '«Necesito el clima»' },
        { tipo: 'Actúa', texto: 'Consulta el clima' },
        { tipo: 'Observa', texto: '¡La consulta falló!', fallo: true },
        { tipo: 'Piensa', texto: '«Pruebo con otra fuente»', reintento: true },
        { tipo: 'Actúa', texto: 'Consulta otra fuente del clima' },
        { tipo: 'Observa', texto: 'Mareas altas, sol y poca lluvia' },
        { tipo: 'Entrega', texto: 'Propone la mejor semana' }
      ],
      rewoo: [
        { tipo: 'Planifica', slot: 'plan', texto: 'Escribe el plan completo: clima y surf' },
        { tipo: 'Aprobación', slot: 'aprob', texto: 'Una persona revisa y aprueba el plan' },
        { tipo: 'Ejecuta', slot: 'exec1', texto: 'Consulta el clima: ¡falló!', fallo: true },
        { tipo: 'Planifica', slot: 'plan', texto: 'El plan era fijo: escribe uno nuevo', replan: true },
        { tipo: 'Aprobación', slot: 'aprob', texto: 'Se aprueba otra vez', replan: true },
        { tipo: 'Ejecuta', slot: 'exec2', texto: 'Repite las consultas' },
        { tipo: 'Combina', slot: 'comb', texto: 'Une el plan con los resultados' },
        { tipo: 'Entrega', slot: 'ent', texto: 'Propone la mejor semana' }
      ]
    }
  };

  const TIPO_CFG = {
    Piensa: { cls: 't-piensa', icon: 'fa-brain' },
    Actúa: { cls: 't-actua', icon: 'fa-bolt' },
    Observa: { cls: 't-observa', icon: 'fa-eye' },
    Planifica: { cls: 't-planifica', icon: 'fa-list-check' },
    Aprobación: { cls: 't-aprob', icon: 'fa-user-check' },
    Ejecuta: { cls: 't-ejecuta', icon: 'fa-gears' },
    Combina: { cls: 't-combina', icon: 'fa-layer-group' },
    Entrega: { cls: 't-entrega', icon: 'fa-flag-checkered' }
  };

  // Coordenadas fijas dentro de cada lienzo .flujo (820 x 426 px)
  const REACT_NODES = [
    { x: 16, y: 28, w: 242, h: 102 },
    { x: 289, y: 28, w: 242, h: 102 },
    { x: 562, y: 28, w: 242, h: 102 },
    { x: 16, y: 214, w: 242, h: 102 },
    { x: 289, y: 214, w: 242, h: 102 },
    { x: 562, y: 214, w: 242, h: 102 },
    { x: 190, y: 344, w: 440, h: 76, flat: true }
  ];
  const REACT_EDGES = [
    { from: 0, to: 1, d: 'M 258 79 L 285 79' },
    { from: 1, to: 2, d: 'M 531 79 L 558 79' },
    { from: 2, to: 3, d: 'M 683 130 L 683 156 Q 683 166 673 166 L 147 166 Q 137 166 137 176 L 137 210', retorno: true },
    { from: 3, to: 4, d: 'M 258 265 L 285 265' },
    { from: 4, to: 5, d: 'M 531 265 L 558 265' },
    { from: 5, to: 6, d: 'M 683 316 L 683 370 Q 683 382 671 382 L 634 382' }
  ];

  function escHtml(s) {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function renderNode(step, pos, state, opts) {
    const cfg = TIPO_CFG[step.tipo];
    const extraCls = [
      'nodo',
      cfg.cls,
      state,
      pos.flat ? 'nodo-flat' : '',
      step.tipo === 'Aprobación' ? 'aprob' : '',
      step.fallo ? 'es-fallo' : '',
      step.reintento ? 'es-reintento' : ''
    ].filter(Boolean).join(' ');

    const iconClass = step.fallo ? 'fa-triangle-exclamation' : cfg.icon;
    const tagText = opts && opts.tagText ? opts.tagText : (
      state === 'actual'
        ? (step.fallo ? '¡Fallo!' : step.reintento ? 'Reintento' : step.replan ? 'Replanifica' : step.tipo === 'Aprobación' ? 'Aprobar' : 'Activo')
        : state === 'hecho'
          ? (step.fallo ? 'Falló' : '')
          : ''
    );
    const badgeHtml = state === 'hecho'
      ? (step.fallo
        ? '<span class="nodo-check nodo-check-fail" aria-hidden="true"><i class="fa-solid fa-xmark"></i></span><span class="sr-only">Falló</span>'
        : '<span class="nodo-check" aria-hidden="true"><i class="fa-solid fa-check"></i></span><span class="sr-only">Completado</span>')
      : '';
    const titlePrefix = step.tipo === 'Aprobación' ? 'Compuerta humana · Aprobación' : step.tipo;

    return '<div class="' + extraCls + '" style="left:' + pos.x + 'px;top:' + pos.y + 'px;width:' + pos.w + 'px;height:' + pos.h + 'px">' +
      badgeHtml +
      '<div class="nodo-ico" aria-hidden="true"><i class="fa-solid ' + iconClass + '"></i></div>' +
      '<div class="nodo-body">' +
        '<div class="nodo-head"><strong>' + escHtml(titlePrefix) + '</strong>' +
          (tagText ? '<em class="nodo-tag">' + escHtml(tagText) + '</em>' : '') +
        '</div>' +
        '<div class="nodo-txt">' + escHtml(step.texto) + '</div>' +
      '</div>' +
    '</div>';
  }

  function svgArrowDefs(uid) {
    return '<defs>' +
      '<marker id="' + uid + '-pend" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M1 1.5L8.5 5L1 8.5z" fill="rgba(71,99,106,0.45)"/></marker>' +
      '<marker id="' + uid + '-hecho" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M1 1.5L8.5 5L1 8.5z" fill="#0f968a"/></marker>' +
      '<marker id="' + uid + '-activo" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1.5L8.5 5L1 8.5z" fill="#ff9f1c"/></marker>' +
      '<marker id="' + uid + '-fallo" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M1 1.5L8.5 5L1 8.5z" fill="#c1121f"/></marker>' +
    '</defs>';
  }

  function renderEdge(uid, d, mode, isFail) {
    const marker = mode === 'activo' ? (isFail ? 'fallo' : 'activo') : (mode === 'hecho' ? (isFail ? 'fallo' : 'hecho') : 'pend');
    const cls = ['conector', 'con-' + mode, isFail ? 'con-fallo' : ''].filter(Boolean).join(' ');
    let out = '<path class="' + cls + '" d="' + d + '" marker-end="url(#' + uid + '-' + marker + ')"/>';
    if (mode === 'activo') {
      out += '<path class="con-pulso' + (isFail ? ' con-fallo' : '') + '" d="' + d + '"/>';
      out += '<circle class="sig-dot' + (isFail ? ' sig-fallo' : '') + '" r="6" cx="0" cy="0" style="offset-path:path(\'' + d + '\')"/>';
    }
    return out;
  }

  function comparador(box) {
    let fallo = false, n = 0;
    const isPrint = /print-pdf/i.test(location.search);
    const uid = 'cmp' + Math.random().toString(36).slice(2, 7);
    const lanes = { react: 'ReAct: paso a paso', rewoo: 'ReWOO: plan completo' };
    box.innerHTML =
      '<div class="cmp">' +
        Object.entries(lanes).map(([k, t]) =>
          '<div class="carril ' + k + '">' +
            '<div class="carril-head">' +
              '<div class="carril-title-row">' +
                '<h3>' + t + '</h3>' +
                '<div class="carril-meta"><strong class="paso-contador"></strong><em class="estado-pill"></em></div>' +
              '</div>' +
              '<div class="progreso-track" aria-hidden="true"><div class="progreso-fill"></div></div>' +
            '</div>' +
            '<div class="flujo"></div>' +
          '</div>'
        ).join('') +
      '</div>' +
      '<div class="cmp-tabla-wrap"><table class="cmp-tabla">' +
        '<tr><th>Criterio</th><th>ReAct</th><th>ReWOO</th></tr>' +
        '<tr data-row="0"><td>¿Se aprueba antes de actuar?</td><td>No: decide sobre la marcha</td><td>Sí: se revisa el plan completo</td></tr>' +
        '<tr data-row="1"><td>¿Cada resultado orienta el siguiente paso?</td><td>Sí: ajusta en cada ciclo</td><td>No: sigue el plan (o replanea)</td></tr>' +
        '<tr data-row="2"><td>Uso del modelo</td><td>Una vez en cada ciclo</td><td>Menos: puede ahorrar tokens</td></tr>' +
      '</table></div>';

    const ui = controls(box,
      '<button type="button" data-a="next"><i class="fa-solid fa-forward-step" aria-hidden="true"></i>Siguiente paso</button>' +
      '<button type="button" data-a="reset"><i class="fa-solid fa-rotate-left" aria-hidden="true"></i>Reiniciar</button>' +
      '<button type="button" data-a="fail" aria-pressed="false"><i class="fa-solid fa-cloud-bolt" aria-hidden="true"></i>Simular fallo del clima</button>' +
      '<p aria-live="polite"></p>'
    );
    const msg = ui.querySelector('p'), next = ui.querySelector('[data-a=next]'), failBtn = ui.querySelector('[data-a=fail]');
    const total = () => Math.max(PASOS[fallo ? 'fallo' : 'normal'].react.length, PASOS[fallo ? 'fallo' : 'normal'].rewoo.length);

    function drawReact(steps) {
      const L = steps.length;
      const doneAll = n > L;
      const curIdx = n >= 1 && n <= L ? n - 1 : -1;
      const shown = Math.min(n, L);
      const lane = box.querySelector('.carril.react');
      lane.querySelector('.paso-contador').textContent = 'Paso ' + shown + ' de ' + L;
      const pill = lane.querySelector('.estado-pill');
      const curStep = curIdx >= 0 ? steps[curIdx] : null;
      pill.textContent = doneAll ? 'Listo' : (curStep && curStep.fallo ? 'Fallo detectado' : curStep && curStep.reintento ? 'Ajusta ruta' : '');
      pill.className = 'estado-pill' + (doneAll ? ' ok' : curStep && curStep.fallo ? ' err' : curStep ? ' act' : '');
      const fill = lane.querySelector('.progreso-fill');
      fill.style.width = Math.round((shown / L) * 100) + '%';
      fill.classList.toggle('es-fallo', Boolean(curStep && curStep.fallo));

      const frame2Label = fallo ? 'CICLO 2 · REINTENTO Y AJUSTE' : 'CICLO 2 · EXPERTO EN SURF';
      const retText = fallo ? 'Observa el fallo y ajusta (reintento)' : 'Bucle Piensa → Actúa → Observa';
      const retActive = curIdx === 3;
      const retDone = n > 4;
      const retCls = 'retorno-pill' + (retActive ? ' activo' : retDone ? ' hecho' : '') + (fallo && (retActive || retDone) ? ' fallo-tag' : '');

      const edgesSvg = REACT_EDGES.map(e => {
        const mode = curIdx === e.to ? 'activo' : (n > e.to ? 'hecho' : 'pendiente');
        const edgeFail = Boolean(fallo && (e.from === 2 || e.to === 2) && (mode !== 'pendiente'));
        return renderEdge(uid, e.d, mode, edgeFail);
      }).join('');

      const nodesHtml = steps.map((st, idx) => {
        const state = doneAll || idx < curIdx ? 'hecho' : idx === curIdx ? 'actual' : 'pendiente';
        return renderNode(st, REACT_NODES[idx], state);
      }).join('');

      lane.querySelector('.flujo').innerHTML =
        '<div class="marco marco-react-1" style="left:4px;top:2px;width:812px;height:136px"><b>CICLO 1 · CLIMA' + (fallo ? ' (FALLO)' : '') + '</b></div>' +
        '<div class="marco marco-react-2" style="left:4px;top:188px;width:812px;height:136px"><b>' + frame2Label + '</b></div>' +
        '<svg class="flujo-svg" viewBox="0 0 820 426" aria-hidden="true">' + svgArrowDefs(uid) + edgesSvg + '</svg>' +
        '<div class="' + retCls + '" style="left:222px;top:152px;width:376px"><i class="fa-solid fa-arrows-spin" aria-hidden="true"></i>' + retText + '</div>' +
        nodesHtml;
    }

    function drawRewoo(steps) {
      const L = steps.length;
      const doneAll = n > L;
      const curIdx = n >= 1 && n <= L ? n - 1 : -1;
      const shown = Math.min(n, L);
      const lane = box.querySelector('.carril.rewoo');
      lane.querySelector('.paso-contador').textContent = 'Paso ' + shown + ' de ' + L;
      const pill = lane.querySelector('.estado-pill');
      const curStep = curIdx >= 0 ? steps[curIdx] : null;
      pill.textContent = doneAll ? 'Listo' : (curStep && curStep.fallo ? 'Plan roto' : curStep && curStep.replan ? 'Replaneando' : curStep && curStep.tipo === 'Aprobación' ? 'Control humano' : '');
      pill.className = 'estado-pill' + (doneAll ? ' ok' : curStep && curStep.fallo ? ' err' : curStep ? ' act' : '');
      const fill = lane.querySelector('.progreso-fill');
      fill.style.width = Math.round((shown / L) * 100) + '%';
      fill.classList.toggle('es-fallo', Boolean(curStep && curStep.fallo));

      // Slots visuales fijos para ReWOO: plan, aprob, exec1, exec2, comb, ent
      const slots = {};
      steps.forEach((st, idx) => {
        if (!slots[st.slot]) slots[st.slot] = [];
        slots[st.slot].push({ st, idx });
      });

      function slotInfo(name) {
        const list = slots[name] || [];
        const activeEntry = list.find(it => it.idx === curIdx);
        if (activeEntry) {
          const isSecond = list.length > 1 && activeEntry === list[1];
          return {
            step: activeEntry.st,
            state: 'actual',
            tag: activeEntry.st.fallo ? '¡Fallo!' : (isSecond ? (name === 'plan' ? 'Replanifica (2.º)' : '2.ª aprobación') : (name === 'aprob' ? '¡Aprobar!' : 'Activo'))
          };
        }
        const doneEntries = list.filter(it => doneAll || it.idx < curIdx);
        if (doneEntries.length > 0) {
          const lastDone = doneEntries[doneEntries.length - 1];
          return {
            step: lastDone.st,
            state: 'hecho',
            tag: lastDone.st.fallo ? 'Falló' : (doneEntries.length > 1 ? '×2' : '')
          };
        }
        return { step: list[0].st, state: 'pendiente', tag: name === 'aprob' ? 'Punto de control' : '' };
      }

      const x0 = fallo ? 124 : 8;
      const bw = fallo ? 690 : 804;
      const cx = x0 + bw / 2;
      const cardW = fallo ? 312 : 368;
      const gap = fallo ? 42 : 36;
      const leftCardX = x0 + 12;
      const rightCardX = leftCardX + cardW + gap;
      const innerW = bw - 24;

      const pos = {
        plan: { x: leftCardX, y: 24, w: innerW, h: 54, flat: true },
        aprob: { x: x0, y: 106, w: bw, h: 76, flat: true },
        exec1: { x: leftCardX, y: 224, w: cardW, h: 70, flat: true },
        exec2: { x: rightCardX, y: 224, w: cardW, h: 70, flat: true },
        comb: { x: leftCardX, y: 346, w: cardW, h: 68, flat: true },
        ent: { x: rightCardX, y: 346, w: cardW, h: 68, flat: true }
      };

      const sPlan = slotInfo('plan');
      const sAprob = slotInfo('aprob');
      const sExec1 = slotInfo('exec1');
      const sExec2 = slotInfo('exec2');
      const sComb = slotInfo('comb');
      const sEnt = slotInfo('ent');

      // Conectores según modo normal vs fallo
      let edges = [];
      if (!fallo) {
        edges = [
          { d: 'M ' + cx + ' 86 L ' + cx + ' 103', mode: curIdx === 1 ? 'activo' : (n > 1 ? 'hecho' : 'pendiente') },
          { d: 'M ' + cx + ' 182 L ' + cx + ' 199', mode: curIdx === 2 ? 'activo' : (n > 2 ? 'hecho' : 'pendiente') },
          { d: 'M ' + (leftCardX + cardW) + ' 259 L ' + (rightCardX - 4) + ' 259', mode: curIdx === 3 ? 'activo' : (n > 3 ? 'hecho' : 'pendiente') },
          { d: 'M ' + cx + ' 304 L ' + cx + ' 321', mode: curIdx === 4 ? 'activo' : (n > 4 ? 'hecho' : 'pendiente') },
          { d: 'M ' + (leftCardX + cardW) + ' 380 L ' + (rightCardX - 4) + ' 380', mode: curIdx === 5 ? 'activo' : (n > 5 ? 'hecho' : 'pendiente') }
        ];
      } else {
        const exec2Cx = rightCardX + cardW / 2;
        const exec1Cx = leftCardX + cardW / 2;
        edges = [
          { d: 'M ' + cx + ' 86 L ' + cx + ' 103', mode: (curIdx === 1 || curIdx === 4) ? 'activo' : (n > 1 ? 'hecho' : 'pendiente') },
          { d: 'M ' + cx + ' 182 L ' + cx + ' 194 Q ' + cx + ' 202 ' + (cx - 12) + ' 202 L ' + (exec1Cx + 12) + ' 202 Q ' + exec1Cx + ' 202 ' + exec1Cx + ' 212 L ' + exec1Cx + ' 220', mode: curIdx === 2 ? 'activo' : (n > 2 ? 'hecho' : 'pendiente') },
          // Flecha hacia atrás desde exec1 (fallo) hasta Planifica por el corredor izquierdo
          { d: 'M ' + leftCardX + ' 259 L 68 259 Q 56 259 56 247 L 56 63 Q 56 51 68 51 L ' + (leftCardX - 4) + ' 51', mode: curIdx === 3 ? 'activo' : (n > 3 ? 'hecho' : 'pendiente'), fail: true },
          // Tras la 2.ª aprobación, pasa directo a repetir consultas (exec2)
          { d: 'M ' + cx + ' 182 L ' + cx + ' 194 Q ' + cx + ' 202 ' + (cx + 12) + ' 202 L ' + (exec2Cx - 12) + ' 202 Q ' + exec2Cx + ' 202 ' + exec2Cx + ' 212 L ' + exec2Cx + ' 220', mode: curIdx === 5 ? 'activo' : (n > 5 ? 'hecho' : 'pendiente') },
          { d: 'M ' + cx + ' 304 L ' + cx + ' 321', mode: curIdx === 6 ? 'activo' : (n > 6 ? 'hecho' : 'pendiente') },
          { d: 'M ' + (leftCardX + cardW) + ' 380 L ' + (rightCardX - 4) + ' 380', mode: curIdx === 7 ? 'activo' : (n > 7 ? 'hecho' : 'pendiente') }
        ];
      }

      const backPill = fallo
        ? '<div class="retorno-pill retorno-rewoo' + (curIdx === 3 ? ' activo fallo-tag' : n > 3 ? ' hecho fallo-tag' : '') + '" style="left:4px;top:116px;width:110px">' +
            '<i class="fa-solid fa-rotate-left" aria-hidden="true"></i>Plan fijo: vuelve a planear' +
          '</div>'
        : '';

      lane.querySelector('.flujo').innerHTML =
        '<div class="marco marco-rewoo" style="left:' + x0 + 'px;top:2px;width:' + bw + 'px;height:84px"><b>1 · PLANIFICAR</b></div>' +
        '<div class="marco marco-rewoo" style="left:' + x0 + 'px;top:202px;width:' + bw + 'px;height:102px"><b>2 · EJECUTAR</b></div>' +
        '<div class="marco marco-rewoo" style="left:' + x0 + 'px;top:324px;width:' + bw + 'px;height:100px"><b>3 · COMBINAR Y ENTREGAR</b></div>' +
        '<svg class="flujo-svg" viewBox="0 0 820 426" aria-hidden="true">' +
          svgArrowDefs(uid) +
          edges.map(e => renderEdge(uid, e.d, e.mode, Boolean(e.fail))).join('') +
        '</svg>' +
        backPill +
        renderNode(sPlan.step, pos.plan, sPlan.state, { tagText: sPlan.tag }) +
        renderNode(sAprob.step, pos.aprob, sAprob.state, { tagText: sAprob.tag }) +
        renderNode(sExec1.step, pos.exec1, sExec1.state, { tagText: sExec1.tag }) +
        renderNode(sExec2.step, pos.exec2, sExec2.state, { tagText: sExec2.tag }) +
        renderNode(sComb.step, pos.comb, sComb.state, { tagText: sComb.tag }) +
        renderNode(sEnt.step, pos.ent, sEnt.state, { tagText: sEnt.tag });
    }

    function draw() {
      const set = PASOS[fallo ? 'fallo' : 'normal'];
      drawReact(set.react);
      drawRewoo(set.rewoo);

      const said = [];
      for (const k of Object.keys(lanes)) {
        const steps = set[k], done = n > steps.length;
        if (n > 0) {
          said.push(lanes[k].split(':')[0] + ': ' + (done ? 'terminó' : steps[n - 1].tipo + ': ' + steps[n - 1].texto));
        }
      }
      msg.textContent = n === 0
        ? 'Misma tarea: encontrar la mejor semana para surfear en Grecia'
        : said.join(' · ');

      // Resaltar fila relevante de la tabla comparativa según el momento del recorrido
      let activeRow = -1;
      if (n > 0 && n <= total()) {
        if ((!fallo && n === 2) || (fallo && (n === 2 || n === 5))) activeRow = 0;
        else if (n === 3 || n === 4) activeRow = 1;
        else if ((!fallo && n >= 5) || (fallo && n >= 6)) activeRow = 2;
      }
      box.querySelectorAll('.cmp-tabla tr[data-row]').forEach(tr => {
        tr.classList.toggle('fila-activa', Number(tr.dataset.row) === activeRow);
      });

      next.disabled = n >= total();
    }

    ui.addEventListener('click', e => {
      const btn = e.target.closest('button[data-a]');
      if (!btn) return;
      const a = btn.dataset.a;
      if (a === 'next' && n < total()) n++;
      else if (a === 'reset') n = 0;
      else if (a === 'fail') { fallo = !fallo; n = 0; failBtn.setAttribute('aria-pressed', String(fallo)); }
      else return;
      draw();
    });
    n = isPrint ? total() + 1 : 0; // al exportar a PDF se muestra el recorrido completo
    draw();
  }

  // Reproducción automática compartida: avanza cada 2,6 s y se detiene al salir de la diapositiva
  function autoplay(box, btn, avanzar) {
    let t = null;
    const stop = () => { clearInterval(t); t = null; btn.setAttribute('aria-pressed', 'false'); btn.innerHTML = '<i class="fa-solid fa-play"></i> Reproducir'; };
    btn.addEventListener('click', () => {
      if (t) return stop();
      btn.setAttribute('aria-pressed', 'true'); btn.innerHTML = '<i class="fa-solid fa-pause"></i> Pausar';
      t = setInterval(() => { if (!Reveal.getCurrentSlide().contains(box)) return stop(); avanzar(); }, 2600);
    });
  }
  const PLAY = '<button type="button" data-play aria-pressed="false"><i class="fa-solid fa-play"></i> Reproducir</button>';

  // Design thinking: cinco fases; cada una recorta su parte de la ilustración original (assets/image2.png, 1773x592)
  const FASES = [
    { n: 'Empatizar', haces: 'Conocer a las personas usuarias', ia: 'Organizar notas de entrevistas', c: '#ff9f1c', x: 0.031 },
    { n: 'Definir', haces: 'Relacionar necesidades y problema', ia: 'Agrupar hallazgos', c: '#2ec4b6', x: 0.224 },
    { n: 'Idear', haces: 'Explorar y combinar alternativas', ia: 'Lluvia de ideas', c: '#b8e04a', x: 0.404 },
    { n: 'Prototipar', haces: 'Bocetar para comparar', ia: 'Generar bocetos visuales', c: '#c3a6ff', x: 0.597 },
    { n: 'Probar', haces: 'Evaluar con personas reales', ia: 'Clasificar comentarios', c: '#ff8a80', x: 0.79 }
  ];

  function fases(box) {
    const k = 340 / (1773 * 0.2); // el recorte de cada fase mide el 20 % del ancho de la ilustración
    let i = 0;
    box.innerHTML = '<div class="fases-ruta">' + FASES.map((f, j) => '<button type="button" class="fase-chip" style="--c:' + f.c + '"><b>' + (j + 1) + '</b> ' + f.n + '</button>').join('') + '</div>' +
      '<div class="fase-loop" aria-hidden="true"><span>↺ Es un ciclo: probar puede devolverte a cualquier fase</span></div>' +
      '<div class="fase-panel" aria-live="polite"><div class="fase-img" role="img"></div><div class="fase-info"><h3></h3>' +
      '<div class="fase-bloque"><small>Qué haces</small><p data-k="haces"></p></div><div class="fase-bloque"><small>Cómo puede apoyar la IA</small><p data-k="ia"></p></div>' +
      '<p class="fase-nota">La IA acompaña; no sustituye la conversación ni las pruebas con personas reales.</p></div></div>';
    const ui = controls(box, '<button type="button" data-a="-1">← Anterior</button><button type="button" data-a="1">Siguiente →</button>' + PLAY);
    const chips = [...box.querySelectorAll('.fase-chip')], img = box.querySelector('.fase-img'), panel = box.querySelector('.fase-panel');
    img.style.backgroundImage = 'url(assets/image2.png)';
    img.style.backgroundSize = (1773 * k) + 'px ' + (592 * k) + 'px';
    function draw() {
      const f = FASES[i];
      panel.style.setProperty('--c', f.c);
      img.style.backgroundPosition = (-f.x * 1773 * k) + 'px ' + (-0.16 * 592 * k) + 'px';
      img.setAttribute('aria-label', 'Ilustración de la fase ' + f.n);
      panel.querySelector('h3').textContent = (i + 1) + '. ' + f.n;
      panel.querySelector('[data-k=haces]').textContent = f.haces;
      panel.querySelector('[data-k=ia]').textContent = f.ia;
      chips.forEach((c, j) => { c.setAttribute('aria-pressed', String(j === i)); c.classList.toggle('previa', j < i); });
    }
    const ir = j => { i = (j + FASES.length) % FASES.length; draw(); };
    chips.forEach((c, j) => c.addEventListener('click', () => ir(j)));
    ui.querySelectorAll('[data-a]').forEach(b => b.addEventListener('click', () => ir(i + Number(b.dataset.a))));
    autoplay(box, ui.querySelector('[data-play]'), () => ir(i + 1));
    draw();
  }

  // Tres formas de pensar: pestañas con las tres columnas (qué es, qué aporta la IA, qué decides tú)
  const TIPOS = [
    { n: 'Divergente', ico: 'fa-arrows-split-up-and-left', c: '#ff9f1c', es: 'Abrir opciones', ia: 'Muchas variantes rápido', tu: 'Qué direcciones explorar' },
    { n: 'Convergente', ico: 'fa-filter', c: '#2ec4b6', es: 'Elegir y combinar', ia: 'Comparar y resumir', tu: 'Cuál vale la pena' },
    { n: 'Crítico', ico: 'fa-scale-balanced', c: '#c3a6ff', es: 'Cuestionar y verificar', ia: 'Posibles objeciones', tu: 'Si es cierto y útil' }
  ];
  const COLS = [['es', 'Qué es', 'fa-lightbulb'], ['ia', 'Qué aporta la IA', 'fa-robot'], ['tu', 'Qué decides tú', 'fa-user']];

  function pensar(box) {
    const print = /print-pdf/i.test(location.search);
    let i = 0;
    const fila = t => '<div class="cartas" style="--c:' + t.c + '">' + COLS.map(([k, lab, ico]) =>
      '<div class="carta carta-' + k + '"><div class="carta-cab"><i class="fa-solid ' + ico + '"></i> ' + lab + '</div><p>' + t[k] + '</p></div>').join('') + '</div>';
    if (print) { // al exportar a PDF se muestran los tres tipos a la vez
      box.innerHTML = '<div class="pensar compacto">' + TIPOS.map(t => '<h3 style="--c:' + t.c + '"><i class="fa-solid ' + t.ico + '"></i> Pensamiento ' + t.n + '</h3>' + fila(t)).join('') + '</div>';
      return;
    }
    box.innerHTML = '<div class="pensar"><div class="pensar-tabs">' + TIPOS.map(t => '<button type="button" style="--c:' + t.c + '"><i class="fa-solid ' + t.ico + '"></i> ' + t.n + '</button>').join('') + '</div><div class="pensar-filas" aria-live="polite"></div></div>';
    const ui = controls(box, PLAY), tabs = [...box.querySelectorAll('.pensar-tabs button')], filas = box.querySelector('.pensar-filas');
    function draw() {
      filas.innerHTML = fila(TIPOS[i]);
      filas.setAttribute('aria-label', 'Pensamiento ' + TIPOS[i].n);
      tabs.forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
    }
    const ir = j => { i = j % TIPOS.length; draw(); };
    tabs.forEach((b, j) => b.addEventListener('click', () => ir(j)));
    autoplay(box, ui.querySelector('[data-play]'), () => ir(i + 1));
    draw();
  }

  const scenes = { tokens, ciclo };
  window.ANYTHING_CONFIG = [{ className: 'fases', defaults: {}, initialize: fases }, { className: 'pensar-3', defaults: {}, initialize: pensar }, { className: 'comparador', defaults: {}, initialize: comparador }, {
    className: 'escena3d',
    defaults: {},
    // las etiquetas se dibujan en canvas, así que hay que esperar a la fuente
    initialize: box => document.fonts.load('700 64px Outfit').finally(() => scenes[box.dataset.escena](box))
  }];
})();
