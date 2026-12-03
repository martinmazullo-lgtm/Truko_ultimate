const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const bcrypt = require('bcryptjs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const usuariosDB = {};
const salas = {};
const PUNTOS_PARTIDA = 30;

const JERARQUIA_TRUCO = {
  '1-espada': 14, '1-basto': 13, '7-espada': 12, '7-oro': 11,
  '3-espada': 10, '3-basto': 10, '3-oro': 10, '3-copa': 10,
  '2-espada': 9,  '2-basto': 9,  '2-oro': 9,  '2-copa': 9,
  '1-oro': 8,     '1-copa': 8,
  '12-espada': 7, '12-basto': 7, '12-oro': 7, '12-copa': 7,
  '11-espada': 6, '11-basto': 6, '11-oro': 6, '11-copa': 6,
  '7-basto': 4,   '7-copa': 4,
  '6-espada': 3,  '6-basto': 3,  '6-oro': 3,  '6-copa': 3,
  '5-espada': 2,  '5-basto': 2,  '5-oro': 2,  '5-copa': 2,
  '4-espada': 1,  '4-basto': 1,  '4-oro': 1,  '4-copa': 1
};

function crearMazo() {
  const palos = ['espada', 'basto', 'oro', 'copa'];
  const numeros = [1, 2, 3, 4, 5, 6, 7, 11, 12];
  const mazo = [];
  for (const palo of palos) {
    for (const numero of numeros) {
      mazo.push({
        numero,
        palo,
        id: `${numero}-${palo}`,
        poder: JERARQUIA_TRUCO[`${numero}-${palo}`]
      });
    }
  }
  return mazo.sort(() => Math.random() - 0.5);
}

function calcularPuntosEnvido(cartas) {
  if (!cartas || cartas.length === 0) return 0;
  const valorCarta = (n) => (n >= 10 ? 0 : n);
  const porPalo = { espada: [], basto: [], oro: [], copa: [] };

  for (const c of cartas) {
    if (porPalo[c.palo]) {
      porPalo[c.palo].push(valorCarta(c.numero));
    }
  }

  let maxEnvido = 0;
  for (const palo of Object.keys(porPalo)) {
    const vals = porPalo[palo].sort((a, b) => b - a);
    if (vals.length >= 2) {
      const suma = 20 + vals[0] + vals[1];
      if (suma > maxEnvido) maxEnvido = suma;
    } else if (vals.length === 1) {
      if (vals[0] > maxEnvido) maxEnvido = vals[0];
    }
  }
  return maxEnvido;
}

function resolverMano(rondas, equipoMano) {
  if (rondas.length < 2) return null;
  const [r1, r2, r3] = rondas;

  if (r1 !== 'parda' && r1 === r2) return r1;
  if (r1 === 'parda' && r2 !== 'parda') return r2;
  if (r1 !== 'parda' && r2 === 'parda') return r1;

  if (rondas.length < 3) return null;
  if (r3 !== 'parda') return r3;
  return r1 !== 'parda' ? r1 : equipoMano;
}

// --- RUTAS DE AUTENTICACIÓN ---
app.post('/api/registro', async (req, res) => {
  const { usuario, clave } = req.body;
  if (!usuario || !clave) return res.status(400).json({ error: 'Faltan datos' });
  if (usuariosDB[usuario]) return res.status(400).json({ error: 'El usuario ya existe' });

  const hash = await bcrypt.hash(clave, 10);
  usuariosDB[usuario] = { usuario, hash };
  res.json({ ok: true, usuario });
});

app.post('/api/login', async (req, res) => {
  const { usuario, clave } = req.body;
  const user = usuariosDB[usuario];
  if (!user) return res.status(400).json({ error: 'Usuario no encontrado' });

  const valida = await bcrypt.compare(clave, user.hash);
  if (!valida) return res.status(400).json({ error: 'Contraseña incorrecta' });

  res.json({ ok: true, usuario });
});

// --- FUNCIONES AUXILIARES DE SALA, PUNTOS, SEÑAS Y BOTS ---
function emitirEstadoSala(salaId) {
  const sala = salas[salaId];
  if (!sala) return;

  const turno = sala.manoActiva ? (sala.jugadores[sala.turnoIndex]?.usuario || '') : '';

  io.to(salaId).emit('estado_sala', {
    jugadores: sala.jugadores.map(j => ({
      usuario: j.usuario,
      esBot: j.esBot,
      equipo: j.equipo
    })),
    puntosEquipos: sala.puntosEquipos,
    maxJugadores: sala.maxJugadores,
    turnoActual: turno,
    manoActiva: sala.manoActiva,
    rondas: sala.rondas
  });
}

function cerrarMano(sala) {
  sala.manoActiva = false;
  sala.manoId++;
  sala.cartasRonda = [];
  sala.trucoPendiente = false;
  sala.envidoPendiente = false;
}

function adjudicarPuntos(salaId, equipo, cantidad, motivo) {
  const sala = salas[salaId];
  if (!sala || !equipo || cantidad === 0) return;

  const nuevosPuntos = (sala.puntosEquipos[equipo] || 0) + cantidad;
  sala.puntosEquipos[equipo] = Math.max(0, nuevosPuntos);

  const signo = cantidad > 0 ? `+${cantidad}` : `${cantidad}`;
  io.to(salaId).emit('chat_mensaje', {
    usuario: 'Árbitro',
    texto: `${signo} punto${Math.abs(cantidad) !== 1 ? 's' : ''} para el Equipo ${equipo} (${motivo}). Marcador: Eq.1 [${sala.puntosEquipos[1]}] - Eq.2 [${sala.puntosEquipos[2]}]`
  });

  if (sala.puntosEquipos[equipo] >= PUNTOS_PARTIDA) {
    cerrarMano(sala);
    io.to(salaId).emit('canto_anunciado', {
      usuario: `EQUIPO ${equipo}`,
      canto: `¡GANÓ LA PARTIDA (${sala.puntosEquipos[equipo]} PTS)!`
    });
    io.to(salaId).emit('chat_mensaje', {
      usuario: 'Sistema',
      texto: `🏆 ¡FIN DE LA PARTIDA! El Equipo ${equipo} alcanzó ${sala.puntosEquipos[equipo]} puntos. El marcador se reinició a 0 para la revancha.`
    });
    sala.puntosEquipos = { 1: 0, 2: 0 };
  }

  emitirEstadoSala(salaId);
}

function enviarSenaEquipo(salaId, emisor, senaId, textoSena, esBot = false) {
  const sala = salas[salaId];
  if (!sala || !emisor) return;

  const equipo = emisor.equipo;
  const payload = {
    de: emisor.usuario,
    equipo,
    senaId,
    texto: textoSena,
    esBot,
    timestamp: Date.now()
  };

  // Solo enviar a jugadores humanos del mismo equipo (el equipo rival nunca recibe esto)
  sala.jugadores.forEach(j => {
    if (!j.esBot && j.equipo === equipo) {
      io.to(j.id).emit('sena_equipo', payload);
    }
  });

  if (!sala.senasEquipo) sala.senasEquipo = { 1: [], 2: [] };
  if (!sala.senasEquipo[equipo]) sala.senasEquipo[equipo] = [];
  sala.senasEquipo[equipo].push({ ...payload, manoId: sala.manoId });
  if (sala.senasEquipo[equipo].length > 8) {
    sala.senasEquipo[equipo].shift();
  }
}

function botDecidirSenaPrevia(sala, bot) {
  if (!sala.manoActiva || !bot.cartas || bot.cartas.length === 0) return;
  const companero = sala.jugadores.find(j => j.equipo === bot.equipo && j.usuario !== bot.usuario);
  if (!companero) return;

  const tieneAnchoEspada = bot.cartas.some(c => c.id === '1-espada');
  const tieneAnchoBasto = bot.cartas.some(c => c.id === '1-basto');
  const tieneSieteEspada = bot.cartas.some(c => c.id === '7-espada');
  const tieneSieteOro = bot.cartas.some(c => c.id === '7-oro');
  const tieneBuena = bot.cartas.some(c => c.numero === 3 || c.numero === 2);

  let sena = null;
  if (tieneAnchoEspada && Math.random() < 0.65) {
    sena = { id: 'ancho_espada', texto: 'Ancho de Espada (1⚔️)' };
  } else if (tieneAnchoBasto && Math.random() < 0.6) {
    sena = { id: 'ancho_basto', texto: 'Ancho de Basto (1🌿)' };
  } else if (tieneSieteEspada && Math.random() < 0.6) {
    sena = { id: 'siete_espada', texto: '7 de Espada (7⚔️)' };
  } else if (tieneSieteOro && Math.random() < 0.5) {
    sena = { id: 'siete_oro', texto: '7 de Oro (7🪙)' };
  } else if (tieneBuena && Math.random() < 0.45) {
    sena = { id: 'buena_carta', texto: 'Tengo buena carta (3 / 2)' };
  } else if (bot.envido >= 28 && !sala.envidoResuelto && Math.random() < 0.55) {
    sena = { id: 'tengo_envido', texto: `Tengo buen Envido (${bot.envido} pts)` };
  } else if (Math.random() < 0.25) {
    sena = { id: 'guarda_alta', texto: 'Guardá carta alta / Especulá' };
  }

  if (sena) {
    enviarSenaEquipo(sala.id, bot, sena.id, sena.texto, true);
  }
}

function elegirCartaBotEspeculando(sala, bot) {
  const cartas = [...bot.cartas].sort((a, b) => b.poder - a.poder);
  if (cartas.length === 1) return cartas[0];

  const jugadasRonda = sala.cartasRonda || [];
  const hayJugadasEnRonda = jugadasRonda.length > 0;

  let mejorJugada = null;
  if (hayJugadasEnRonda) {
    mejorJugada = jugadasRonda.reduce((best, curr) =>
      (!best || curr.carta.poder > best.carta.poder) ? curr : best
    , null);
  }

  const companeroYaGanaRonda = !!(mejorJugada && mejorJugada.equipo === bot.equipo);
  const quedanJugadoresPorJugarEnRonda = jugadasRonda.length + 1 < sala.jugadores.length;

  const senasRecientes = ((sala.senasEquipo && sala.senasEquipo[bot.equipo]) || [])
    .filter(s => s.manoId === sala.manoId);
  const companeroAnuncioFuerte = senasRecientes.some(
    s => s.de !== bot.usuario && ['ancho_espada', 'ancho_basto', 'siete_espada', 'siete_oro'].includes(s.senaId)
  );
  const companeroPidioGuardar = senasRecientes.some(
    s => s.de !== bot.usuario && s.senaId === 'guarda_alta'
  );

  // Si un compañero ya va ganando la ronda con la carta más alta, este bot especula
  // y tira su carta más baja para no quemar cartas altas innecesariamente.
  if (companeroYaGanaRonda) {
    return cartas[cartas.length - 1];
  }

  if (companeroAnuncioFuerte && !hayJugadasEnRonda && cartas.length >= 2) {
    if (cartas[0].poder >= 11 && cartas[cartas.length - 1].poder <= 7) {
      return cartas[cartas.length - 1];
    }
  }

  if (companeroPidioGuardar && cartas.length >= 2 && cartas[0].poder >= 10) {
    return cartas[cartas.length - 1];
  }

  if (hayJugadasEnRonda && !quedanJugadoresPorJugarEnRonda) {
    const ganadoras = cartas.filter(c => c.poder > mejorJugada.carta.poder);
    if (ganadoras.length > 0) {
      return ganadoras[ganadoras.length - 1];
    }
    return cartas[cartas.length - 1];
  }

  if (!hayJugadasEnRonda) {
    if (sala.rondas.length === 0 && cartas[0].poder >= 13 && cartas.length >= 2) {
      return cartas[cartas.length - 1];
    }
    return cartas[0];
  }

  const superan = cartas.filter(c => c.poder > mejorJugada.carta.poder);
  if (superan.length > 0) {
    const menorQueSupera = superan[superan.length - 1];
    if (menorQueSupera.poder >= 12 && cartas.length >= 2 && sala.rondas.length === 0) {
      return cartas[cartas.length - 1];
    }
    return menorQueSupera;
  }

  return cartas[cartas.length - 1];
}

function ejecutarTurnoBot(salaId) {
  const sala = salas[salaId];
  if (!sala || !sala.manoActiva) return;

  const jugadorActual = sala.jugadores[sala.turnoIndex];
  if (!jugadorActual || !jugadorActual.esBot || jugadorActual.cartas.length === 0) return;

  const manoId = sala.manoId;

  botDecidirSenaPrevia(sala, jugadorActual);

  setTimeout(() => {
    if (!salas[salaId] || sala.manoId !== manoId || !sala.manoActiva) return;
    if (sala.jugadores[sala.turnoIndex] !== jugadorActual || jugadorActual.cartas.length === 0) return;

    const companero = sala.jugadores.find(j => j.equipo === jugadorActual.equipo && j.usuario !== jugadorActual.usuario);
    const senasComp = ((sala.senasEquipo && sala.senasEquipo[jugadorActual.equipo]) || [])
      .filter(s => s.manoId === manoId && s.de !== jugadorActual.usuario);
    const compTieneEnvido = senasComp.some(s => s.senaId === 'tengo_envido');
    const compTieneFuerte = senasComp.some(s => ['ancho_espada', 'ancho_basto', 'siete_espada', 'siete_oro'].includes(s.senaId));

    if (sala.cartasMesa.length < sala.jugadores.length && !sala.envidoCantado && !sala.envidoResuelto) {
      if (jugadorActual.envido >= 27 && Math.random() < 0.45) {
        sala.envidoCantado = true;
        sala.envidoPendiente = true;
        sala.valorEnvido = 2;
        sala.valorEnvidoNoQuiero = 1;
        sala.equipoCantoEnvido = jugadorActual.equipo;
        io.to(salaId).emit('canto_anunciado', { usuario: jugadorActual.usuario, canto: 'ENVIDO' });
        io.to(salaId).emit('chat_mensaje', { usuario: 'Canto', texto: `${jugadorActual.usuario} cantó: ¡ENVIDO!` });
      } else if (compTieneEnvido && jugadorActual.envido >= 20 && Math.random() < 0.35) {
        sala.envidoCantado = true;
        sala.envidoPendiente = true;
        sala.valorEnvido = 2;
        sala.valorEnvidoNoQuiero = 1;
        sala.equipoCantoEnvido = jugadorActual.equipo;
        io.to(salaId).emit('canto_anunciado', { usuario: jugadorActual.usuario, canto: 'ENVIDO' });
        io.to(salaId).emit('chat_mensaje', { usuario: 'Canto', texto: `${jugadorActual.usuario} cantó: ¡ENVIDO! (respaldando a ${companero ? companero.usuario : 'su equipo'})` });
      }
    }

    const maxPoder = Math.max(...jugadorActual.cartas.map(c => c.poder));
    if ((maxPoder >= 11 || compTieneFuerte) && sala.valorTruco === 1 && !sala.trucoPendiente && Math.random() < 0.35) {
      sala.valorTruco = 2;
      sala.trucoPendiente = true;
      sala.equipoCantoTruco = jugadorActual.equipo;
      io.to(salaId).emit('canto_anunciado', { usuario: jugadorActual.usuario, canto: 'TRUCO' });
      io.to(salaId).emit('chat_mensaje', { usuario: 'Canto', texto: `${jugadorActual.usuario} cantó: ¡TRUCO!` });
    }

    const cartaElegida = elegirCartaBotEspeculando(sala, jugadorActual);
    const idxCarta = jugadorActual.cartas.findIndex(c => c.id === cartaElegida.id);
    if (idxCarta !== -1) {
      jugadorActual.cartas.splice(idxCarta, 1);
    }

    procesarCartaTirada(salaId, jugadorActual.usuario, cartaElegida);
  }, 1500);
}

function procesarCartaTirada(salaId, usuario, carta) {
  const sala = salas[salaId];
  if (!sala) return;

  const jugador = sala.jugadores.find(j => j.usuario === usuario);
  const equipo = jugador ? jugador.equipo : 1;
  const totalJugadores = sala.jugadores.length;

  sala.cartasMesa.push({ usuario, equipo, carta });
  sala.cartasRonda.push({ usuario, equipo, carta });
  io.to(salaId).emit('carta_tirada', { usuario, equipo, carta });

  if (sala.cartasRonda.length >= totalJugadores) {
    const rondaCartas = sala.cartasRonda;
    sala.cartasRonda = [];

    let ganadora = rondaCartas[0];
    let empate = false;

    for (let i = 1; i < rondaCartas.length; i++) {
      if (rondaCartas[i].carta.poder > ganadora.carta.poder) {
        ganadora = rondaCartas[i];
        empate = false;
      } else if (rondaCartas[i].carta.poder === ganadora.carta.poder && rondaCartas[i].equipo !== ganadora.equipo) {
        empate = true;
      }
    }

    sala.rondas.push(empate ? 'parda' : ganadora.equipo);

    const msg = empate
      ? '¡Parda! Empate entre equipos en esta ronda.'
      : `Ronda ganada por ${ganadora.usuario} (Equipo ${ganadora.equipo}) con ${ganadora.carta.numero} de ${ganadora.carta.palo}`;
    io.to(salaId).emit('chat_mensaje', { usuario: 'Árbitro', texto: msg });

    if (!empate) {
      const idx = sala.jugadores.findIndex(j => j.usuario === ganadora.usuario);
      sala.turnoIndex = idx >= 0 ? idx : 0;
    } else {
      sala.turnoIndex = sala.inicioRondaIndex;
    }
    sala.inicioRondaIndex = sala.turnoIndex;

    const equipoGanador = resolverMano(sala.rondas, sala.equipoMano);
    if (equipoGanador) {
      const puntosTruco = sala.valorAceptado || 1;
      cerrarMano(sala);
      adjudicarPuntos(salaId, equipoGanador, puntosTruco, 'Mano ganada');
      return;
    }
  } else {
    sala.turnoIndex = (sala.turnoIndex + 1) % totalJugadores;
  }

  emitirEstadoSala(salaId);
  ejecutarTurnoBot(salaId);
}

// --- LÓGICA EN TIEMPO REAL ---
io.on('connection', (socket) => {
  socket.on('unirse_sala', ({ salaId, usuario, maxJugadores }) => {
    socket.join(salaId);
    socket.data = { salaId, usuario };

    if (!salas[salaId]) {
      salas[salaId] = {
        id: salaId,
        jugadores: [],
        puntosEquipos: { 1: 0, 2: 0 },
        cartasMesa: [],
        cartasRonda: [],
        rondas: [],
        turnoIndex: 0,
        inicioRondaIndex: 0,
        manoInicialIndex: -1,
        equipoMano: 1,
        manoActiva: false,
        manoId: 0,
        valorTruco: 1,
        valorAceptado: 1,
        trucoPendiente: false,
        equipoCantoTruco: null,
        envidoCantado: false,
        envidoPendiente: false,
        envidoResuelto: false,
        valorEnvido: 0,
        valorEnvidoNoQuiero: 1,
        esFaltaEnvido: false,
        equipoCantoEnvido: null,
        senasEquipo: { 1: [], 2: [] },
        maxJugadores: parseInt(maxJugadores) || 2
      };
    }

    const sala = salas[salaId];
    if (!sala.manoActiva && sala.jugadores.length < sala.maxJugadores && !sala.jugadores.find(j => j.usuario === usuario)) {
      const equipo = (sala.jugadores.length % 2) + 1;
      sala.jugadores.push({ id: socket.id, usuario, esBot: false, equipo, cartas: [], envido: 0 });
    }

    emitirEstadoSala(salaId);
    io.to(salaId).emit('chat_mensaje', {
      usuario: 'Sistema',
      texto: `${usuario} se unió a la mesa (Modo ${sala.maxJugadores} jugadores).`
    });

    socket.to(salaId).emit('webrtc_nuevo_par');
  });

  socket.on('agregar_bot', (salaId) => {
    const sala = salas[salaId];
    if (!sala || sala.manoActiva || sala.jugadores.length >= sala.maxJugadores) return;

    const botNum = sala.jugadores.filter(j => j.esBot).length + 1;
    const equipo = (sala.jugadores.length % 2) + 1;
    const nombreBot = `🤖 Bot ${botNum}`;

    sala.jugadores.push({
      id: `bot-${Date.now()}-${botNum}`,
      usuario: nombreBot,
      esBot: true,
      equipo,
      cartas: [],
      envido: 0
    });

    emitirEstadoSala(salaId);
    io.to(salaId).emit('chat_mensaje', {
      usuario: 'Sistema',
      texto: `${nombreBot} se sumó al Equipo ${equipo}.`
    });
  });

  socket.on('quitar_bots', (salaId) => {
    const sala = salas[salaId];
    if (!sala || sala.manoActiva) return;
    sala.jugadores = sala.jugadores.filter(j => !j.esBot);
    sala.jugadores.forEach((j, idx) => j.equipo = (idx % 2) + 1);
    sala.manoInicialIndex = -1;
    emitirEstadoSala(salaId);
    io.to(salaId).emit('chat_mensaje', { usuario: 'Sistema', texto: 'Se quitaron los bots de la mesa.' });
  });

  socket.on('repartir', (salaId) => {
    const sala = salas[salaId];
    if (!sala || sala.jugadores.length < 2) return;

    if (sala.manoActiva) {
      socket.emit('aviso_juego', 'Hay una mano en juego. Terminala o irte al mazo antes de repartir.');
      return;
    }

    sala.manoInicialIndex = (sala.manoInicialIndex + 1) % sala.jugadores.length;
    const jugadorMano = sala.jugadores[sala.manoInicialIndex];

    const mazo = crearMazo();
    sala.cartasMesa = [];
    sala.cartasRonda = [];
    sala.rondas = [];
    sala.valorTruco = 1;
    sala.valorAceptado = 1;
    sala.trucoPendiente = false;
    sala.equipoCantoTruco = null;
    sala.envidoCantado = false;
    sala.envidoPendiente = false;
    sala.envidoResuelto = false;
    sala.valorEnvido = 0;
    sala.valorEnvidoNoQuiero = 1;
    sala.esFaltaEnvido = false;
    sala.equipoCantoEnvido = null;
    sala.senasEquipo = { 1: [], 2: [] };
    sala.turnoIndex = sala.manoInicialIndex;
    sala.inicioRondaIndex = sala.manoInicialIndex;
    sala.equipoMano = jugadorMano.equipo;
    sala.manoActiva = true;
    sala.manoId++;

    sala.jugadores.forEach((jugador, index) => {
      const mano = mazo.slice(index * 3, index * 3 + 3);
      jugador.cartas = mano;
      jugador.envido = calcularPuntosEnvido(mano);
      if (!jugador.esBot) {
        io.to(jugador.id).emit('tus_cartas', { cartas: mano, envido: jugador.envido });
      }
    });

    io.to(salaId).emit('limpiar_mesa');
    emitirEstadoSala(salaId);
    io.to(salaId).emit('chat_mensaje', {
      usuario: 'Sistema',
      texto: `¡Nuevas cartas repartidas! Es mano: ${jugadorMano.usuario} (Eq.${jugadorMano.equipo}).`
    });

    ejecutarTurnoBot(salaId);
  });

  socket.on('hacer_sena', ({ salaId, senaId, texto }) => {
    const sala = salas[salaId];
    if (!sala) return;
    const emisor = sala.jugadores.find(j => j.id === socket.id || j.usuario === socket.data?.usuario);
    if (!emisor) return;
    enviarSenaEquipo(salaId, emisor, senaId, texto, false);
  });

  socket.on('tirar_carta', ({ carta }) => {
    const sala = salas[socket.data?.salaId];
    if (!sala || !carta) return;

    const jugador = sala.jugadores.find(j => j.id === socket.id);
    if (!jugador) return;

    const rechazar = (texto) => {
      socket.emit('aviso_juego', texto);
      socket.emit('tus_cartas', { cartas: jugador.cartas, envido: jugador.envido });
    };

    if (!sala.manoActiva) return rechazar('Todavía no hay una mano en juego.');

    const jugadorTurno = sala.jugadores[sala.turnoIndex];
    if (jugadorTurno !== jugador) {
      return rechazar(`No es tu turno. Le toca a ${jugadorTurno ? jugadorTurno.usuario : 'otro jugador'}.`);
    }

    const idx = jugador.cartas.findIndex(c => c.id === carta.id);
    if (idx === -1) return rechazar('Esa carta no está en tu mano.');

    const [cartaReal] = jugador.cartas.splice(idx, 1);
    procesarCartaTirada(socket.data.salaId, jugador.usuario, cartaReal);
  });

  socket.on('irse_al_mazo', () => {
    const salaId = socket.data?.salaId;
    const sala = salas[salaId];
    if (!sala) return;

    const jugador = sala.jugadores.find(j => j.id === socket.id);
    if (!jugador) return;

    if (!sala.manoActiva) {
      socket.emit('aviso_juego', 'No hay una mano en juego.');
      return;
    }

    const equipoRival = jugador.equipo === 1 ? 2 : 1;
    let puntos = sala.valorAceptado || 1;
    if (!sala.envidoCantado && sala.rondas.length === 0 && puntos === 1) {
      puntos = 2;
    }

    cerrarMano(sala);
    sala.cartasMesa = [];
    sala.rondas = [];
    sala.jugadores.forEach(j => {
      j.cartas = [];
      j.envido = 0;
      if (!j.esBot) io.to(j.id).emit('tus_cartas', { cartas: [], envido: 0 });
    });

    io.to(salaId).emit('limpiar_mesa');
    io.to(salaId).emit('canto_anunciado', { usuario: jugador.usuario, canto: 'SE VA AL MAZO' });
    adjudicarPuntos(salaId, equipoRival, puntos, `${jugador.usuario} se fue al mazo`);
  });

  socket.on('cantar', ({ salaId, usuario, canto }) => {
    const sala = salas[salaId];
    if (!sala) return;

    const quienCanta = sala.jugadores.find(j => j.usuario === usuario);
    const equipoCanta = quienCanta ? quienCanta.equipo : 1;

    if (canto === 'TRUCO') {
      sala.valorTruco = 2;
      sala.trucoPendiente = true;
      sala.equipoCantoTruco = equipoCanta;
    } else if (canto === 'RETRUCO') {
      sala.valorTruco = 3;
      sala.trucoPendiente = true;
      sala.equipoCantoTruco = equipoCanta;
    } else if (canto === 'VALE CUATRO') {
      sala.valorTruco = 4;
      sala.trucoPendiente = true;
      sala.equipoCantoTruco = equipoCanta;
    }

    if (canto === 'ENVIDO') {
      sala.envidoCantado = true;
      sala.valorEnvidoNoQuiero = sala.envidoPendiente ? sala.valorEnvido : 1;
      sala.valorEnvido = (sala.envidoPendiente ? sala.valorEnvido : 0) + 2;
      sala.envidoPendiente = true;
      sala.equipoCantoEnvido = equipoCanta;
    } else if (canto === 'REAL ENVIDO') {
      sala.envidoCantado = true;
      sala.valorEnvidoNoQuiero = sala.envidoPendiente ? sala.valorEnvido : 1;
      sala.valorEnvido = (sala.envidoPendiente ? sala.valorEnvido : 0) + 3;
      sala.envidoPendiente = true;
      sala.equipoCantoEnvido = equipoCanta;
    } else if (canto === 'FALTA ENVIDO') {
      sala.envidoCantado = true;
      sala.valorEnvidoNoQuiero = sala.envidoPendiente ? sala.valorEnvido : 1;
      sala.esFaltaEnvido = true;
      sala.envidoPendiente = true;
      sala.equipoCantoEnvido = equipoCanta;
    }

    io.to(salaId).emit('canto_anunciado', { usuario, canto });
    io.to(salaId).emit('chat_mensaje', { usuario: 'Canto', texto: `${usuario} cantó: ¡${canto}!` });

    if (canto === '¡QUIERO!') {
      if (sala.envidoPendiente) {
        sala.envidoPendiente = false;
        sala.envidoResuelto = true;
        resolverEnvidoAutomatico(salaId);
        return;
      }
      if (sala.trucoPendiente) {
        sala.valorAceptado = sala.valorTruco;
        sala.trucoPendiente = false;
        emitirEstadoSala(salaId);
        return;
      }
    } else if (canto === 'NO QUIERO') {
      if (sala.envidoPendiente) {
        const equipoGanadorEnv = sala.equipoCantoEnvido || (equipoCanta === 1 ? 2 : 1);
        const ptsRechazo = sala.valorEnvidoNoQuiero || 1;
        sala.envidoPendiente = false;
        sala.envidoResuelto = true;
        adjudicarPuntos(salaId, equipoGanadorEnv, ptsRechazo, 'Envido no querido');
        return;
      }
      if (sala.trucoPendiente) {
        const equipoGanadorTruco = sala.equipoCantoTruco || (equipoCanta === 1 ? 2 : 1);
        const ptsTrucoRechazado = sala.valorAceptado || 1;
        cerrarMano(sala);
        sala.cartasMesa = [];
        sala.rondas = [];
        sala.jugadores.forEach(j => {
          j.cartas = [];
          j.envido = 0;
          if (!j.esBot) io.to(j.id).emit('tus_cartas', { cartas: [], envido: 0 });
        });
        io.to(salaId).emit('limpiar_mesa');
        adjudicarPuntos(salaId, equipoGanadorTruco, ptsTrucoRechazado, 'Truco no querido');
        return;
      }
    }

    const botRival = sala.jugadores.find(j => j.esBot && j.equipo !== equipoCanta);

    if (botRival && (canto.includes('TRUCO') || canto.includes('ENVIDO'))) {
      setTimeout(() => {
        let acepta = Math.random() < 0.75;
        if (canto.includes('ENVIDO')) {
          acepta = botRival.envido >= 24;
        }
        const respuesta = acepta ? '¡QUIERO!' : 'NO QUIERO';

        io.to(salaId).emit('canto_anunciado', { usuario: botRival.usuario, canto: respuesta });
        io.to(salaId).emit('chat_mensaje', { usuario: 'Bot', texto: `${botRival.usuario} dice: ${respuesta}` });

        if (canto.includes('ENVIDO') && sala.envidoPendiente) {
          sala.envidoPendiente = false;
          sala.envidoResuelto = true;
          if (acepta) {
            resolverEnvidoAutomatico(salaId);
          } else {
            adjudicarPuntos(salaId, equipoCanta, sala.valorEnvidoNoQuiero || 1, 'Envido no querido por Bot');
          }
        } else if (canto.includes('TRUCO') && sala.trucoPendiente) {
          if (acepta) {
            sala.valorAceptado = sala.valorTruco;
            sala.trucoPendiente = false;
            emitirEstadoSala(salaId);
          } else {
            const ptsTrucoRechazado = sala.valorAceptado || 1;
            cerrarMano(sala);
            sala.cartasMesa = [];
            sala.rondas = [];
            sala.jugadores.forEach(j => {
              j.cartas = [];
              j.envido = 0;
              if (!j.esBot) io.to(j.id).emit('tus_cartas', { cartas: [], envido: 0 });
            });
            io.to(salaId).emit('limpiar_mesa');
            adjudicarPuntos(salaId, equipoCanta, ptsTrucoRechazado, 'Truco no querido por Bot');
          }
        }
      }, 1200);
    }
  });

  socket.on('cantar_envido_puntos', ({ salaId, usuario }) => {
    const sala = salas[salaId];
    if (!sala) return;
    const jugador = sala.jugadores.find(j => j.usuario === usuario);
    if (!jugador) return;

    io.to(salaId).emit('chat_mensaje', {
      usuario: 'Envido',
      texto: `${usuario} (Eq.${jugador.equipo}) canta sus tantos: ¡${jugador.envido} puntos!`
    });
  });

  socket.on('resolver_envido', (salaId) => {
    resolverEnvidoAutomatico(salaId);
  });

  function resolverEnvidoAutomatico(salaId) {
    const sala = salas[salaId];
    if (!sala || sala.jugadores.length === 0) return;

    let ganador = sala.jugadores[0];
    const detalle = sala.jugadores.map(j => `${j.usuario}: ${j.envido}`).join(' | ');

    for (let i = 1; i < sala.jugadores.length; i++) {
      if (sala.jugadores[i].envido > ganador.envido) {
        ganador = sala.jugadores[i];
      }
    }

    let puntosGanados = sala.valorEnvido || 2;
    if (sala.esFaltaEnvido) {
      const maxPtsActual = Math.max(sala.puntosEquipos[1] || 0, sala.puntosEquipos[2] || 0);
      puntosGanados = Math.max(1, PUNTOS_PARTIDA - maxPtsActual);
    }

    sala.envidoPendiente = false;
    sala.envidoResuelto = true;
    sala.valorEnvido = 0;
    sala.esFaltaEnvido = false;

    io.to(salaId).emit('canto_anunciado', {
      usuario: 'Árbitro Envido',
      canto: `Gana Eq.${ganador.equipo} (${ganador.usuario} con ${ganador.envido})`
    });
    io.to(salaId).emit('chat_mensaje', {
      usuario: 'Árbitro',
      texto: `Puntos de Envido -> [${detalle}]. ¡Gana ${ganador.usuario} (Eq.${ganador.equipo})!`
    });

    adjudicarPuntos(salaId, ganador.equipo, puntosGanados, `Envido (${ganador.envido} pts)`);
  }

  socket.on('sumar_punto_equipo', ({ salaId, equipo, cantidad }) => {
    const sala = salas[salaId];
    if (!sala) return;
    adjudicarPuntos(salaId, equipo, cantidad, 'Ajuste manual');
  });

  socket.on('chat_enviar', ({ salaId, usuario, texto }) => {
    io.to(salaId).emit('chat_mensaje', { usuario, texto });
  });

  socket.on('webrtc_signal', ({ salaId, signal }) => {
    socket.to(salaId).emit('webrtc_signal', signal);
  });

  socket.on('disconnect', () => {
    const { salaId, usuario } = socket.data || {};
    const sala = salas[salaId];
    if (!sala) return;

    sala.jugadores = sala.jugadores.filter(j => j.id !== socket.id);

    if (sala.manoActiva) {
      cerrarMano(sala);
      sala.cartasMesa = [];
      sala.rondas = [];
      sala.jugadores.forEach(j => {
        j.cartas = [];
        if (!j.esBot) io.to(j.id).emit('tus_cartas', { cartas: [], envido: 0 });
      });
      io.to(salaId).emit('limpiar_mesa');
      io.to(salaId).emit('chat_mensaje', { usuario: 'Sistema', texto: 'Se canceló la mano porque un jugador se fue.' });
    }
    if (sala.turnoIndex >= sala.jugadores.length) sala.turnoIndex = 0;
    if (sala.manoInicialIndex >= sala.jugadores.length) sala.manoInicialIndex = -1;

    emitirEstadoSala(salaId);
    io.to(salaId).emit('chat_mensaje', { usuario: 'Sistema', texto: `${usuario} salió de la mesa.` });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`Servidor corriendo en puerto ${PORT}`));
