// Toute la logique « métier » : score d'impact, badges, kick/promotion, prévisions.
// Les règles sont regroupées ici pour être faciles à ajuster.

export const RULES = {
  decksPerWeek: 16,
  okDecks: 12,          // 12+ = OK
  missedBelow: 8,       // < 8 decks = semaine ratée
  missedWeeksToKick: 2, // semaines ratées d'affilée avant proposition d'exclusion
  ghostDays: 7,         // jours sans connexion = fantôme
  scoreWeeks: 4,        // semaines prises en compte pour le score guerre
  finishFame: null,     // pas de ligne d'arrivée depuis 2022 : classement à la fame totale après 4 jours
  weights: { war: 0.6, activity: 0.15, donations: 0.15, progression: 0.1 },
  badges: [
    { id: 'pilier', min: 80, icon: '🔥', label: 'Pilier' },
    { id: 'solide', min: 60, icon: '✅', label: 'Solide' },
    { id: 'surveiller', min: 40, icon: '⚠️', label: 'À surveiller' },
    { id: 'fantome', min: 0, icon: '👻', label: 'Fantôme' },
  ],
};

export const ROLE_LABEL = { leader: 'Chef', coLeader: 'Co-chef', elder: 'Aîné', member: 'Membre' };
const ROLE_ORDER = { leader: 3, coLeader: 2, elder: 1, member: 0 };

const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const median = (arr) => {
  const a = arr.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return 0;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const quantile = (arr, q) => {
  const a = arr.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return 0;
  return a[Math.min(a.length - 1, Math.floor(q * a.length))];
};
export const daysSince = (iso, now = Date.now()) => (iso ? (now - new Date(iso).getTime()) / 86400e3 : Infinity);

/**
 * Jour de guerre (1..4). Les jours de combat vont du jeudi au dimanche, avec une
 * remise à zéro vers 10 h UTC. On se base sur la date (fiable) et, à défaut, sur periodIndex.
 */
export function raceDay(race, nowMs = Date.now()) {
  if (!race) return { isWar: false, warDayNum: 0 };
  const isWar = race.periodType === 'warDay' || race.periodType === 'colosseum';
  const dow = new Date(nowMs - 10 * 3600e3).getUTCDay(); // 0 = dimanche
  const byDate = { 4: 1, 5: 2, 6: 3, 0: 4 }[dow];
  const byIndex = Math.max(1, (((race.periodIndex ?? 0) % 7) + 7) % 7 - 2);
  return { isWar, isColosseum: race.periodType === 'colosseum', warDayNum: isWar ? race.forcedWarDay ?? byDate ?? Math.min(4, byIndex) : 0 };
}

export function analyze(data) {
  const now = new Date(data.generatedAt).getTime() || Date.now();
  const ourTag = data.clan.tag;
  const rd = raceDay(data.race, now);

  // Semaines terminées, de la plus récente à la plus ancienne
  const weeks = (data.raceLog || [])
    .slice()
    .sort((a, b) => (a.createdDate < b.createdDate ? 1 : -1))
    .map((w) => {
      const ours = w.standings.find((s) => s.clan.tag === ourTag);
      const parts = new Map((ours?.clan.participants || []).map((p) => [p.tag, p]));
      return { ...w, ours, parts, rank: ours?.rank, fame: ours?.clan.fame || 0, trophyChange: ours?.trophyChange || 0 };
    });

  // Stats par semaine pour le clan
  for (const w of weeks) {
    const ps = [...w.parts.values()];
    const decks = ps.reduce((s, p) => s + p.decksUsed, 0);
    const active = ps.filter((p) => p.decksUsed > 0).length;
    w.decks = decks;
    w.participation = ps.length ? decks / (Math.min(50, ps.length) * RULES.decksPerWeek) : 0;
    w.activePlayers = active;
  }

  const curParts = new Map((data.race?.clan?.participants || []).map((p) => [p.tag, p]));

  // Fame par deck de chaque joueur (pour comparer à la médiane du clan)
  const fpdOf = (tag) => {
    let f = 0, d = 0;
    for (const w of weeks.slice(0, RULES.scoreWeeks)) {
      const p = w.parts.get(tag);
      if (p) { f += p.fame; d += p.decksUsed; }
    }
    return d > 0 ? f / d : NaN;
  };
  const medFpd = median(data.members.map((m) => fpdOf(m.tag))) || 1;
  const donP75 = quantile(data.members.map((m) => m.donations), 0.75);

  const players = data.members.map((m) => {
    const hist = data.history?.players?.[m.tag] || [];
    const roster = data.history?.roster?.[m.tag];
    const present = weeks.map((w) => ({ week: w, p: w.parts.get(m.tag) })).filter((x) => x.p);
    const recent = present.slice(0, RULES.scoreWeeks);
    const weekDecks = recent.map((x) => x.p.decksUsed);
    const cur = curParts.get(m.tag);

    // --- guerre (60 %)
    let warScore, warNote = '';
    const fpd = fpdOf(m.tag);
    if (recent.length) {
      const part = weekDecks.reduce((s, d) => s + Math.min(d, RULES.decksPerWeek) / RULES.decksPerWeek, 0) / recent.length;
      const eff = Number.isFinite(fpd) ? clamp(fpd / medFpd, 0, 1.25) / 1.25 : 0;
      warScore = 0.8 * part + 0.2 * eff;
    } else if (rd.isWar && cur) {
      const expected = 4 * (rd.warDayNum - 1);
      warScore = expected > 0 ? clamp(cur.decksUsed / expected) * 0.7 : 0.5; // plafonné : un nouveau doit faire ses preuves sur une semaine complète
      warNote = 'nouveau';
    } else {
      warScore = 0.5;
      warNote = 'nouveau';
    }

    // --- activité (15 %)
    const seen = daysSince(m.lastSeen, now);
    const activity = seen <= 1 ? 1 : seen <= 3 ? 0.8 : seen <= 5 ? 0.5 : seen <= RULES.ghostDays ? 0.25 : 0;

    // --- dons (15 %)
    const donations = donP75 > 0 ? clamp(m.donations / donP75) : 0.5;

    // --- progression (10 %) : trophées gagnés sur ~14 jours
    let progression = 0.5, trophyDelta = null;
    if (hist.length >= 2) {
      const last = hist[hist.length - 1];
      const target = new Date(now - 14 * 86400e3).toISOString().slice(0, 10);
      const ref = hist.find((h) => h.d >= target) || hist[0];
      const days = (new Date(last.d) - new Date(ref.d)) / 86400e3;
      if (days >= 3) {
        trophyDelta = last.t - ref.t;
        const per14 = (trophyDelta / days) * 14;
        progression = clamp(0.5 + per14 / 400);
      }
    }

    const W = RULES.weights;
    const score = Math.round(100 * (W.war * warScore + W.activity * activity + W.donations * donations + W.progression * progression));

    // --- semaines ratées d'affilée (les plus récentes)
    let consecMissed = 0;
    for (const x of present) {
      if (x.p.decksUsed < RULES.missedBelow) consecMissed++;
      else break;
    }
    const lastWeek = present[0]?.p.decksUsed;

    const ghost = seen > RULES.ghostDays;
    let badge = RULES.badges.find((b) => score >= b.min);
    if (ghost) badge = RULES.badges[3];

    const isNew = !recent.length || (roster?.firstSeen && daysSince(roster.firstSeen, now) < 7);

    return {
      ...m,
      score,
      badge,
      parts: { war: warScore, activity, donations, progression },
      seenDays: seen,
      ghost,
      fpd,
      fpdRatio: Number.isFinite(fpd) ? fpd / medFpd : null,
      weeksPresent: present.length,
      recentDecks: weekDecks,
      allDecks: present.map((x) => x.p.decksUsed),
      avgDecks: weekDecks.length ? weekDecks.reduce((a, b) => a + b, 0) / weekDecks.length : null,
      lastWeek,
      consecMissed,
      trophyDelta,
      isNew,
      warNote,
      current: cur ? { decksUsed: cur.decksUsed, decksUsedToday: cur.decksUsedToday, fame: cur.fame } : null,
      history: hist,
      weekHistory: weeks.map((w) => ({ id: w.id, date: w.createdDate, p: w.parts.get(m.tag) || null })),
    };
  });

  players.sort((a, b) => b.score - a.score);
  players.forEach((p, i) => (p.rank = i + 1));

  // --- Kick
  const kick = [];
  for (const p of players) {
    if (p.role === 'leader') continue;
    const reasons = [];
    let sev = 0;
    if (p.ghost) { reasons.push(`absent depuis ${Math.floor(p.seenDays)} jours`); sev += 50 + p.seenDays; }
    if (p.consecMissed >= RULES.missedWeeksToKick) {
      reasons.push(`${p.consecMissed} semaines de guerre ratées d'affilée (${p.allDecks.slice(0, p.consecMissed).join(', ')} decks sur 16)`);
      sev += 30 * p.consecMissed;
    }
    if (!reasons.length && p.badge.id === 'fantome' && !p.isNew) { reasons.push(`score d'impact très bas (${p.score}/100)`); sev += 20; }
    if (reasons.length) {
      if (p.avgDecks != null) reasons.push(`moyenne ${p.avgDecks.toFixed(1)} decks/semaine`);
      kick.push({ player: p, reasons, severity: sev + (100 - p.score) });
    }
  }
  kick.sort((a, b) => b.severity - a.severity);

  // --- À surveiller (pas encore à kicker)
  const kickTags = new Set(kick.map((k) => k.player.tag));
  const watch = players.filter((p) => !kickTags.has(p.tag) && p.role !== 'leader' && (p.consecMissed === 1 || (p.lastWeek != null && p.lastWeek < RULES.okDecks) || p.seenDays > 4));

  // --- Promotions / rétrogradations
  const promote = [], demote = [];
  for (const p of players) {
    const lastN = (n) => p.recentDecks.slice(0, n);
    if (p.role === 'member' && p.score >= 70 && p.weeksPresent >= 2 && lastN(2).every((d) => d >= RULES.okDecks) && !p.ghost) {
      promote.push({ player: p, to: 'elder', why: `score ${p.score}, ${lastN(2).join(' et ')} decks les 2 dernières semaines` });
    } else if (p.role === 'elder' && p.score >= 85 && p.weeksPresent >= 4 && lastN(4).every((d) => d >= 14) && p.seenDays <= 2) {
      promote.push({ player: p, to: 'coLeader', why: `score ${p.score}, ${lastN(4).join('/')} decks sur 4 semaines : un vrai bras droit` });
    }
    if ((p.role === 'elder' || p.role === 'coLeader') && (p.score < 45 || p.consecMissed >= 1 || p.ghost)) {
      const r = [];
      if (p.score < 45) r.push(`score ${p.score}`);
      if (p.consecMissed >= 1) r.push(`dernière semaine ${p.lastWeek}/16 decks`);
      if (p.ghost) r.push(`absent ${Math.floor(p.seenDays)} j`);
      demote.push({ player: p, to: p.role === 'coLeader' ? 'elder' : 'member', why: r.join(', ') });
    }
  }

  promote.sort((x, y) => (x.to === 'coLeader' ? -1 : 0) - (y.to === 'coLeader' ? -1 : 0) || y.player.score - x.player.score);
  const promoteCo = promote.filter((x) => x.to === 'coLeader').slice(0, 2);
  const promoteEl = promote.filter((x) => x.to === 'elder').slice(0, 5);
  promote.length = 0;
  promote.push(...promoteCo, ...promoteEl);

  // --- Guerre du jour
  const warToday = rd.isWar
    ? players
        .filter((p) => (p.current?.decksUsedToday ?? 0) < 4)
        .map((p) => ({ player: p, left: 4 - (p.current?.decksUsedToday ?? 0) }))
        .sort((a, b) => b.left - a.left || b.player.score - a.player.score)
    : [];
  const decksToday = players.reduce((s, p) => s + (p.current?.decksUsedToday ?? 0), 0);

  // --- Prévision de la course
  const forecast = forecastRace(data.race, rd, ourTag);

  // --- Clan
  const counts = Object.fromEntries(RULES.badges.map((b) => [b.id, players.filter((p) => p.badge.id === b.id).length]));
  const lastWeek = weeks[0];
  const avgParticipation4 = weeks.slice(0, 4).reduce((s, w) => s + w.participation, 0) / Math.max(1, Math.min(4, weeks.length));

  // --- MVP de la dernière semaine terminée + plus gros progrès
  const memberTags = new Set(players.map((p) => p.tag));
  let mvp = [], improvers = [], perfect = [];
  if (lastWeek) {
    const ps = [...lastWeek.parts.values()].filter((p) => memberTags.has(p.tag));
    mvp = ps.slice().sort((x, y) => y.fame - x.fame).slice(0, 3).filter((p) => p.fame > 0).map((p) => ({ ...p, player: players.find((m) => m.tag === p.tag) }));
    perfect = ps.filter((p) => p.decksUsed >= RULES.decksPerWeek).map((p) => p.name);
    improvers = players
      .filter((p) => p.allDecks.length >= 2)
      .map((p) => {
        const prevW = p.allDecks.slice(1, 4);
        const before = prevW.reduce((a, b) => a + b, 0) / prevW.length;
        return { player: p, delta: p.allDecks[0] - before, now: p.allDecks[0] };
      })
      .filter((x) => x.delta >= 3)
      .sort((x, y) => y.delta - x.delta)
      .slice(0, 3);
  }

  // --- Objectif ligue Légendaire (3 000 trophées de guerre)
  const goal = { target: 3000, current: data.clan.clanWarTrophies };
  const recentChanges = weeks.slice(0, 6).map((w) => w.trophyChange).filter((x) => Number.isFinite(x));
  goal.perWeek = recentChanges.length ? recentChanges.reduce((a, b) => a + b, 0) / recentChanges.length : null;
  goal.left = Math.max(0, goal.target - goal.current);
  goal.weeks = goal.perWeek > 0 ? Math.ceil(goal.left / goal.perWeek) : null;
  goal.progress = clamp(goal.current / goal.target);

  // --- Verdict par joueur
  const kickSet = new Map(kick.map((k) => [k.player.tag, k]));
  const promoSet = new Map(promote.map((x) => [x.player.tag, x]));
  const demoSet = new Map(demote.map((x) => [x.player.tag, x]));
  const watchSet = new Set(watch.map((p) => p.tag));
  for (const p of players) p.verdict = verdictFor(p, kickSet.get(p.tag), promoSet.get(p.tag), demoSet.get(p.tag), watchSet.has(p.tag));

  return { now, rd, weeks, players, kick, watch, promote, demote, warToday, decksToday, forecast, counts, lastWeek, avgParticipation4, medFpd, mvp, improvers, perfect, goal };
}

function verdictFor(p, k, promo, demo, watched) {
  const n = p.name;
  if (k) return {
    tone: 'critical', icon: '🚪', title: 'À remplacer', text: k.reasons[0].charAt(0).toUpperCase() + k.reasons[0].slice(1) + '.',
    msg: `Salut ${n}, on fait le tri dans le clan pour remonter en guerre. Tu n'as pas joué tes decks de guerre ces dernières semaines${p.ghost ? ` et tu n'es pas venu depuis ${Math.floor(p.seenDays)} jours` : ''}. On va devoir libérer ta place pour un joueur actif. Si tu reviens plus tard, tu seras le bienvenu 🙂`,
  };
  if (demo) return {
    tone: 'serious', icon: '⬇️', title: 'Rétrogradation à envisager', text: `En ce moment : ${demo.why}.`,
    msg: `Salut ${n}, en tant que ${p.role === 'coLeader' ? 'co-chef' : 'aîné'} tu dois montrer l'exemple en guerre (12 decks minimum par semaine). On compte sur toi cette semaine, sinon on devra revoir ton grade 🙏`,
  };
  if (promo) return {
    tone: 'good', icon: '⬆️', title: `Promotion méritée : ${promo.to === 'coLeader' ? 'co-chef' : 'aîné'}`, text: promo.why.charAt(0).toUpperCase() + promo.why.slice(1) + '.',
    msg: `Bravo ${n} ! Tu fais partie des joueurs les plus réguliers du clan, tu passes ${promo.to === 'coLeader' ? 'co-chef' : 'aîné'} 🎉 Merci pour ton implication ⚔️`,
  };
  if (watched) return {
    tone: 'warning', icon: '⚠️', title: 'À surveiller', text: p.lastWeek != null && p.lastWeek < RULES.okDecks ? `Seulement ${p.lastWeek}/16 decks la semaine dernière.` : `Peu connecté ces derniers jours.`,
    msg: `Salut ${n} 👋 petit rappel des règles du clan : 4 decks par jour de guerre (12 minimum sur la semaine). La semaine dernière tu étais à ${p.lastWeek ?? '?'}/16. On compte sur toi cette semaine 💪`,
  };
  if (p.isNew) return {
    tone: 'info', icon: '🆕', title: 'Nouveau', text: 'Sera jugé sur sa première semaine de guerre complète.',
    msg: `Bienvenue ${n} ! Les règles du clan : 4 decks par jour de guerre (jeudi → dimanche), 12 minimum par semaine, et connexion au moins tous les 7 jours. Bon jeu ⚔️`,
  };
  if (p.badge.id === 'pilier') return {
    tone: 'good', icon: '🔥', title: 'Pilier du clan', text: 'Régulier en guerre et actif : à garder précieusement.',
    msg: `Merci ${n} 🔥 Tu fais partie des piliers du clan, ta régularité en guerre fait toute la différence. Continue comme ça !`,
  };
  return {
    tone: 'info', icon: '✅', title: 'Rien à signaler', text: 'Respecte les règles du clan.',
    msg: `Merci ${n} pour ta participation en guerre 👍 Continue comme ça !`,
  };
}

/** Prochaine fin de journée de guerre (≈ 10 h UTC) */
export function nextReset(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const r = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 10, 0, 0);
  return r > nowMs ? r : r + 86400e3;
}

export function forecastRace(race, rd, ourTag) {
  if (!race?.clans?.length) return null;
  const remainingDays = rd.isWar ? 4 - rd.warDayNum : 4;
  const rows = race.clans.map((c) => {
    const ps = c.participants || [];
    const D = ps.reduce((s, p) => s + (p.decksUsed || 0), 0);
    const Dt = ps.reduce((s, p) => s + (p.decksUsedToday || 0), 0);
    const completed = rd.isWar ? rd.warDayNum - 1 : 0;
    const perDay = completed > 0 ? (D - Dt) / completed : Math.max(Dt, 1);
    const fpd = D > 0 ? c.fame / D : 0;
    const restToday = rd.isWar ? Math.max(0, perDay - Dt) : 0;
    const projectedDecks = restToday + perDay * remainingDays;
    const projected = Math.round(c.fame + fpd * projectedDecks);
    const finished = !!c.finishTime;
    return {
      tag: c.tag, name: c.name, ours: c.tag === ourTag, fame: c.fame, decks: D, decksToday: Dt,
      participants: ps.filter((p) => p.decksUsed > 0).length, perDay: Math.round(perDay), fpd: Math.round(fpd),
      projected, finished, finishTime: c.finishTime,
      famePerDay: fpd * perDay,
    };
  });
  const finishLine = !rd.isColosseum ? RULES.finishFame : null;
  rows.sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished && b.finished) return a.finishTime < b.finishTime ? -1 : 1;
    if (finishLine && a.projected >= finishLine && b.projected >= finishLine) {
      // le plus rapide à franchir la ligne
      const ta = (finishLine - a.fame) / Math.max(1, a.famePerDay);
      const tb = (finishLine - b.fame) / Math.max(1, b.famePerDay);
      return ta - tb;
    }
    return b.projected - a.projected;
  });
  rows.forEach((r, i) => (r.projectedRank = i + 1));
  const ours = rows.find((r) => r.ours);
  const confidence = !rd.isWar ? 'faible (pas encore commencé)' : rd.warDayNum === 1 ? 'faible (jour 1)' : rd.warDayNum === 2 ? 'moyenne' : 'bonne';
  // Decks supplémentaires nécessaires pour passer devant le clan juste au-dessus
  let gap = null;
  if (ours && ours.projectedRank > 1) {
    const above = rows[ours.projectedRank - 2];
    const diff = above.projected - ours.projected;
    gap = { name: above.name, fame: diff, decks: ours.fpd ? Math.ceil(diff / ours.fpd) : null };
  }
  return { rows, ours, confidence, finishLine, gap };
}

export function roleRank(role) { return ROLE_ORDER[role] ?? 0; }

export function recruitmentProfile(players, clan) {
  const top = players.filter((p) => p.badge.id === 'pilier' || p.badge.id === 'solide');
  const base = top.length >= 5 ? top : players;
  const trophies = base.map((p) => p.trophies);
  const lvls = base.map((p) => p.expLevel).filter((x) => x > 0);
  const minTrophies = Math.floor(quantile(trophies, 0.2) / 100) * 100;
  return {
    sample: base.length,
    medianTrophies: Math.round(median(trophies)),
    minTrophies,
    medianLevel: Math.round(median(lvls)),
    minLevel: Math.round(quantile(lvls, 0.2)),
    avgDecks: median(base.map((p) => p.avgDecks).filter((x) => x != null)),
    currentRequired: clan.requiredTrophies,
  };
}
