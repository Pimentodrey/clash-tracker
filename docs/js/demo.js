// Faux clan réaliste pour tester l'outil sans clé API ni mot de passe.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const NAMES = ['Kraken', 'LeDuc', 'Mimi78', 'xXSlayerXx', 'Papy Hog', 'Zelda', 'Nono', 'TonTon', 'Bouftou', 'Shaka', 'Lulu', 'MegaKnightFan',
  'Pekka Lova', 'Gobelin', 'Tchoupi', 'Sniper', 'Raptor', 'Loulou', 'El Toro', 'Kiki', 'Freeze', 'Bandit', 'Valou', 'Rocket Man',
  'Princesse', 'Mortier', 'Nico', 'Sparky', 'Yoyo', 'Baba', 'Wizz', 'Archer Queen', 'Fifou', 'Doudou', 'Max', 'Golem', 'Hector',
  'Le Roi', 'Tornado', 'Mamie', 'Bébert', 'Lynx', 'Pixel', 'Ghost', 'Sushi', 'Titan', 'Zorro', 'Ruby'];
const OPPONENTS = ['Les Fous du Roi', 'Team Barbare', 'Royal Ninjas', 'Les Invincibles'];

export function makeDemo() {
  const r = rng(42);
  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
  const tag = () => '#' + Array.from({ length: 8 }, () => '0289PYLQGRJCUV'[Math.floor(r() * 14)]).join('');
  const pick = (a) => a[Math.floor(r() * a.length)];

  // archétypes : [part. guerre, fame/deck, jours depuis connexion max, dons, progression]
  const types = [
    ...Array(12).fill('pilier'), ...Array(17).fill('solide'), ...Array(10).fill('moyen'), ...Array(6).fill('fantome'), ...Array(3).fill('nouveau'),
  ];
  const members = types.map((type, i) => {
    const base = { pilier: 7600, solide: 7000, moyen: 6500, fantome: 6200, nouveau: 6800 }[type];
    const seenDays = { pilier: r() * 0.5, solide: r() * 1.5, moyen: r() * 4, fantome: 5 + r() * 20, nouveau: r() * 1 }[type];
    return {
      tag: tag(),
      name: NAMES[i],
      type,
      role: 'member',
      expLevel: Math.round({ pilier: 60, solide: 55, moyen: 50, fantome: 48, nouveau: 52 }[type] + r() * 8),
      trophies: Math.round(base + (r() - 0.5) * 900),
      arena: 'Arène légendaire',
      donations: Math.round({ pilier: 300, solide: 150, moyen: 60, fantome: 0, nouveau: 80 }[type] * (0.4 + r())),
      donationsReceived: Math.round(80 + r() * 200),
      lastSeen: iso(now - seenDays * 86400e3),
      part: { pilier: 0.97, solide: 0.82, moyen: 0.6, fantome: 0.15, nouveau: 0.85 }[type],
      fpd: { pilier: 205, solide: 185, moyen: 165, fantome: 150, nouveau: 175 }[type],
    };
  });
  members[0].role = 'leader';
  members[1].role = 'coLeader';
  [2, 3, 4, 13, 14, 30, 31, 40].forEach((i) => (members[i].role = 'elder'));
  members.sort((a, b) => b.trophies - a.trophies).forEach((m, i) => (m.clanRank = i + 1));

  const ourTag = '#Q9QQVGVC';
  const ours = { tag: ourTag, name: 'Mon Clan (démo)' };
  const opp = OPPONENTS.map((name) => ({ tag: tag(), name, strength: 0.85 + r() * 0.3 }));

  // ---- 10 semaines terminées ----
  const raceLog = [];
  for (let w = 1; w <= 10; w++) {
    const created = now - (w * 7 - 3) * 86400e3;
    const participants = members
      .filter((m) => !(m.type === 'nouveau' && w > 0))
      .map((m) => {
        const p = Math.min(1, Math.max(0, m.part + (r() - 0.5) * 0.25 - (m.type === 'fantome' && w > 3 ? -0.4 : 0)));
        const decks = Math.round(16 * p);
        return { tag: m.tag, name: m.name, decksUsed: decks, fame: Math.round(decks * m.fpd * (0.9 + r() * 0.2)), boatAttacks: Math.round(r() * 2) };
      });
    const fame = participants.reduce((s, p) => s + p.fame, 0);
    const clans = [
      { ...ours, fame, participants },
      ...opp.map((o) => ({ tag: o.tag, name: o.name, fame: Math.round(fame * o.strength * (0.8 + r() * 0.35)) })),
    ].sort((a, b) => b.fame - a.fame);
    raceLog.push({
      id: `120-${w}`,
      seasonId: 120,
      sectionIndex: 10 - w,
      createdDate: iso(created),
      standings: clans.map((c, i) => ({ rank: i + 1, trophyChange: [20, 10, 0, -10, -20][i], clan: { ...c, repairPoints: 0, periodPoints: 0 } })),
    });
  }

  // ---- course en cours : 2e jour de guerre ----
  const warDayNum = 2;
  const mkParticipants = (strength, list) =>
    list.map((m) => {
      const p = m.part ?? strength;
      const day1 = Math.min(4, Math.round(4 * Math.min(1, p + (r() - 0.5) * 0.3)));
      const today = Math.min(4, Math.max(0, Math.round(4 * p * (0.3 + r() * 0.8))));
      return { tag: m.tag, name: m.name, decksUsed: day1 + today, decksUsedToday: today, fame: Math.round((day1 + today) * (m.fpd || 180)), boatAttacks: 0 };
    });
  const ourP = mkParticipants(0.8, members);
  const sumF = (ps) => ps.reduce((s, p) => s + p.fame, 0);
  const oppClans = opp.map((o) => {
    const fake = Array.from({ length: 45 }, (_, i) => ({ tag: '#X' + i, name: 'J' + i, part: Math.min(1, o.strength * 0.85 + (r() - 0.5) * 0.3), fpd: 170 + r() * 40 }));
    const ps = mkParticipants(o.strength, fake);
    return { tag: o.tag, name: o.name, fame: sumF(ps), repairPoints: 0, periodPoints: 0, participants: ps };
  });
  const ourClan = { ...ours, fame: sumF(ourP), repairPoints: 0, periodPoints: 0, participants: ourP };
  const race = { state: 'full', sectionIndex: 1, periodIndex: 7 + 2 + warDayNum, periodType: 'warDay', forcedWarDay: warDayNum, clan: ourClan, clans: [ourClan, ...oppClans] };

  // ---- historique ----
  const history = { clan: [], players: {}, warDays: {}, roster: {} };
  for (let d = 90; d >= 0; d--) {
    const day = new Date(now - d * 86400e3).toISOString().slice(0, 10);
    history.clan.push({ d: day, clanScore: Math.round(98000 + (90 - d) * 190 + (r() - 0.5) * 800), clanWarTrophies: Math.round(1600 + (90 - d) * 4.2 + (r() - 0.5) * 30), members: Math.min(50, 41 + Math.round((90 - d) / 15)) });
  }
  for (const m of members) {
    const days = m.type === 'nouveau' ? 6 : 60;
    const slope = { pilier: 6, solide: 3, moyen: 1, fantome: -2, nouveau: 8 }[m.type];
    history.players[m.tag] = [];
    for (let d = days; d >= 0; d--) {
      history.players[m.tag].push({ d: new Date(now - d * 86400e3).toISOString().slice(0, 10), t: Math.round(m.trophies - d * slope + (r() - 0.5) * 60), don: Math.round(m.donations * ((7 - (d % 7)) / 7)), lvl: m.expLevel });
    }
    history.roster[m.tag] = { name: m.name, firstSeen: m.type === 'nouveau' ? iso(now - 5 * 86400e3) : iso(now - 90 * 86400e3), lastInClan: iso(now), left: null };
  }
  history.warDays['120-1-10'] = { periodIndex: 10, sectionIndex: 1, firstSeen: iso(now - 86400e3), lastSeen: iso(now - 3600e3), decks: Object.fromEntries(ourP.map((p) => [p.tag, p.decksUsed - p.decksUsedToday])) };

  const clan = { tag: ourTag, name: ours.name, type: 'inviteOnly', description: 'Clan de démonstration', clanScore: 115100, clanWarTrophies: 1973, requiredTrophies: 6000, donationsPerWeek: 7200, location: 'France', members: members.length };
  const cleanMembers = members.map(({ type, part, fpd, ...m }) => m);
  return { v: 1, generatedAt: iso(now - 7 * 60e3), source: 'demo', clan, members: cleanMembers, race, raceLog, history };
}
