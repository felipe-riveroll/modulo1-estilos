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
  function stage(box, view, onPick) {
    let renderer;
    const print = /print-pdf/i.test(location.search);
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: print }); }
    catch (e) { box.textContent = 'Este navegador no puede mostrar gráficos 3D (WebGL).'; return null; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(W, H);
    box.appendChild(renderer.domElement);
    const scene = new THREE.Scene(), group = new THREE.Group();
    const camera = new THREE.PerspectiveCamera(35, W / H, 0.1, 100);
    camera.position.set(...view); camera.lookAt(0, 0.8, 0);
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
      ['1. Planea', 'Divide la meta en subtareas'],
      ['2. Actúa', 'Consulta el clima y a un agente experto en surf'],
      ['3. Observa', 'Mareas altas, sol y poca lluvia'],
      ['4. Entrega', 'Propone la mejor semana']
    ];
    let current = 0;
    const st = stage(box, [0, 10, 10], select);
    if (!st) return;
    const nodes = steps.map(([name], i) => {
      const a = -Math.PI / 2 + i * Math.PI / 2;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.7, 32, 24), new THREE.MeshLambertMaterial({ color: COLORS[i] }));
      ball.position.set(Math.cos(a) * 4.2, 0.6, Math.sin(a) * 2.6);
      ball.userData.i = i;
      const text = label(name, 0.6);
      text.position.copy(ball.position).y += 1.2;
      st.group.add(ball, text);
      return ball;
    });
    nodes.forEach((n, i) => {
      const to = nodes[(i + 1) % 4].position, dir = to.clone().sub(n.position), len = dir.length();
      dir.normalize();
      st.group.add(new THREE.ArrowHelper(dir, n.position.clone().addScaledVector(dir, 0.9), len - 1.8, 0x12343b, 0.45, 0.3));
    });
    const ui = controls(box, steps.map(([name]) => '<button type="button">' + name + '</button>').join('') + '<p aria-live="polite"></p>');
    const buttons = ui.querySelectorAll('button');
    function select(i) {
      current = i;
      ui.querySelector('p').textContent = steps[i][0] + ': ' + steps[i][1];
      buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
    }
    buttons.forEach((b, i) => b.addEventListener('click', () => select(i)));
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    st.onTick(t => nodes.forEach((n, i) => n.scale.setScalar(i !== current ? 1 : calm ? 1.3 : 1.3 + Math.sin(t / 250) * 0.08)));
    select(0);
    st.start();
  }

  const scenes = { tokens, ciclo };
  window.ANYTHING_CONFIG = [{
    className: 'escena3d',
    defaults: {},
    // las etiquetas se dibujan en canvas, así que hay que esperar a la fuente
    initialize: box => document.fonts.load('700 64px Outfit').finally(() => scenes[box.dataset.escena](box))
  }];
})();
