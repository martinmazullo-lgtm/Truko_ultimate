const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, 'public')));

const COLORS = ['red', 'blue', 'green', 'orange'];
const MAX_TEAM_SIZE = 3;
const MAX_PLAYERS = MAX_TEAM_SIZE * 2; // Máximo 3 por equipo = 6 jugadores
const rooms = {};

// --- GENERACIÓN DEL MAZO OFICIAL DE BURAKO (106 FICHAS) ---
function createDeck() {
    let deck = [];
    let id = 1;
    for (let copy = 0; copy < 2; copy++) {
        for (const color of COLORS) {
            for (let num = 1; num <= 13; num++) {
                deck.push({
                    id: id++,
                    num: num,
                    color: color,
                    isWild: num === 2,
                    isJoker: false
                });
            }
        }
    }
    for (let j = 0; j < 2; j++) {
        deck.push({ id: id++, num: 0, color: 'joker', isWild: true, isJoker: true });
    }
    return shuffle(deck);
}

function shuffle(array) {
    for (let i = array.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [array[i], array[j]] = [array[j], array[i]];
    }
    return array;
}

// --- PUNTUACIÓN INDIVIDUAL DE CADA FICHA ---
function getTilePoints(tile) {
    if (tile.isJoker) return 50;
    if (tile.num === 2) return 20;
    if (tile.num === 1) return 15;
    if (tile.num >= 8 && tile.num <= 13) return 10;
    return 5;
}

// --- VALIDACIÓN DE JUEGOS (DOS COMO 2 NATURAL + 1 COMODÍN ADICIONAL, Y SOPORTE 12-[COMODÍN/2]-13) ---
function validateMeld(tiles) {
    if (!tiles || tiles.length < 3) return { valid: false, reason: 'Mínimo 3 fichas.' };

    const jokers = tiles.filter(t => t.isJoker);
    const twos = tiles.filter(t => !t.isJoker && t.num === 2);
    const wilds = tiles.filter(t => t.isWild);
    const naturals = tiles.filter(t => !t.isWild);

    if (jokers.length > 1) {
        return { valid: false, reason: 'Solo se permite 1 comodín (Joker) por juego.' };
    }

    // Pierna clásica (por ej. 7-7-7 o 2-2-2 + comodín)
    if (naturals.length >= 2) {
        const firstNum = naturals[0].num;
        const isPierna = naturals.every(t => t.num === firstNum);
        if (isPierna && wilds.length <= 1) {
            return { valid: true, type: 'pierna', isPure: wilds.length === 0 };
        }
    }

    // Pierna de doses usando el 2 como 2 natural y hasta 1 comodín (Joker o 2)
    if (twos.length >= 2 && jokers.length <= 1) {
        const others = tiles.filter(t => !t.isJoker && t.num !== 2);
        if (others.length === 0 && tiles.length >= 3 && wilds.length <= 2) {
            return { valid: true, type: 'pierna', isPure: false };
        }
    }

    // Escalera: permitir 1 ficha funcionando como comodín (Joker o 2 de distinto color)
    let effectiveWilds = [...wilds];
    let effectiveNaturals = [...naturals];

    if (wilds.length > 1) {
        const jokersList = tiles.filter(t => t.isJoker);
        const twosList = tiles.filter(t => !t.isJoker && t.num === 2);
        const baseNaturals = tiles.filter(t => !t.isJoker && t.num !== 2);

        if (jokersList.length <= 1 && twosList.length >= 1 && baseNaturals.length >= 1) {
            const colorCounts = {};
            baseNaturals.forEach(t => {
                colorCounts[t.color] = (colorCounts[t.color] || 0) + 1;
            });
            const dominantColor = Object.keys(colorCounts).sort((a, b) => colorCounts[b] - colorCounts[a])[0];
            const matchingTwo = twosList.find(t => t.color === dominantColor);

            if (matchingTwo) {
                const extraWilds = twosList.filter(t => t.id !== matchingTwo.id);
                effectiveNaturals = [...baseNaturals, matchingTwo];
                effectiveWilds = [...jokersList, ...extraWilds];
            }
        }
    }

    if (effectiveWilds.length > 1) {
        return { valid: false, reason: 'Solo se permite 1 comodín por juego (además de un 2 natural si corresponde).' };
    }

    if (effectiveNaturals.length >= 2) {
        const effColors = new Set(effectiveNaturals.filter(t => !t.isJoker).map(t => t.color));
        if (effColors.size > 1 && effectiveWilds.length === 0) {
            const colorCounts = {};
            effectiveNaturals.forEach(t => {
                if (!t.isJoker) colorCounts[t.color] = (colorCounts[t.color] || 0) + 1;
            });
            const dominantColor = Object.keys(colorCounts).sort((a, b) => colorCounts[b] - colorCounts[a])[0];
            const offColorTwos = effectiveNaturals.filter(t => t.num === 2 && t.color !== dominantColor);
            if (offColorTwos.length === 1) {
                effectiveWilds = [offColorTwos[0]];
                effectiveNaturals = effectiveNaturals.filter(t => t.id !== offColorTwos[0].id);
            }
        } else if (effColors.size > 1 && effectiveWilds.length === 1) {
            const wildTile = effectiveWilds[0];
            const colorCounts = {};
            effectiveNaturals.forEach(t => {
                if (!t.isJoker) colorCounts[t.color] = (colorCounts[t.color] || 0) + 1;
            });
            const dominantColor = Object.keys(colorCounts).sort((a, b) => colorCounts[b] - colorCounts[a])[0];
            const offColorTwos = effectiveNaturals.filter(t => t.num === 2 && t.color !== dominantColor);
            if (offColorTwos.length === 1 && !wildTile.isJoker) {
                effectiveNaturals = effectiveNaturals.filter(t => t.id !== offColorTwos[0].id);
            }
        }
    }

    if (effectiveNaturals.length < 2) {
        return { valid: false, reason: 'Debe haber al menos 2 fichas naturales.' };
    }

    const firstColor = effectiveNaturals[0]?.color;
    if (!firstColor || !effectiveNaturals.every(t => t.color === firstColor)) {
        return { valid: false, reason: 'Las escaleras deben ser del mismo color.' };
    }

    let sorted = [...effectiveNaturals].sort((a, b) => a.num - b.num);
    const hasAce = sorted.some(t => t.num === 1);
    const hasKing = sorted.some(t => t.num === 13);
    if (hasAce && hasKing) {
        sorted = sorted
            .map(t => (t.num === 1 ? { ...t, num: 14 } : t))
            .sort((a, b) => a.num - b.num);
    }

    let gaps = 0;
    for (let i = 1; i < sorted.length; i++) {
        const diff = sorted[i].num - sorted[i - 1].num;
        if (diff === 0) return { valid: false, reason: 'No puede haber números repetidos en escalera.' };
        gaps += (diff - 1);
    }

    if (gaps <= effectiveWilds.length) {
        const orderedTiles = buildOrderedEscalera(sorted, effectiveWilds);
        return { valid: true, type: 'escalera', isPure: false, orderedTiles };
    }

    return { valid: false, reason: 'Combinación inválida.' };
}

function buildOrderedEscalera(sortedNaturals, wildsList = []) {
    const remainingWilds = [...wildsList];
    const result = [];
    for (let i = 0; i < sortedNaturals.length; i++) {
        if (i > 0) {
            const diff = sortedNaturals[i].num - sortedNaturals[i - 1].num;
            if (diff > 1) {
                const needed = diff - 1;
                for (let g = 0; g < needed && remainingWilds.length > 0; g++) {
                    result.push(remainingWilds.shift());
                }
            }
        }
        const orig = { ...sortedNaturals[i] };
        if (orig.num === 14) orig.num = 1;
        result.push(orig);
    }
    while (remainingWilds.length > 0) {
        result.push(remainingWilds.shift());
    }
    return result;
}

function calculateTeamTableScore(melds) {
    let total = 0;
    melds.forEach(meld => {
        const tileSum = meld.tiles.reduce((acc, t) => acc + getTilePoints(t), 0);
        let bonus = 0;
        if (meld.tiles.length >= 7) {
            const hasWild = meld.tiles.some(t => t.isWild);
            bonus = hasWild ? 100 : 200;
        }
        total += tileSum + bonus;
    });
    return total;
}

function teamHasCanasta(room, team) {
    return (room.melds[team] || []).some(m => m.tiles.length >= 7);
}

function calculateHandPenalty(hand) {
    return hand.reduce((acc, t) => acc + getTilePoints(t), 0);
}

// --- ASIGNACIÓN DE EQUIPOS (MÁXIMO 3 POR GRUPO) ---
function getAvailableTeam(room, excludePlayerId = null) {
    const players = excludePlayerId
        ? room.players.filter(p => p.id !== excludePlayerId)
        : room.players;
    const countA = players.filter(p => p.team === 'A').length;
    const countB = players.filter(p => p.team === 'B').length;

    if (countA >= MAX_TEAM_SIZE && countB >= MAX_TEAM_SIZE) return null;
    if (countA <= countB && countA < MAX_TEAM_SIZE) return 'A';
    if (countB < MAX_TEAM_SIZE) return 'B';
    return 'A';
}

function createBot(room, index, difficulty, preferredTeam = null) {
    const team = preferredTeam || getAvailableTeam(room);
    if (!team) return null;
    const botNames = ['Gaston', 'Martita', 'Carlos', 'Sofía', 'Lucas'];
    const baseName = botNames[index % botNames.length] || `Bot ${index + 1}`;
    const diff = difficulty || 'medium';
    return {
        id: 'bot_' + Math.random().toString(36).substr(2, 6),
        name: `${baseName} [${getBotLabel(diff)}]`,
        team,
        hand: [],
        isBot: true,
        difficulty: diff,
        tookMuerto: false
    };
}

function createRoomState(roomId, targetScore = 3000) {
    return {
        id: roomId,
        targetScore: targetScore === 5000 ? 5000 : 3000,
        players: [],
        deck: [],
        muertos: [[], []],
        discardPile: [],
        melds: { A: [], B: [] },
        teamTookMuerto: { A: false, B: false },
        scores: { A: 0, B: 0 },
        roundNumber: 0,
        starterIndex: 0,
        lastStarterTeam: null,
        turnIndex: 0,
        phase: 'lobby',
        lastDrawnTileId: null,
        lastDrawnAt: 0,
        muertoBanner: null,
        lastActionText: 'Esperando jugadores...'
    };
}

function triggerMuertoBanner(room, player) {
    room.muertoBanner = {
        playerId: player.id,
        playerName: player.name,
        team: player.team,
        at: Date.now()
    };
}

function takeMuertoForPlayer(room, player, suffix = '') {
    if (player.hand.length !== 0 || player.tookMuerto || room.teamTookMuerto[player.team] || room.muertos.length === 0) return false;
    player.hand = room.muertos.pop();
    player.tookMuerto = true;
    room.teamTookMuerto[player.team] = true;
    triggerMuertoBanner(room, player);
    room.lastActionText = `¡${player.name} levantó el Muerto del Equipo ${player.team}${suffix ? ' ' + suffix : ''}!`;
    return true;
}

function getNextStarterIndex(room) {
    const n = room.players.length;
    if (n === 0) return 0;

    if (room.roundNumber === 0) {
        return 0;
    }

    const targetTeam = room.lastStarterTeam === 'A' ? 'B' : 'A';
    for (let offset = 1; offset <= n; offset++) {
        const idx = (room.starterIndex + offset) % n;
        if (room.players[idx].team === targetTeam) {
            return idx;
        }
    }
    return (room.starterIndex + 1) % n;
}

function startRound(room, preserveRoundNumber = false) {
    room.deck = createDeck();
    room.muertos = [room.deck.splice(0, 11), room.deck.splice(0, 11)];
    room.discardPile = [room.deck.pop()];
    room.melds = { A: [], B: [] };
    room.teamTookMuerto = { A: false, B: false };

    if (!preserveRoundNumber) {
        room.starterIndex = getNextStarterIndex(room);
        room.roundNumber += 1;
    } else {
        room.starterIndex = room.players.length > 0 ? room.starterIndex % room.players.length : 0;
    }

    room.turnIndex = room.starterIndex;
    room.lastStarterTeam = room.players[room.starterIndex]?.team || null;

    room.phase = 'draw';
    room.lastDrawnTileId = null;
    room.lastDrawnAt = 0;
    room.muertoBanner = null;

    room.players.forEach(p => {
        p.hand = room.deck.splice(0, 11);
        p.tookMuerto = false;
    });

    const starter = room.players[room.turnIndex];
    const countA = room.players.filter(p => p.team === 'A').length;
    const countB = room.players.filter(p => p.team === 'B').length;
    const prefix = preserveRoundNumber ? 'Re-repartido' : `Ronda ${room.roundNumber}`;
    room.lastActionText = `${prefix} (${countA}v${countB} · Meta ${room.targetScore} pts). Abre Equipo ${starter.team} — Turno de ${starter.name}`;
    broadcastState(room);
    checkBotTurn(room);
}

function broadcastState(room) {
    const teamCounts = {
        A: room.players.filter(p => p.team === 'A').length,
        B: room.players.filter(p => p.team === 'B').length
    };
    const botCount = room.players.filter(p => p.isBot).length;

    room.players.forEach(player => {
        if (player.isBot) return;
        const sanitizedPlayers = room.players.map(p => ({
            id: p.id,
            name: p.name,
            team: p.team,
            isBot: p.isBot,
            difficulty: p.difficulty || null,
            tileCount: p.hand.length,
            tookMuerto: p.tookMuerto,
            hand: p.id === player.id ? p.hand : []
        }));

        io.to(player.id).emit('gameState', {
            roomId: room.id,
            targetScore: room.targetScore,
            maxTeamSize: MAX_TEAM_SIZE,
            teamCounts,
            botCount,
            players: sanitizedPlayers,
            myId: player.id,
            deckCount: room.deck.length,
            muertosCount: room.muertos.map(m => m.length),
            discardPile: room.discardPile,
            melds: room.melds,
            tablePoints: {
                A: calculateTeamTableScore(room.melds.A),
                B: calculateTeamTableScore(room.melds.B)
            },
            scores: room.scores,
            turnPlayerId: room.players[room.turnIndex]?.id,
            phase: room.phase,
            lastDrawnTileId: room.lastDrawnTileId,
            lastDrawnAt: room.lastDrawnAt,
            muertoBanner: room.muertoBanner,
            lastActionText: room.lastActionText
        });
    });
}

// =========================================================================
// INTELIGENCIA ARTIFICIAL DE BOTS
// =========================================================================

function canTakeDiscardPile(player, discardPile) {
    if (!player || !Array.isArray(discardPile) || discardPile.length === 0) return false;
    return (player.hand.length + discardPile.length) >= 5;
}

function shouldBotTakeDiscard(bot, discardPile, teamMelds) {
    if (bot.tookMuerto) return false;
    if (!canTakeDiscardPile(bot, discardPile)) return false;
    const topTile = discardPile[discardPile.length - 1];
    const diff = bot.difficulty || 'medium';

    if (diff === 'easy') {
        if (discardPile.length <= 2) {
            const testHand = [...bot.hand, topTile];
            return findAllBotMelds(testHand, false).some(m => m.tiles.some(t => t.id === topTile.id));
        }
        return false;
    }

    const fitsExistingMeld = teamMelds.some(m => validateMeld([...m.tiles, topTile]).valid);
    const testHand = [...bot.hand, topTile];
    const formsNewMeld = findAllBotMelds(testHand, true).some(m => m.tiles.some(t => t.id === topTile.id));

    if (diff === 'medium') {
        return discardPile.length <= 4 && (fitsExistingMeld || formsNewMeld || topTile.isWild);
    }

    if (diff === 'hard') {
        const pilePoints = discardPile.reduce((sum, t) => sum + getTilePoints(t), 0);
        if (topTile.isWild) return true;
        if (fitsExistingMeld) return true;
        if (formsNewMeld && (discardPile.length <= 6 || pilePoints >= 45)) return true;
        if (pilePoints >= 70 && discardPile.length <= 5) return true;
    }

    return false;
}

function findAllBotMelds(hand, allowWilds = true) {
    const candidates = [];
    const naturals = hand.filter(t => !t.isWild);
    const wilds = allowWilds ? hand.filter(t => t.isWild) : [];

    const byNum = {};
    naturals.forEach(t => {
        byNum[t.num] = byNum[t.num] || [];
        byNum[t.num].push(t);
    });
    for (const num in byNum) {
        if (byNum[num].length >= 3) {
            const val = validateMeld(byNum[num]);
            if (val.valid) {
                candidates.push({
                    tiles: byNum[num],
                    type: 'pierna',
                    priority: byNum[num].length >= 4 ? 4 : 3
                });
            }
        } else if (byNum[num].length === 2 && wilds.length > 0) {
            const trial = [...byNum[num], wilds[0]];
            const val = validateMeld(trial);
            if (val.valid) {
                candidates.push({
                    tiles: trial,
                    type: 'pierna',
                    priority: 1
                });
            }
        }
    }

    for (const color of COLORS) {
        const colorTiles = naturals.filter(t => t.color === color).sort((a, b) => a.num - b.num);
        const unique = [];
        const seen = new Set();
        for (const t of colorTiles) {
            if (!seen.has(t.num)) {
                seen.add(t.num);
                unique.push(t);
            }
        }

        const extended = [...unique];
        const ace = unique.find(t => t.num === 1);
        if (ace && unique.some(t => t.num >= 12)) {
            extended.push({ ...ace, num: 14 });
        }

        for (let i = 0; i < extended.length; i++) {
            let seq = [extended[i]];
            for (let j = i + 1; j < extended.length; j++) {
                if (extended[j].num === seq[seq.length - 1].num + 1) {
                    seq.push(extended[j]);
                } else {
                    break;
                }
            }
            if (seq.length >= 3) {
                const origSeq = seq.map(t => (t.num === 14 ? ace : t));
                const val = validateMeld(origSeq);
                if (val.valid) {
                    candidates.push({
                        tiles: origSeq,
                        orderedTiles: val.orderedTiles,
                        type: 'escalera',
                        priority: origSeq.length >= 4 ? 4 : 3
                    });
                }
            }
        }

        if (wilds.length > 0 && extended.length >= 2) {
            for (let i = 0; i < extended.length - 1; i++) {
                if (extended[i + 1].num - extended[i].num === 2) {
                    const t1 = extended[i].num === 14 ? ace : extended[i];
                    const t2 = extended[i + 1].num === 14 ? ace : extended[i + 1];
                    const trial = [t1, wilds[0], t2];
                    const val = validateMeld(trial);
                    if (val.valid) {
                        candidates.push({
                            tiles: trial,
                            orderedTiles: val.orderedTiles,
                            type: 'escalera',
                            priority: 2
                        });
                    }
                }
            }
            for (let i = 0; i < extended.length - 1; i++) {
                if (extended[i + 1].num - extended[i].num === 1) {
                    const t1 = extended[i].num === 14 ? ace : extended[i];
                    const t2 = extended[i + 1].num === 14 ? ace : extended[i + 1];
                    const trial = [t1, t2, wilds[0]];
                    const val = validateMeld(trial);
                    if (val.valid) {
                        candidates.push({
                            tiles: trial,
                            orderedTiles: val.orderedTiles,
                            type: 'escalera',
                            priority: 1
                        });
                    }
                }
            }
        }
    }

    return candidates.sort((a, b) => b.priority - a.priority);
}

function tryBotAddToExistingMelds(bot, teamMelds, mustKeepOneWithoutCanasta = false) {
    let addedCount = 0;
    const diff = bot.difficulty || 'medium';

    for (const meld of teamMelds) {
        let keepChecking = true;
        while (keepChecking) {
            keepChecking = false;
            const hasCanastaNow = teamMelds.some(m => m.tiles.length >= 7);
            for (let i = 0; i < bot.hand.length; i++) {
                const tile = bot.hand[i];
                if (diff === 'easy' && tile.isWild) continue;
                if (diff === 'medium' && tile.isWild && meld.tiles.length < 6) continue;
                if (diff === 'hard' && tile.isWild && meld.tiles.length !== 6) continue;

                const validation = validateMeld([...meld.tiles, tile]);
                if (validation.valid) {
                    const willCloseCanasta = hasCanastaNow || (meld.tiles.length + 1 >= 7);
                    if (mustKeepOneWithoutCanasta && bot.hand.length === 1 && !willCloseCanasta) {
                        continue;
                    }
                    bot.hand.splice(i, 1);
                    meld.tiles = validation.orderedTiles || [...meld.tiles, tile];
                    addedCount++;
                    keepChecking = true;
                    break;
                }
            }
        }
    }
    return addedCount;
}

function chooseBotDiscard(bot, opponentMelds) {
    const diff = bot.difficulty || 'medium';
    const nonWilds = bot.hand.filter(t => !t.isWild);
    const pool = nonWilds.length > 0 ? nonWilds : bot.hand;

    if (diff === 'easy') {
        const sortedEasy = [...pool].sort((a, b) => countTileSynergy(a, bot.hand) - countTileSynergy(b, bot.hand));
        return sortedEasy[0];
    }

    if (diff === 'medium') {
        pool.sort((a, b) => {
            const synA = countTileSynergy(a, bot.hand);
            const synB = countTileSynergy(b, bot.hand);
            if (synA !== synB) return synA - synB;
            return getTilePoints(a) - getTilePoints(b);
        });
        return pool[0];
    }

    const safeTiles = pool.filter(tile => {
        const helpsOpponent = opponentMelds.some(m => validateMeld([...m.tiles, tile]).valid);
        return !helpsOpponent;
    });

    const candidates = safeTiles.length > 0 ? safeTiles : pool;
    candidates.sort((a, b) => {
        const synergyA = countTileSynergy(a, bot.hand);
        const synergyB = countTileSynergy(b, bot.hand);
        if (synergyA !== synergyB) return synergyA - synergyB;
        return getTilePoints(a) - getTilePoints(b);
    });

    return candidates[0];
}

function countTileSynergy(tile, hand) {
    let score = 0;
    for (const other of hand) {
        if (other.id === tile.id) continue;
        if (other.num === tile.num) score += 2;
        if (other.color === tile.color && Math.abs(other.num - tile.num) <= 2) score += 2;
    }
    return score;
}

function checkBotTurn(room) {
    if (room.phase === 'round_ended' || room.phase === 'match_ended' || room.phase === 'lobby') return;
    const current = room.players[room.turnIndex];
    if (!current || !current.isBot) return;

    const diff = current.difficulty || 'medium';

    setTimeout(() => {
        if (!rooms[room.id] || room.phase === 'round_ended' || room.phase === 'match_ended') return;

        if (room.phase === 'draw') {
            const teamMelds = room.melds[current.team];
            if (shouldBotTakeDiscard(current, room.discardPile, teamMelds)) {
                const count = room.discardPile.length;
                const topTile = room.discardPile[room.discardPile.length - 1];
                room.lastDrawnTileId = topTile ? topTile.id : null;
                room.lastDrawnAt = Date.now();
                current.hand.push(...room.discardPile);
                room.discardPile = [];
                room.lastActionText = `¡${current.name} levantó el pozo (${count} fichas)!`;
            } else {
                const tile = room.deck.pop();
                if (tile) {
                    current.hand.push(tile);
                    room.lastDrawnTileId = tile.id;
                    room.lastDrawnAt = Date.now();
                }
                room.lastActionText = `${current.name} robó del mazo.`;
            }
            room.phase = 'play';
            broadcastState(room);
            checkBotTurn(room);

        } else if (room.phase === 'play') {
            let actionsDone = [];
            const alreadyTookMuerto = current.tookMuerto || room.teamTookMuerto[current.team] || room.muertos.length === 0;

            const addedToTable = tryBotAddToExistingMelds(current, room.melds[current.team], alreadyTookMuerto);
            if (addedToTable > 0) {
                actionsDone.push(`apoyó ${addedToTable} ficha(s) en la mesa`);
            }

            const allowWilds = diff !== 'easy';
            const maxMeldsPerTurn = diff === 'easy' ? 2 : 6;
            let meldsPlayed = 0;

            while (meldsPlayed < maxMeldsPerTurn) {
                const candidates = findAllBotMelds(current.hand, allowWilds);
                if (candidates.length === 0) break;

                const chosen = candidates[0];
                const ids = new Set(chosen.tiles.map(t => t.id));
                const remainingAfterMeld = current.hand.filter(t => !ids.has(t.id));

                // Regla: no quedarse sin fichas tras levantar el muerto si no hay canasta
                if (
                    remainingAfterMeld.length === 0 &&
                    alreadyTookMuerto &&
                    !teamHasCanasta(room, current.team) &&
                    chosen.tiles.length < 7
                ) {
                    break;
                }

                current.hand = remainingAfterMeld;
                room.melds[current.team].push({
                    id: Date.now() + Math.random(),
                    tiles: chosen.orderedTiles || chosen.tiles
                });
                meldsPlayed++;
            }

            if (meldsPlayed > 0) {
                actionsDone.push(`bajó ${meldsPlayed} juego(s)`);
            }

            if (takeMuertoForPlayer(room, current, 'directo')) {
                actionsDone.push('¡levantó el Muerto!');
                if (diff !== 'easy') {
                    tryBotAddToExistingMelds(current, room.melds[current.team], true);
                }
                if (current.hand.length === 0 && teamHasCanasta(room, current.team)) {
                    finalizeRound(room, current, true);
                    return;
                }
            }

            if (current.hand.length > 0) {
                const mustKeepTile =
                    current.hand.length === 1 &&
                    (current.tookMuerto || room.teamTookMuerto[current.team] || room.muertos.length === 0) &&
                    !teamHasCanasta(room, current.team);

                if (mustKeepTile) {
                    actionsDone.push('no puede descartar su última ficha sin canasta');
                } else {
                    const oppTeam = current.team === 'A' ? 'B' : 'A';
                    const discard = chooseBotDiscard(current, room.melds[oppTeam]);
                    current.hand = current.hand.filter(t => t.id !== discard.id);
                    room.discardPile.push(discard);
                }
            }

            if (takeMuertoForPlayer(room, current, 'tras descartar')) {
                actionsDone.push('¡levantó el Muerto tras descartar!');
            }

            if (actionsDone.length > 0) {
                room.lastActionText = `${current.name} ${actionsDone.join(' y ')}.`;
            }

            advanceTurn(room);
        }
    }, 1200);
}

// --- REGLA 1: SI NO HAY CANASTA, TODO LO BAJADO EN LA MESA ES NEGATIVO ---
function calculateTeamRoundDelta(room, team, didCut) {
    const teamMelds = room.melds[team];
    const teamPlayers = room.players.filter(p => p.team === team);

    const tableScore = calculateTeamTableScore(teamMelds);
    const hasCanasta = teamMelds.some(m => m.tiles.length >= 7);

    let handTilesTotal = 0;
    let uncollectedMuertoPenalty = 0;

    teamPlayers.forEach(p => {
        handTilesTotal += calculateHandPenalty(p.hand);
    });
    if (!room.teamTookMuerto[team]) {
        uncollectedMuertoPenalty = 100;
    }

    const cutBonus = didCut ? 100 : 0;
    let roundDelta = 0;
    let detailMsg = '';

    if (!hasCanasta) {
        const totalSubtracted = tableScore + handTilesTotal + uncollectedMuertoPenalty;
        roundDelta = -totalSubtracted;
        detailMsg = `Sin canasta (mesa -${tableScore}, total -${totalSubtracted} pts)`;
    } else {
        roundDelta = tableScore + cutBonus - handTilesTotal - uncollectedMuertoPenalty;
        detailMsg = `${roundDelta >= 0 ? '+' : ''}${roundDelta} pts`;
    }

    return { roundDelta, detailMsg, hasCanasta, uncollectedMuertoPenalty };
}

function finalizeRound(room, winnerPlayer, endedByCut = true) {
    const teamHasCanastaNow = teamHasCanasta(room, winnerPlayer.team);
    const resA = calculateTeamRoundDelta(room, 'A', endedByCut && winnerPlayer.team === 'A');
    const resB = calculateTeamRoundDelta(room, 'B', endedByCut && winnerPlayer.team === 'B');

    room.scores.A += resA.roundDelta;
    room.scores.B += resB.roundDelta;

    const headerText = endedByCut
        ? (teamHasCanastaNow
            ? `¡${winnerPlayer.name} CORTÓ!`
            : `¡${winnerPlayer.name} se quedó sin fichas SIN CANASTA!`)
        : `¡Se terminó el mazo!`;

    if (room.scores.A >= room.targetScore || room.scores.B >= room.targetScore) {
        room.phase = 'match_ended';
        const champion = room.scores.A >= room.scores.B ? 'Equipo A' : 'Equipo B';
        room.lastActionText = `🏆 ¡FIN DE LA PARTIDA A ${room.targetScore} PTS! Ganador: ${champion} | Eq. A: ${room.scores.A} (${resA.detailMsg}) - Eq. B: ${room.scores.B} (${resB.detailMsg})`;
        broadcastState(room);
    } else {
        room.phase = 'round_ended';
        room.lastActionText = `${headerText} Eq. A: ${room.scores.A} (${resA.detailMsg}) | Eq. B: ${room.scores.B} (${resB.detailMsg}). Nueva mano en 5s...`;
        broadcastState(room);
        setTimeout(() => {
            if (rooms[room.id] && room.phase === 'round_ended') {
                startRound(room);
            }
        }, 5000);
    }
}

function advanceTurn(room) {
    const current = room.players[room.turnIndex];

    if (
        current &&
        current.hand.length === 0 &&
        (current.tookMuerto || room.teamTookMuerto[current.team] || room.muertos.length === 0) &&
        teamHasCanasta(room, current.team)
    ) {
        finalizeRound(room, current, true);
        return;
    }

    if (room.deck.length === 0) {
        finalizeRound(room, current, false);
        return;
    }

    room.turnIndex = (room.turnIndex + 1) % room.players.length;
    room.phase = 'draw';
    room.lastActionText = `Turno de ${room.players[room.turnIndex].name}`;
    broadcastState(room);
    checkBotTurn(room);
}

function getBotLabel(difficulty) {
    if (difficulty === 'easy') return 'Fácil';
    if (difficulty === 'hard') return 'Difícil';
    return 'Medio';
}

io.on('connection', (socket) => {
    socket.on('joinRoom', ({ roomId, playerName, addBots, botCount, botDifficulty, targetScore }) => {
        const goal = Number(targetScore) === 5000 ? 5000 : 3000;
        if (!rooms[roomId]) rooms[roomId] = createRoomState(roomId, goal);
        const room = rooms[roomId];

        if (room.players.length >= MAX_PLAYERS) {
            const botIdx = room.players.findIndex(p => p.isBot);
            if (botIdx !== -1) {
                const removedBot = room.players.splice(botIdx, 1)[0];
                room.lastActionText = `Se retiró el bot ${removedBot.name} para dar lugar a un jugador.`;
            } else {
                socket.emit('errorMsg', `La mesa está llena (máx. ${MAX_TEAM_SIZE} por equipo).`);
                return;
            }
        }

        const team = getAvailableTeam(room);
        if (!team) {
            socket.emit('errorMsg', `Ambos equipos alcanzaron el máximo de ${MAX_TEAM_SIZE} jugadores.`);
            return;
        }

        room.players.push({
            id: socket.id,
            name: playerName || `Jugador ${room.players.length + 1}`,
            team,
            hand: [],
            isBot: false,
            tookMuerto: false
        });
        socket.join(roomId);
        socket.roomId = roomId;

        socket.to(roomId).emit('user-joined-voice', socket.id);

        if (addBots) {
            const desiredBots = Math.max(1, Math.min(Number(botCount) || 1, MAX_PLAYERS - room.players.length));
            const diff = botDifficulty || 'medium';
            for (let i = 0; i < desiredBots; i++) {
                const bot = createBot(room, i, diff);
                if (!bot) break;
                room.players.push(bot);
            }
        }

        if (room.players.length >= 2 && room.phase === 'lobby') {
            startRound(room);
        } else {
            broadcastState(room);
        }
    });

    socket.on('updateTargetScore', ({ targetScore }) => {
        const room = rooms[socket.roomId];
        if (!room) return;
        const newGoal = Number(targetScore) === 5000 ? 5000 : 3000;
        room.targetScore = newGoal;
        room.lastActionText = `Meta de partida cambiada a ${newGoal} puntos.`;
        broadcastState(room);
    });

    socket.on('restartMatch', () => {
        const room = rooms[socket.roomId];
        if (!room) return;
        room.scores = { A: 0, B: 0 };
        room.roundNumber = 0;
        room.starterIndex = 0;
        room.lastStarterTeam = null;
        startRound(room);
    });

    socket.on('redealtRound', () => {
        const room = rooms[socket.roomId];
        if (!room) return;
        if (room.players.length < 2) {
            socket.emit('errorMsg', 'Se necesitan al menos 2 jugadores o bots para repartir.');
            return;
        }
        startRound(room, true);
    });

    socket.on('addBotToRoom', ({ difficulty } = {}) => {
        const room = rooms[socket.roomId];
        if (!room) return;
        if (room.players.length >= MAX_PLAYERS) {
            socket.emit('errorMsg', `Máximo de ${MAX_TEAM_SIZE} jugadores por grupo alcanzado.`);
            return;
        }
        const bot = createBot(room, room.players.length, difficulty || 'medium');
        if (!bot) {
            socket.emit('errorMsg', `Máximo de ${MAX_TEAM_SIZE} jugadores por grupo alcanzado.`);
            return;
        }
        room.players.push(bot);
        if (room.phase !== 'lobby') {
            bot.hand = room.deck.splice(0, Math.min(11, room.deck.length));
            bot.tookMuerto = false;
        }
        room.lastActionText = `Se añadió el bot ${bot.name} al Equipo ${bot.team}. Puedes pulsar "Volver a repartir".`;
        if (room.phase === 'lobby' && room.players.length >= 2) startRound(room);
        else broadcastState(room);
    });

    socket.on('removeBotFromRoom', ({ botId } = {}) => {
        const room = rooms[socket.roomId];
        if (!room) return;

        let idx = -1;
        if (botId) {
            idx = room.players.findIndex(p => p.id === botId && p.isBot);
        } else {
            for (let i = room.players.length - 1; i >= 0; i--) {
                if (room.players[i].isBot) {
                    idx = i;
                    break;
                }
            }
        }

        if (idx === -1) {
            socket.emit('errorMsg', 'No hay bots para quitar en esta mesa.');
            return;
        }

        const [removedBot] = room.players.splice(idx, 1);
        if (removedBot.hand && removedBot.hand.length > 0) {
            room.deck.unshift(...removedBot.hand);
            shuffle(room.deck);
        }

        if (room.players.length > 0) {
            room.turnIndex = room.turnIndex % room.players.length;
        } else {
            room.turnIndex = 0;
            room.phase = 'lobby';
        }

        room.lastActionText = `Se quitó el bot ${removedBot.name}. Usa "Volver a repartir" para sincronizar fichas.`;
        broadcastState(room);
        checkBotTurn(room);
    });

    socket.on('removeHumanFromRoom', ({ playerId } = {}) => {
        const room = rooms[socket.roomId];
        if (!room || !playerId) return;
        const idx = room.players.findIndex(p => p.id === playerId && !p.isBot);
        if (idx === -1) return;

        const [removedHuman] = room.players.splice(idx, 1);
        if (removedHuman.hand && removedHuman.hand.length > 0) {
            room.deck.unshift(...removedHuman.hand);
            shuffle(room.deck);
        }
        io.to(removedHuman.id).emit('errorMsg', 'Fuiste retirado de la mesa.');
        socket.to(room.id).emit('user-left-voice', removedHuman.id);

        if (room.players.length > 0) {
            room.turnIndex = room.turnIndex % room.players.length;
        } else {
            room.turnIndex = 0;
            room.phase = 'lobby';
        }
        room.lastActionText = `Se retiró a ${removedHuman.name}. Usa "Volver a repartir" para sincronizar fichas.`;
        broadcastState(room);
        checkBotTurn(room);
    });

    socket.on('drawTile', ({ source }) => {
        const room = rooms[socket.roomId];
        if (!room || room.phase !== 'draw') return;
        const player = room.players[room.turnIndex];
        if (player.id !== socket.id) return;

        if (source === 'deck') {
            if (room.deck.length === 0) return;
            const drawn = room.deck.pop();
            player.hand.push(drawn);
            room.lastDrawnTileId = drawn.id;
            room.lastDrawnAt = Date.now();
            room.lastActionText = `${player.name} robó del mazo.`;
        } else if (source === 'discard') {
            if (player.tookMuerto) {
                socket.emit('errorMsg', 'Ya levantaste el Muerto: no puedes levantar del pozo hasta que termine la ronda.');
                return;
            }
            if (room.discardPile.length === 0) return;
            if (!canTakeDiscardPile(player, room.discardPile)) {
                socket.emit('errorMsg', 'Solo puedes levantar del pozo si tus fichas más las del pozo suman al menos 5.');
                return;
            }
            const topDrawn = room.discardPile[room.discardPile.length - 1];
            player.hand.push(...room.discardPile);
            room.discardPile = [];
            room.lastDrawnTileId = topDrawn ? topDrawn.id : null;
            room.lastDrawnAt = Date.now();
            room.lastActionText = `${player.name} levantó el pozo.`;
        }
        room.phase = 'play';
        broadcastState(room);
    });

    socket.on('playMeld', ({ tileIds }) => {
        const room = rooms[socket.roomId];
        if (!room || room.phase !== 'play') return;
        const player = room.players[room.turnIndex];
        if (player.id !== socket.id) return;

        const selectedTiles = player.hand.filter(t => tileIds.includes(t.id));
        const validation = validateMeld(selectedTiles);

        if (!validation.valid) {
            socket.emit('errorMsg', validation.reason);
            return;
        }

        const remainingCount = player.hand.length - selectedTiles.length;
        const hasMuertoOrNoneLeft = player.tookMuerto || room.teamTookMuerto[player.team] || room.muertos.length === 0;
        const willHaveCanasta = teamHasCanasta(room, player.team) || selectedTiles.length >= 7;

        if (remainingCount === 0 && hasMuertoOrNoneLeft && !willHaveCanasta) {
            socket.emit('errorMsg', 'No puedes quedarte sin fichas ni finalizar la ronda sin haber cerrado una canasta.');
            return;
        }

        player.hand = player.hand.filter(t => !tileIds.includes(t.id));
        room.melds[player.team].push({
            id: Date.now() + Math.random(),
            tiles: validation.orderedTiles || selectedTiles
        });

        if (takeMuertoForPlayer(room, player, 'directo')) {
            if (player.hand.length === 0 && teamHasCanasta(room, player.team)) {
                finalizeRound(room, player, true);
                return;
            }
        } else if (player.hand.length === 0 && (room.teamTookMuerto[player.team] || room.muertos.length === 0) && teamHasCanasta(room, player.team)) {
            finalizeRound(room, player, true);
            return;
        } else {
            room.lastActionText = `${player.name} bajó una ${validation.type}.`;
        }
        broadcastState(room);
    });

    socket.on('addToMeld', ({ meldId, tileIds }) => {
        const room = rooms[socket.roomId];
        if (!room || room.phase !== 'play') return;
        const player = room.players[room.turnIndex];
        if (player.id !== socket.id) return;

        const meld = room.melds[player.team].find(m => m.id === meldId);
        if (!meld) return;

        const extraTiles = player.hand.filter(t => tileIds.includes(t.id));
        const combined = [...meld.tiles, ...extraTiles];
        const validation = validateMeld(combined);

        if (!validation.valid) {
            socket.emit('errorMsg', validation.reason);
            return;
        }

        const remainingCount = player.hand.length - extraTiles.length;
        const hasMuertoOrNoneLeft = player.tookMuerto || room.teamTookMuerto[player.team] || room.muertos.length === 0;
        const willHaveCanasta = teamHasCanasta(room, player.team) || combined.length >= 7;

        if (remainingCount === 0 && hasMuertoOrNoneLeft && !willHaveCanasta) {
            socket.emit('errorMsg', 'No puedes quedarte sin fichas ni finalizar la ronda sin haber cerrado una canasta.');
            return;
        }

        player.hand = player.hand.filter(t => !tileIds.includes(t.id));
        meld.tiles = validation.orderedTiles || combined;

        if (takeMuertoForPlayer(room, player)) {
            if (player.hand.length === 0 && teamHasCanasta(room, player.team)) {
                finalizeRound(room, player, true);
                return;
            }
        } else if (player.hand.length === 0 && (room.teamTookMuerto[player.team] || room.muertos.length === 0) && teamHasCanasta(room, player.team)) {
            finalizeRound(room, player, true);
            return;
        }
        broadcastState(room);
    });

    socket.on('discardTile', ({ tileId }) => {
        const room = rooms[socket.roomId];
        if (!room || room.phase !== 'play') return;
        const player = room.players[room.turnIndex];
        if (player.id !== socket.id) return;

        const idx = player.hand.findIndex(t => t.id === tileId);
        if (idx === -1) return;

        const remainingCount = player.hand.length - 1;
        const hasMuertoOrNoneLeft = player.tookMuerto || room.teamTookMuerto[player.team] || room.muertos.length === 0;

        if (remainingCount === 0 && hasMuertoOrNoneLeft && !teamHasCanasta(room, player.team)) {
            socket.emit('errorMsg', 'No puedes descartar tu última ficha ni finalizar la ronda sin haber cerrado una canasta.');
            return;
        }

        const [discarded] = player.hand.splice(idx, 1);
        room.discardPile.push(discarded);

        if (takeMuertoForPlayer(room, player, 'tras descartar')) {
            if (player.hand.length === 0 && teamHasCanasta(room, player.team)) {
                finalizeRound(room, player, true);
                return;
            }
        }

        advanceTurn(room);
    });

    socket.on('chatMessage', (msg) => {
        const room = rooms[socket.roomId];
        if (!room) return;
        const player = room.players.find(p => p.id === socket.id);
        io.to(room.id).emit('chatMessage', {
            sender: player ? player.name : 'Anónimo',
            text: msg
        });
    });

    socket.on('webrtc-offer', ({ to, offer }) => {
        io.to(to).emit('webrtc-offer', { from: socket.id, offer });
    });
    socket.on('webrtc-answer', ({ to, answer }) => {
        io.to(to).emit('webrtc-answer', { from: socket.id, answer });
    });
    socket.on('webrtc-ice-candidate', ({ to, candidate }) => {
        io.to(to).emit('webrtc-ice-candidate', { from: socket.id, candidate });
    });

    socket.on('disconnect', () => {
        const room = rooms[socket.roomId];
        if (!room) return;
        room.players = room.players.filter(p => p.id !== socket.id);
        socket.to(room.id).emit('user-left-voice', socket.id);
        if (room.players.filter(p => !p.isBot).length === 0) {
            delete rooms[room.roomId];
        } else {
            if (room.turnIndex >= room.players.length) room.turnIndex = 0;
            room.lastActionText = 'Un jugador abandonó la mesa. Usa "Volver a repartir" si falta repartir fichas.';
            broadcastState(room);
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Servidor Burako corriendo en http://localhost:${PORT}`));
