// Fundo 3D das telas de login: uma cidade de gráficos cortada por vias de luz (o tráfego).
// Desenho próprio em canvas, sem biblioteca. Só roda com o login visível e respeita "reduzir movimento".
(() => {
  const login = document.getElementById('login'), cv = document.getElementById('fundo-3d');
  if (!login || !cv) return;
  const cx = cv.getContext('2d'), parado = matchMedia('(prefers-reduced-motion: reduce)');
  let semente = 7;
  const sorte = (a, b) => { semente = (semente * 16807) % 2147483647; return a + (b - a) * semente / 2147483647; };
  const LONGE = 46, PERTO = 1.6;
  const curva = z => 2.6 * Math.sin(z / 17);
  // Prédios-gráfico: cada quarteirão sobe em direção ao fundo, como uma curva de resultado.
  const predios = [];
  for (const lado of [-1, 1]) for (let i = 0; i < 17; i++) for (let j = 0; j < 4; j++) {
    const z = 4.2 + i * 2.35, sobe = .7 + i * .24;
    predios.push({x: lado * (3.3 + j * 2.1), z, l: 1.25, p: 1.25, h: Math.max(.35, sobe * sorte(.55, 1.15) + j * sorte(.1, .7)), lado, j});
  }
  predios.sort((a, b) => b.z - a.z || Math.abs(b.x) - Math.abs(a.x));
  const vias = [-1.95, -1.35, -.75, .75, 1.35, 1.95];
  const luzes = Array.from({length: 120}, (_, i) => {
    const via = vias[i % 6];
    return {via, z: PERTO + (LONGE - PERTO) * sorte(0, 1) ** 1.6, v: sorte(3.5, 8) * (via < 0 ? -1 : 1), c: sorte(1.8, 6), cor: via < 0 ? '190,225,255' : i % 4 ? '40,140,255' : '0,205,255'};
  });
  let L = 0, A = 0, f = 1, vx = 0, hy = 0, alvoX = 0, alvoY = 0, camX = 0, camY = 1.75, antes = 0, quadro = 0;
  const pt = (x, y, z) => [vx + (x + curva(z) - camX) * f / z, hy + (camY - y) * f / z];
  const nevoa = z => Math.max(0, 1 - z / LONGE);
  function medir() {
    const r = Math.min(devicePixelRatio || 1, 1.5);
    L = login.clientWidth; A = login.clientHeight;
    cv.width = Math.round(L * r); cv.height = Math.round(A * r);
    cx.setTransform(r, 0, 0, r, 0, 0);
    const estreito = L <= 820;
    vx = estreito ? L / 2 : L * .31; hy = estreito ? Math.min(250, A * .34) : A * .64;
    f = estreito ? Math.max(L * .75, 330) : Math.max(A * .78, L * .4);
  }
  const face = (p, cor) => { cx.fillStyle = cor; cx.beginPath(); p.forEach((q, i) => i ? cx.lineTo(q[0], q[1]) : cx.moveTo(q[0], q[1])); cx.closePath(); cx.fill(); };
  function predio(b) {
    const x0 = b.x - b.l / 2, x1 = b.x + b.l / 2, z0 = b.z, z1 = b.z + b.p, n = nevoa(b.z);
    if (n < .03) return;
    const [a1, a2, a3, a4] = [pt(x0, 0, z0), pt(x1, 0, z0), pt(x1, b.h, z0), pt(x0, b.h, z0)], t3 = pt(x1, b.h, z1), t4 = pt(x0, b.h, z1);
    // Lateral voltada para a via
    const xi = b.lado < 0 ? x1 : x0, s = [pt(xi, 0, z0), pt(xi, 0, z1), pt(xi, b.h, z1), pt(xi, b.h, z0)];
    const gl = cx.createLinearGradient(0, s[3][1], 0, s[0][1]);
    gl.addColorStop(0, `rgba(${30 + 40 * n | 0},${96 + 70 * n | 0},${170 + 70 * n | 0},${.25 + .7 * n})`); gl.addColorStop(1, `rgba(8,26,54,${.4 + .6 * n})`);
    face(s, gl);
    const gf = cx.createLinearGradient(0, a4[1], 0, a1[1]);
    gf.addColorStop(0, `rgba(${16 + 14 * n | 0},${54 + 36 * n | 0},${106 + 50 * n | 0},${.3 + .7 * n})`); gf.addColorStop(1, `rgba(7,18,38,${.4 + .6 * n})`);
    face([a1, a2, a3, a4], gf);
    if (b.h < camY + 6) face([a4, a3, t3, t4], `rgba(${40 + 50 * n | 0},${110 + 50 * n | 0},${185 + 45 * n | 0},${.2 + .6 * n})`);
    // Janelas: linhas de luz na lateral
    cx.strokeStyle = `rgba(150,220,255,${.6 * n})`; cx.lineWidth = Math.max(.5, 9 / b.z * .5); cx.beginPath();
    for (let y = .35; y < b.h - .1; y += .38) { const p = pt(xi, y, z0 + .15), q = pt(xi, y, z1 - .15); cx.moveTo(p[0], p[1]); cx.lineTo(q[0], q[1]); }
    cx.stroke();
    cx.strokeStyle = `rgba(90,170,245,${.3 * n})`; cx.beginPath();
    for (let y = .35; y < b.h - .1; y += .38) { const p = pt(x0 + .15, y, z0), q = pt(x1 - .15, y, z0); cx.moveTo(p[0], p[1]); cx.lineTo(q[0], q[1]); }
    cx.stroke();
    cx.strokeStyle = `rgba(150,215,255,${.65 * n})`; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(a4[0], a4[1]); cx.lineTo(a3[0], a3[1]); cx.lineTo(t3[0], t3[1]); cx.moveTo(s[3][0], s[3][1]); cx.lineTo(s[0][0], s[0][1]); cx.stroke();
  }
  function desenhar(t) {
    const ceu = cx.createLinearGradient(0, 0, 0, A);
    ceu.addColorStop(0, '#050d1c'); ceu.addColorStop(Math.min(.95, hy / A), '#0d2c55'); ceu.addColorStop(Math.min(1, hy / A + .03), '#081a36'); ceu.addColorStop(1, '#050d1c');
    cx.fillStyle = ceu; cx.fillRect(0, 0, L, A);
    const [hx] = pt(0, 0, LONGE), sol = cx.createRadialGradient(hx, hy, 0, hx, hy, f * .62);
    sol.addColorStop(0, 'rgba(60,165,255,.55)'); sol.addColorStop(.35, 'rgba(30,100,200,.2)'); sol.addColorStop(1, 'rgba(10,40,90,0)');
    cx.fillStyle = sol; cx.fillRect(0, 0, L, A);
    // Malha do chão
    cx.lineWidth = 1;
    for (let z = 2; z < LONGE; z += 1.2) { const a = pt(-24, 0, z), b = pt(24, 0, z); cx.strokeStyle = `rgba(90,160,230,${.2 * nevoa(z)})`; cx.beginPath(); cx.moveTo(a[0], a[1]); cx.lineTo(b[0], b[1]); cx.stroke(); }
    cx.strokeStyle = 'rgba(90,160,230,.1)'; cx.beginPath();
    for (let x = -24; x <= 24; x += 1.6) for (let z = PERTO; z < LONGE; z += 3) { const a = pt(x, 0, z), b = pt(x, 0, z + 3); z === PERTO && cx.moveTo(a[0], a[1]); cx.lineTo(b[0], b[1]); }
    cx.stroke();
    // Pista
    const esq = [], dir = [];
    for (let z = PERTO * .7; z < LONGE; z += 1.2) { esq.push(pt(-2.35, 0, z)); dir.unshift(pt(2.35, 0, z)); }
    face([...esq, ...dir], 'rgba(4,12,27,.8)');
    cx.strokeStyle = 'rgba(80,175,255,.55)'; cx.lineWidth = 1.5;
    for (const b of [esq, dir]) { cx.beginPath(); b.forEach((q, i) => i ? cx.lineTo(q[0], q[1]) : cx.moveTo(q[0], q[1])); cx.stroke(); }
    predios.forEach(predio);
    // Vias de luz
    cx.globalCompositeOperation = 'lighter'; cx.lineCap = 'butt';
    for (const c of luzes) {
      const passos = 10, sentido = Math.sign(c.v);
      let a = null;
      for (let i = 0; i <= passos; i++) {
        const z = c.z - sentido * c.c * (1 - i / passos);
        if (z < PERTO * .8 || z > LONGE) { a = null; continue; }
        const b = pt(c.via, .07, z);
        if (a) { cx.strokeStyle = `rgba(${c.cor},${(i / passos) ** 1.7 * Math.min(1, nevoa(z) * 1.8)})`; cx.lineWidth = Math.max(1.1, Math.min(8, 17 / z)); cx.beginPath(); cx.moveTo(a[0], a[1]); cx.lineTo(b[0], b[1]); cx.stroke(); }
        a = b;
      }
      if (a) {
        const r = Math.max(3, Math.min(26, 60 / c.z)), g = cx.createRadialGradient(a[0], a[1], 0, a[0], a[1], r);
        g.addColorStop(0, `rgba(${c.cor},${.75 * nevoa(c.z)})`); g.addColorStop(.35, `rgba(${c.cor},${.22 * nevoa(c.z)})`); g.addColorStop(1, `rgba(${c.cor},0)`);
        cx.fillStyle = g; cx.beginPath(); cx.arc(a[0], a[1], r, 0, 7); cx.fill();
      }
    }
    // Curva de resultado flutuando sobre os prédios, com um pulso que a percorre
    for (const lado of [-1, 1]) {
      const p = predios.filter(b => b.lado === lado && b.j === 0).reverse().slice(0, 11).map(b => pt(b.x, b.h + .35, b.z + b.p / 2));
      cx.strokeStyle = 'rgba(0,200,255,.5)'; cx.lineWidth = 1.6; cx.beginPath(); p.forEach((q, i) => i ? cx.lineTo(q[0], q[1]) : cx.moveTo(q[0], q[1])); cx.stroke();
      p.forEach((q, i) => { cx.fillStyle = `rgba(200,238,255,${.9 - i * .045})`; cx.beginPath(); cx.arc(q[0], q[1], Math.max(1, 3.4 - i * .16), 0, 7); cx.fill(); });
      const u = (t / 5200 + (lado > 0 ? .5 : 0)) % 1 * (p.length - 1), i = u | 0, k = u - i, x = p[i][0] + (p[i + 1][0] - p[i][0]) * k, y = p[i][1] + (p[i + 1][1] - p[i][1]) * k;
      const g = cx.createRadialGradient(x, y, 0, x, y, 16); g.addColorStop(0, 'rgba(210,245,255,.95)'); g.addColorStop(.3, 'rgba(0,190,255,.45)'); g.addColorStop(1, 'rgba(0,150,255,0)');
      cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, 16, 0, 7); cx.fill();
    }
    cx.globalCompositeOperation = 'source-over';
  }
  function passo(t) {
    quadro = 0;
    if (login.hidden || document.hidden) return;
    const dt = Math.min(.05, (t - antes) / 1000 || 0); antes = t;
    for (const c of luzes) { c.z += c.v * dt; if (c.z > LONGE + c.c) c.z = PERTO; else if (c.z < PERTO - c.c) c.z = LONGE; }
    const bal = Math.sin(t / 6000) * .12;
    camX += (alvoX * .55 + bal - camX) * .05; camY += (1.75 + alvoY * .28 - camY) * .05;
    login.style.setProperty('--gx', (alvoX * 5).toFixed(2) + 'deg'); login.style.setProperty('--gy', (-alvoY * 4).toFixed(2) + 'deg');
    desenhar(t);
    quadro = requestAnimationFrame(passo);
  }
  function ligar() {
    if (login.hidden) return;
    medir();
    if (parado.matches) { desenhar(1800); return; }
    if (!quadro && !document.hidden) quadro = requestAnimationFrame(t => { antes = t; passo(t); });
  }
  new MutationObserver(ligar).observe(login, {attributes: true, attributeFilter: ['hidden']});
  new ResizeObserver(ligar).observe(login);
  document.addEventListener('visibilitychange', ligar);
  parado.addEventListener('change', ligar);
  login.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !parado.matches) { alvoX = e.clientX / L * 2 - 1; alvoY = e.clientY / A * 2 - 1; } });
  ligar();
})();
