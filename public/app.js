const socket = io();
let miUsuario = '';
let miSala = '';
let misCartas = [];
let miEnvido = 0;
let turnoActual = '';
let manoActiva = false;

let localStream = null;
let peerConnection = null;
let microfonoActivo = false;
const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

function obtenerIconoPalo(palo, x, y, escala = 1, rotacion = 0) {
  const tf = `translate(${x}, ${y}) rotate(${rotacion}) scale(${escala})`;
  if (palo === 'oro') {
    return `<g transform="${tf}">
      <circle cx="0" cy="0" r="10.5" fill="#facc15" stroke="#1e293b" stroke-width="1.2"/>
      <circle cx="0" cy="0" r="8" fill="#fde047" stroke="#854d0e" stroke-width="0.8"/>
      <path d="M-3.5 -2 Q0 -5 3.5 -2 M-2 -0.5 h1.5 M1 -0.5 h1.5 M-2.5 2.5 Q0 4.5 2.5 2.5" fill="none" stroke="#854d0e" stroke-width="0.9" stroke-linecap="round"/>
    </g>`;
  }
  if (palo === 'copa') {
    return `<g transform="${tf}">
      <path d="M-7 -10 H7 L5.5 -2 C4.5 2 2 3 1.5 3 V7 H5.5 V9.5 H-5.5 V7 H-1.5 V3 C-2 3 -4.5 2 -5.5 -2 Z" fill="#facc15" stroke="#1e293b" stroke-width="1.1"/>
      <path d="M-6.3 -7 H6.3 L5.2 -2.2 H-5.2 Z" fill="#dc2626"/>
      <line x1="-6" y1="-4.5" x2="6" y2="-4.5" stroke="#facc15" stroke-width="0.8" stroke-dasharray="1.5 1.5"/>
    </g>`;
  }
  if (palo === 'espada') {
    return `<g transform="${tf}">
      <path d="M0 -14 L2.4 -10 L2 6 H-2 L-2.4 -10 Z" fill="#60a5fa" stroke="#1e293b" stroke-width="1"/>
      <line x1="0" y1="-12" x2="0" y2="5" stroke="#eff6ff" stroke-width="0.8"/>
      <rect x="-5.5" y="6" width="11" height="2.4" rx="1" fill="#facc15" stroke="#1e293b" stroke-width="0.9"/>
      <rect x="-1.4" y="8.4" width="2.8" height="4.2" fill="#dc2626" stroke="#1e293b" stroke-width="0.8"/>
      <circle cx="0" cy="13.5" r="1.8" fill="#facc15" stroke="#1e293b" stroke-width="0.8"/>
    </g>`;
  }
  return `<g transform="${tf}">
    <path d="M-2.2 -13 C0 -14.5 2.4 -13.5 2.8 -10 L3.5 9 C3.7 12.5 1.5 14 -0.8 13.5 C-3 13 -3.5 10.5 -3.2 7 Z" fill="#65a30d" stroke="#1e293b" stroke-width="1.1"/>
    <path d="M-1 -10 L1.5 -6 M-1.5 -2 L1.8 2 M-1.2 6 L1.5 9" stroke="#dc2626" stroke-width="1.3" stroke-linecap="round"/>
    <ellipse cx="-3" cy="-4" rx="1.6" ry="0.9" fill="#facc15" stroke="#1e293b" stroke-width="0.6"/>
    <ellipse cx="3.2" cy="4" rx="1.6" ry="0.9" fill="#facc15" stroke="#1e293b" stroke-width="0.6"/>
  </g>`;
}

function obtenerSVGNaipesEspanol(numero, palo) {
  if (numero === 1) {
    if (palo === 'oro') {
      return `<svg viewBox="0 0 80 112" class="naipe-svg">
        <path d="M22 26 L16 40 L20 56 L16 72 L24 84 H56 L64 72 L60 56 L64 40 L58 26 Z" fill="#16a34a" stroke="#1e293b" stroke-width="1.2"/>
        <path d="M26 22 H54 L50 32 H30 Z" fill="#dc2626" stroke="#1e293b" stroke-width="1.1"/>
        <rect x="24" y="80" width="32" height="10" rx="2" fill="#facc15" stroke="#1e293b" stroke-width="1.1"/>
        <text x="40" y="87.5" font-size="6.5" font-weight="900" text-anchor="middle" fill="#1e293b">BARAJA</text>
        <circle cx="40" cy="54" r="21" fill="#facc15" stroke="#1e293b" stroke-width="1.5"/>
        <circle cx="40" cy="54" r="16.5" fill="#fde047" stroke="#854d0e" stroke-width="1"/>
        <path d="M33 49 Q40 44 47 49 M35 53 h3 M42 53 h3 M35 59 Q40 63 45 59" fill="none" stroke="#854d0e" stroke-width="1.4" stroke-linecap="round"/>
      </svg>`;
    }
    if (palo === 'copa') {
      return `<svg viewBox="0 0 80 112" class="naipe-svg">
        <polygon points="34,20 40,12 46,20" fill="#facc15" stroke="#1e293b" stroke-width="1.2"/>
        <path d="M22 24 H58 L53 56 C50 68 30 68 27 56 Z" fill="#facc15" stroke="#1e293b" stroke-width="1.5"/>
        <path d="M24 34 H56 L53 54 C50 63 30 63 27 54 Z" fill="#dc2626"/>
        <line x1="25" y1="43" x2="55" y2="43" stroke="#facc15" stroke-width="2" stroke-dasharray="3 2"/>
        <rect x="36" y="65" width="8" height="22" fill="#facc15" stroke="#1e293b" stroke-width="1.4"/>
        <ellipse cx="40" cy="76" rx="7" ry="3.5" fill="#fde047" stroke="#1e293b" stroke-width="1.2"/>
        <path d="M23 94 H57 L51 87 H29 Z" fill="#facc15" stroke="#1e293b" stroke-width="1.5"/>
      </svg>`;
    }
    if (palo === 'espada') {
      return `<svg viewBox="0 0 80 112" class="naipe-svg">
        <g transform="translate(40,56) rotate(-32)">
          <path d="M0 -44 L4.5 -35 L3.8 18 H-3.8 L-4.5 -35 Z" fill="#60a5fa" stroke="#1e293b" stroke-width="1.4"/>
          <line x1="0" y1="-40" x2="0" y2="16" stroke="#eff6ff" stroke-width="1.2"/>
          <path d="M-12 18 H12 L10 23 H-10 Z" fill="#facc15" stroke="#1e293b" stroke-width="1.3"/>
          <rect x="-2.8" y="23" width="5.6" height="12" fill="#dc2626" stroke="#1e293b" stroke-width="1.2"/>
          <circle cx="0" cy="38" r="3.5" fill="#facc15" stroke="#1e293b" stroke-width="1.2"/>
        </g>
      </svg>`;
    }
    return `<svg viewBox="0 0 80 112" class="naipe-svg">
      <g transform="translate(40,56) rotate(-28)">
        <path d="M-5 -42 C0 -46 5 -43 6 -34 L8 32 C8.5 40 3 44 -2 43 C-7 42 -8 35 -7.5 26 Z" fill="#65a30d" stroke="#1e293b" stroke-width="1.5"/>
        <path d="M-2 -32 L3 -22 M-3 -10 L4 -2 M-2 12 L3 22" stroke="#dc2626" stroke-width="2.2" stroke-linecap="round"/>
        <ellipse cx="-7" cy="-16" rx="3.5" ry="2" fill="#facc15" stroke="#1e293b" stroke-width="1"/>
        <ellipse cx="7.5" cy="8" rx="3.5" ry="2" fill="#facc15" stroke="#1e293b" stroke-width="1"/>
      </g>
    </svg>`;
  }

  if (numero >= 11) {
    const colorTunica = palo === 'oro' ? '#facc15' : palo === 'copa' ? '#dc2626' : palo === 'espada' ? '#3b82f6' : '#65a30d';
    const colorSec = palo === 'oro' ? '#dc2626' : palo === 'copa' ? '#facc15' : palo === 'espada' ? '#dc2626' : '#facc15';
    const iconoEmblema = obtenerIconoPalo(palo, 20, 26, 0.72, 0);

    if (numero === 11) {
      return `<svg viewBox="0 0 80 112" class="naipe-svg">
        ${iconoEmblema}
        <path d="M22 68 Q26 52 46 54 L54 42 L62 46 L56 62 L58 92 H51 L49 74 L32 74 L28 92 H21 Z" fill="#92400e" stroke="#1e293b" stroke-width="1.3"/>
        <circle cx="40" cy="23" r="6" fill="#fed7aa" stroke="#1e293b" stroke-width="1.2"/>
        <path d="M34 20 Q40 14 46 20 Z" fill="${colorSec}" stroke="#1e293b" stroke-width="1"/>
        <path d="M33 29 H47 L49 54 H31 Z" fill="${colorTunica}" stroke="#1e293b" stroke-width="1.2"/>
        <path d="M38 54 L36 78 H43 L44 54 Z" fill="${colorSec}" stroke="#1e293b" stroke-width="1.1"/>
      </svg>`;
    }
    return `<svg viewBox="0 0 80 112" class="naipe-svg">
      ${iconoEmblema}
      <polygon points="37,16 40,10 43,14 46,10 49,16" fill="#facc15" stroke="#1e293b" stroke-width="1.1"/>
      <circle cx="43" cy="24" r="6.5" fill="#fed7aa" stroke="#1e293b" stroke-width="1.2"/>
      <path d="M38 27 Q43 34 48 27" fill="#e2e8f0" stroke="#1e293b" stroke-width="1"/>
      <path d="M31 31 H55 L52 41 H34 Z" fill="#f8fafc" stroke="#1e293b" stroke-width="1.1"/>
      <path d="M32 41 H54 L60 94 H26 Z" fill="${colorTunica}" stroke="#1e293b" stroke-width="1.4"/>
      <path d="M40 41 H46 L48 94 H38 Z" fill="${colorSec}" stroke="#1e293b" stroke-width="1"/>
      <ellipse cx="36" cy="96" rx="4.5" ry="2" fill="#1e293b"/>
      <ellipse cx="50" cy="96" rx="4.5" ry="2" fill="#1e293b"/>
    </svg>`;
  }

  const layouts = {
    2: [[40, 30, 1.15, 0], [40, 82, 1.15, 180]],
    3: [[27, 28, 1.05, 0], [53, 56, 1.05, 0], [27, 84, 1.05, 180]],
    4: [[26, 28, 1.0, 0], [54, 28, 1.0, 0], [26, 84, 1.0, 180], [54, 84, 1.0, 180]],
    5: [[26, 27, 0.95, 0], [54, 27, 0.95, 0], [40, 56, 1.05, palo === 'espada' || palo === 'basto' ? 90 : 0], [26, 85, 0.95, 180], [54, 85, 0.95, 180]],
    6: [[26, 26, 0.92, 0], [54, 26, 0.92, 0], [26, 56, 0.92, 0], [54, 56, 0.92, 0], [26, 86, 0.92, 180], [54, 86, 0.92, 180]],
    7: [[26, 25, 0.88, 0], [54, 25, 0.88, 0], [40, 41, 0.88, palo === 'espada' || palo === 'basto' ? 90 : 0], [26, 57, 0.88, 0], [54, 57, 0.88, 0], [26, 87, 0.88, 180], [54, 87, 0.88, 180]]
  };

  const items = layouts[numero] || [[40, 56, 1, 0]];
  const svgInner = items.map(([x, y, sc, rot]) => obtenerIconoPalo(palo, x, y, sc, rot)).join('');
  return `<svg viewBox="0 0 80 112" class="naipe-svg">${svgInner}</svg>`;
}

function crearElementoCartaHTML(carta) {
  return `
    <div class="naipe-borde-exterior pinta-${carta.palo}">
      <div class="naipe-esquina-sup">
        <span class="naipe-num">${carta.numero}</span>
      </div>
      <div class="naipe-centro">
        ${obtenerSVGNaipesEspanol(carta.numero, carta.palo)}
      </div>
      <div class="naipe-esquina-inf">
        <span class="naipe-num">${carta.numero}</span>
      </div>
    </div>
  `;
}

// --- RENDERIZADO DE FÓSFOROS (ESTILO ANOTADOR DE TRUCO) ---
function crearSVGCajaFosforos(cantidad) {
  const fosforo = (x1, y1, x2, y2, hx, hy) => `
    <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fde68a" stroke-width="3.6" stroke-linecap="round"/>
    <circle cx="${hx}" cy="${hy}" r="2.7" fill="#dc2626"/>
  `;

  let trazos = '';
  if (cantidad >= 1) trazos += fosforo(8, 10, 8, 42, 8, 9);
  if (cantidad >= 2) trazos += fosforo(12, 8, 42, 8, 43, 8);
  if (cantidad >= 3) trazos += fosforo(44, 12, 44, 42, 44, 43);
  if (cantidad >= 4) trazos += fosforo(40, 44, 10, 44, 9, 44);
  if (cantidad >= 5) trazos += fosforo(13, 39, 39, 13, 40, 12);

  return `<svg viewBox="0 0 52 52" class="caja-fosforos-svg">${trazos}</svg>`;
}

function renderizarMarcadorFosforos(puntosEquipos) {
  [1, 2].forEach(eq => {
    const pts = Math.min(30, Math.max(0, puntosEquipos[eq] || 0));
    const subtituloEl = document.getElementById(`estado-eq${eq}`);
    const contenedorEl = document.getElementById(`fosforos-eq${eq}`);
    if (!subtituloEl || !contenedorEl) return;

    const esBuenas = pts > 15;
    const ptsTramo = esBuenas ? pts - 15 : pts;

    subtituloEl.textContent = esBuenas ? `${ptsTramo} BUENAS (${pts})` : `${pts} MALAS`;
    subtituloEl.className = `anotador-subtitulo ${esBuenas ? 'buenas' : 'malas'}`;

    let htmlCajas = '';
    for (let bloque = 0; bloque < 3; bloque++) {
      const cantEnBloque = Math.max(0, Math.min(5, ptsTramo - bloque * 5));
      htmlCajas += `<div class="caja-fosforo-slot">${crearSVGCajaFosforos(cantEnBloque)}</div>`;
    }
    contenedorEl.innerHTML = htmlCajas;
  });
}

async function autenticar(tipo) {
  const usuario = document.getElementById('auth-usuario').value.trim();
  const clave = document.getElementById('auth-clave').value.trim();
  const sala = document.getElementById('auth-sala').value.trim() || 'mesa1';
  const maxJugadores = document.getElementById('auth-modo').value;
  const errorLbl = document.getElementById('auth-error');

  try {
    const res = await fetch(`/api/${tipo}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario, clave })
    });
    const data = await res.json();

    if (!res.ok) {
      errorLbl.textContent = data.error;
      return;
    }

    miUsuario = data.usuario;
    miSala = sala;

    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('game-screen').classList.remove('hidden');
    document.getElementById('lbl-usuario').textContent = miUsuario;
    document.getElementById('lbl-sala').textContent = miSala;

    renderizarMarcadorFosforos({ 1: 0, 2: 0 });
    socket.emit('unirse_sala', { salaId: miSala, usuario: miUsuario, maxJugadores });
  } catch (err) {
    errorLbl.textContent = 'Error de conexión con el servidor.';
  }
}

const ROTACIONES_PILA = [-5, 1, 6];

function buscarPila(usuario) {
  return [...document.querySelectorAll('#cartas-mesa .pila-jugador')]
    .find(p => p.dataset.usuario === usuario) || null;
}

function crearPila(usuario, equipo) {
  const pila = document.createElement('div');
  pila.className = 'pila-jugador';
  pila.dataset.usuario = usuario;

  const tag = document.createElement('span');
  tag.className = `tag-jugador tag-eq-${equipo}`;
  tag.textContent = `${usuario} (Eq.${equipo})`;

  const zona = document.createElement('div');
  zona.className = 'pila-cartas';

  pila.appendChild(tag);
  pila.appendChild(zona);
  document.getElementById('cartas-mesa').appendChild(pila);
  return pila;
}

function sincronizarPilas(jugadores) {
  const nombres = new Set(jugadores.map(j => j.usuario));
  document.querySelectorAll('#cartas-mesa .pila-jugador').forEach(p => {
    if (!nombres.has(p.dataset.usuario)) p.remove();
  });
  jugadores.forEach(j => {
    const pila = buscarPila(j.usuario) || crearPila(j.usuario, j.equipo);
    const tag = pila.querySelector('.tag-jugador');
    tag.className = `tag-jugador tag-eq-${j.equipo}`;
    tag.textContent = `${j.usuario} (Eq.${j.equipo})`;
    pila.classList.toggle('turno-activo', j.usuario === turnoActual);
  });
}

function renderizarRondas(rondas) {
  document.querySelectorAll('#marcador-rondas .ronda-chip').forEach((chip, i) => {
    const r = rondas[i];
    chip.className = 'ronda-chip';
    if (r === 'parda') chip.classList.add('ronda-parda');
    else if (r) chip.classList.add(`ronda-eq-${r}`);
    else if (manoActiva && i === rondas.length) chip.classList.add('actual');
  });
}

function mostrarAviso(texto) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = texto;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2500);
}

socket.on('aviso_juego', mostrarAviso);

socket.on('estado_sala', ({ jugadores, puntosEquipos, maxJugadores, turnoActual: turno, manoActiva: activa, rondas }) => {
  turnoActual = turno || '';
  manoActiva = !!activa;

  renderizarMarcadorFosforos(puntosEquipos || { 1: 0, 2: 0 });

  const listaDiv = document.getElementById('lista-jugadores');
  listaDiv.innerHTML = jugadores.map(j =>
    `<span class="badge-equipo eq-${j.equipo}">Eq.${j.equipo}: ${j.usuario}</span>`
  ).join(' ') + ` <small>(${jugadores.length}/${maxJugadores})</small>`;

  const turnoDiv = document.getElementById('turno-indicador');
  const esMiTurno = turnoActual && turnoActual === miUsuario;
  turnoDiv.classList.toggle('mi-turno', !!esMiTurno);
  if (!turnoActual) turnoDiv.textContent = 'Esperando inicio de mano';
  else if (esMiTurno) turnoDiv.textContent = '¡Es tu turno! Elegí una carta';
  else turnoDiv.textContent = `Turno actual: ${turnoActual}`;

  sincronizarPilas(jugadores);
  renderizarRondas(rondas || []);
  renderizarMisCartas();
});

function agregarBot() {
  socket.emit('agregar_bot', miSala);
}

function quitarBots() {
  socket.emit('quitar_bots', miSala);
}

function repartirCartas() {
  socket.emit('repartir', miSala);
}

function irseAlMazo() {
  if (!manoActiva) {
    mostrarAviso('No hay una mano en juego.');
    return;
  }
  if (!confirm('¿Seguro que querés irte al mazo? Le das los puntos al equipo rival.')) return;
  socket.emit('irse_al_mazo');
}

socket.on('tus_cartas', (payload) => {
  if (Array.isArray(payload)) {
    misCartas = payload;
    miEnvido = 0;
  } else {
    misCartas = payload.cartas || [];
    miEnvido = payload.envido ?? 0;
  }
  document.getElementById('mi-envido-valor').textContent = misCartas.length ? `${miEnvido} pts` : '--';
  renderizarMisCartas();
});

socket.on('limpiar_mesa', () => {
  document.querySelectorAll('#cartas-mesa .pila-cartas').forEach(z => { z.innerHTML = ''; });
  limpiarCantos();
  const senasCont = document.getElementById('senas-recibidas');
  if (senasCont) senasCont.innerHTML = '';
});

function renderizarMisCartas() {
  const contenedor = document.getElementById('mis-cartas');
  contenedor.innerHTML = '';
  const miTurno = turnoActual === miUsuario;

  misCartas.forEach((carta, index) => {
    const div = document.createElement('div');
    div.className = `carta-espanola palo-${carta.palo}${miTurno ? '' : ' bloqueada'}`;
    div.innerHTML = crearElementoCartaHTML(carta);
    div.onclick = () => tirarCarta(index);
    contenedor.appendChild(div);
  });
}

function tirarCarta(index) {
  if (turnoActual !== miUsuario) {
    mostrarAviso(turnoActual ? `No es tu turno, juega ${turnoActual}.` : 'Todavía no empezó la mano.');
    return;
  }
  const carta = misCartas.splice(index, 1)[0];
  if (!carta) return;
  renderizarMisCartas();
  socket.emit('tirar_carta', { salaId: miSala, carta });
}

socket.on('carta_tirada', ({ usuario, equipo, carta }) => {
  const pila = buscarPila(usuario) || crearPila(usuario, equipo);
  const zona = pila.querySelector('.pila-cartas');
  const i = zona.children.length;

  const el = document.createElement('div');
  el.className = `carta-espanola carta-en-pila palo-${carta.palo}`;
  el.style.left = `${i * 34}px`;
  el.style.top = `${i * 8}px`;
  el.style.zIndex = i + 1;
  el.style.setProperty('--rot', `${ROTACIONES_PILA[i % ROTACIONES_PILA.length]}deg`);
  el.innerHTML = crearElementoCartaHTML(carta);
  zona.appendChild(el);
});

// --- SEÑAS PRIVADAS DE EQUIPO (INCLUYENDO BOTS) ---
function enviarSena(senaId, texto) {
  if (!miSala || !miUsuario) return;
  socket.emit('hacer_sena', { salaId: miSala, senaId, texto });
  mostrarToastSena({ de: miUsuario, texto, esBot: false, propia: true });
}

function mostrarToastSena({ de, texto, esBot, propia = false }) {
  const cont = document.getElementById('senas-recibidas');
  if (!cont) return;

  const badge = document.createElement('div');
  badge.className = `sena-item ${esBot ? 'sena-bot' : ''} ${propia ? 'sena-propia' : ''}`;
  const origen = propia ? 'Vos' : `${de}${esBot ? ' 🤖' : ''}`;
  badge.innerHTML = `<span class="sena-de">${origen}:</span> <strong>${texto}</strong>`;
  cont.prepend(badge);

  while (cont.children.length > 3) {
    cont.lastChild.remove();
  }

  setTimeout(() => badge.classList.add('sena-saliendo'), 5200);
  setTimeout(() => badge.remove(), 6000);
}

socket.on('sena_equipo', (payload) => {
  if (payload.de === miUsuario) return;
  mostrarToastSena({ de: payload.de, texto: payload.texto, esBot: payload.esBot, propia: false });
});

function cantar(canto) {
  socket.emit('cantar', { salaId: miSala, usuario: miUsuario, canto });
}

function cantarMisTantos() {
  socket.emit('cantar_envido_puntos', { salaId: miSala, usuario: miUsuario });
}

function resolverEnvido() {
  socket.emit('resolver_envido', miSala);
}

const DURACION_CANTO = 5;

function limpiarCantos() {
  const cont = document.getElementById('cantos-container');
  cont.querySelectorAll('.canto-banner').forEach(b => clearInterval(b._timer));
  cont.innerHTML = '';
}

function claseCanto(texto) {
  const t = texto.toUpperCase();
  if (t.includes('MAZO')) return 'canto-mazo';
  if (t.includes('NO QUIERO')) return 'canto-no';
  if (t.includes('QUIERO')) return 'canto-si';
  return '';
}

function mostrarCanto(texto) {
  const cont = document.getElementById('cantos-container');
  const banner = document.createElement('div');
  banner.className = `canto-banner ${claseCanto(texto)}`;

  const spanTexto = document.createElement('span');
  spanTexto.className = 'canto-texto';
  spanTexto.textContent = texto;

  const contador = document.createElement('span');
  contador.className = 'canto-contador';
  contador.textContent = DURACION_CANTO;

  const barra = document.createElement('span');
  barra.className = 'canto-barra';
  barra.style.animationDuration = `${DURACION_CANTO}s`;

  banner.append(spanTexto, contador, barra);
  cont.appendChild(banner);

  while (cont.children.length > 3) {
    clearInterval(cont.firstChild._timer);
    cont.firstChild.remove();
  }

  let restante = DURACION_CANTO;
  banner._timer = setInterval(() => {
    restante--;
    if (restante <= 0) {
      clearInterval(banner._timer);
      banner.remove();
    } else {
      contador.textContent = restante;
    }
  }, 1000);
}

socket.on('canto_anunciado', ({ usuario, canto }) => {
  const limpio = String(canto).replace(/[¡!]/g, '');
  mostrarCanto(`${usuario}: ¡${limpio}!`);
});

function modificarPuntoEquipo(equipo, cantidad) {
  socket.emit('sumar_punto_equipo', { salaId: miSala, equipo, cantidad });
}

// --- BITÁCORA / CHAT DE TEXTO (SE BORRA AUTOMÁTICAMENTE A LOS 10 SEGUNDOS) ---
function enviarChat(e) {
  e.preventDefault();
  const input = document.getElementById('chat-input');
  const texto = input.value.trim();
  if (!texto) return;
  socket.emit('chat_enviar', { salaId: miSala, usuario: miUsuario, texto });
  input.value = '';
}

socket.on('chat_mensaje', ({ usuario, texto }) => {
  const caja = document.getElementById('chat-mensajes');
  const div = document.createElement('div');
  if (usuario === 'Sistema' || usuario === 'Árbitro' || usuario === 'Bot' || usuario === 'Envido' || usuario === 'Canto') {
    div.className = 'msg-sistema msg-efimero';
    div.textContent = `[${usuario}] ${texto}`;
  } else {
    div.className = 'msg msg-efimero';
    div.innerHTML = `<strong>${usuario}:</strong> ${texto}`;
  }
  caja.appendChild(div);
  caja.scrollTop = caja.scrollHeight;

  setTimeout(() => div.classList.add('msg-saliendo'), 9200);
  setTimeout(() => div.remove(), 10000);
});

// --- CHAT DE VOZ ---
async function toggleVoz() {
  const btn = document.getElementById('btn-voz');
  const estado = document.getElementById('voz-estado');

  if (!microfonoActivo) {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      microfonoActivo = true;
      btn.textContent = '🎙️ Silenciar Micrófono';
      btn.className = 'btn-voz-on';
      estado.textContent = 'Micrófono activo y transmitiendo';
      iniciarConexionVoz(true);
    } catch (err) {
      alert('No se pudo acceder al micrófono. Verificá los permisos del navegador.');
    }
  } else {
    localStream.getTracks().forEach(track => track.stop());
    microfonoActivo = false;
    btn.textContent = '🔇 Activar Micrófono';
    btn.className = 'btn-voz-off';
    estado.textContent = 'Micrófono silenciado';
  }
}

function crearPeerConnection() {
  peerConnection = new RTCPeerConnection(rtcConfig);

  if (localStream) {
    localStream.getTracks().forEach(track => peerConnection.addTrack(track, localStream));
  }

  peerConnection.ontrack = (event) => {
    const audioRemoto = document.getElementById('audio-remoto');
    audioRemoto.srcObject = event.streams[0];
    document.getElementById('voz-estado').textContent = '🔊 Audio conectado';
  };

  peerConnection.onicecandidate = (event) => {
    if (event.candidate) {
      socket.emit('webrtc_signal', { salaId: miSala, signal: { candidate: event.candidate } });
    }
  };
}

async function iniciarConexionVoz(esIniciador) {
  crearPeerConnection();
  if (esIniciador) {
    const offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    socket.emit('webrtc_signal', { salaId: miSala, signal: { sdp: peerConnection.localDescription } });
  }
}

socket.on('webrtc_nuevo_par', () => {
  if (microfonoActivo) iniciarConexionVoz(true);
});

socket.on('webrtc_signal', async (signal) => {
  if (!peerConnection) crearPeerConnection();

  if (signal.sdp) {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(signal.sdp));
    if (signal.sdp.type === 'offer') {
      const answer = await peerConnection.createAnswer();
      await peerConnection.setLocalDescription(answer);
      socket.emit('webrtc_signal', { salaId: miSala, signal: { sdp: peerConnection.localDescription } });
    }
  } else if (signal.candidate) {
    await peerConnection.addIceCandidate(new RTCIceCandidate(signal.candidate));
  }
});
