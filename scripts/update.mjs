// Récupère les données du clan via l'API Clash Royale (par le proxy RoyaleAPI),
// fusionne avec l'historique chiffré précédent, et écrit un nouveau fichier chiffré.
//
// Variables d'environnement :
//   CR_TOKEN            clé API (ou CR_API_TOKEN) (developer.clashroyale.com), IP autorisée : 45.79.218.79
//   DASHBOARD_PASSWORD  mot de passe partagé du tableau de bord
//   CLAN_TAG            ex. #Q9QQVGVC
//   API_BASE            défaut https://proxy.royaleapi.dev/v1
//   PREV_FILE           fichier chiffré précédent (optionnel)
//   OUT_FILE            fichier de sortie (défaut out/data.enc.json)

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { encryptJSON, decryptJSON } from './crypto.mjs';

const TOKEN = (process.env.CR_API_TOKEN || process.env.CR_TOKEN || '').trim();
const PASSWORD = process.env.DASHBOARD_PASSWORD;
const CLAN_TAG = (process.env.CLAN_TAG || '#Q9QQVGVC').toUpperCase().replace(/^#?/, '#');
const API_BASE = (process.env.API_BASE || 'https://proxy.royaleapi.dev/v1').replace(/\/$/, '');
const PREV_FILE = process.env.PREV_FILE || '';
const OUT_FILE = process.env.OUT_FILE || 'out/data.enc.json';

const KEEP_DAYS = 180;      // snapshots quotidiens conservés
const KEEP_WEEKS = 30;      // semaines de guerre conservées
const KEEP_WARDAY_WEEKS = 10;

function fail(msg) {
  console.error('❌ ' + msg);
  process.exit(1);
}
if (!TOKEN) fail('Secret CR_TOKEN (ou CR_API_TOKEN) manquant (Settings > Secrets and variables > Actions).');
if (!PASSWORD) fail('Secret DASHBOARD_PASSWORD manquant (Settings > Secrets and variables > Actions).');

async function api(path) {
  const url = API_BASE + path;
  for (let attempt = 1; attempt <= 3; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { Authorization: 'Bearer ' + TOKEN, Accept: 'application/json' } });
    } catch (e) {
      console.warn(`Tentative ${attempt} : erreur réseau (${e.cause?.code || e.message})`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
      continue;
    }
    if (res.ok) return res.json();
    const body = await res.text();
    if (res.status === 403) {
      fail(`Accès refusé (403) sur ${path}. Vérifie que la clé API autorise l'IP 45.79.218.79 (proxy RoyaleAPI). Réponse : ${body.slice(0, 200)}`);
    }
    if (res.status === 404) fail(`Introuvable (404) sur ${path}. Le tag du clan ${CLAN_TAG} est-il correct ?`);
    console.warn(`Tentative ${attempt} échouée (${res.status}) : ${body.slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 3000 * attempt));
  }
  fail(`L'API ne répond pas pour ${path}.`);
}

const enc = encodeURIComponent(CLAN_TAG);
const today = new Date().toISOString().slice(0, 10);
const nowIso = new Date().toISOString();

// ---------- Historique précédent ----------
let prev = null;
if (PREV_FILE) {
  try {
    const box = JSON.parse(await readFile(PREV_FILE, 'utf8'));
    try {
      prev = await decryptJSON(box, PASSWORD);
    } catch (e) {
      // Changement de mot de passe : on relit l'historique avec l'ancien (secret DASHBOARD_PASSWORD_OLD)
      if (!process.env.DASHBOARD_PASSWORD_OLD) throw e;
      prev = await decryptJSON(box, process.env.DASHBOARD_PASSWORD_OLD);
      console.log("Historique relu avec l'ancien mot de passe, il sera rechiffré avec le nouveau.");
    }
    console.log('Historique précédent chargé.');
  } catch (e) {
    console.warn("Pas d'historique précédent lisible (" + e.message + '). On repart de zéro.');
  }
}
const history = prev?.history || { clan: [], players: {}, warDays: {}, roster: {} };
history.clan ||= [];
history.players ||= {};
history.warDays ||= {};
history.roster ||= {};
history.levels ||= {};

// Reprise unique de l'historique de l'ancien outil (clash-tracker) si on démarre de zéro
const LEGACY = process.env.LEGACY_HISTORY || '';
if (!prev && LEGACY) {
  try {
    const old = JSON.parse(await readFile(LEGACY, 'utf8'));
    const byDay = new Map();
    for (const snap of old) byDay.set(new Date(snap.t * 1000).toISOString().slice(0, 10), snap); // dernier de la journée
    for (const [d, snap] of [...byDay].sort()) {
      history.clan.push({ d, clanScore: snap.c?.s, clanWarTrophies: snap.c?.w, members: snap.c?.m });
      for (const [tag, v] of Object.entries(snap.m || {})) {
        (history.players[tag] ||= []).push({ d, t: v[1], don: v[2] });
        history.roster[tag] ||= { name: v[0], firstSeen: null, lastInClan: new Date(snap.t * 1000).toISOString(), left: null };
      }
    }
    console.log(`Historique de l'ancien outil repris : ${byDay.size} jours.`);
  } catch (e) {
    console.warn('Reprise de l\'ancien historique impossible : ' + e.message);
  }
}

// ---------- Appels API ----------
const clanRaw = await api(`/clans/${enc}`);
const raceRaw = await api(`/clans/${enc}/currentriverrace`);
const logRaw = await api(`/clans/${enc}/riverracelog?limit=20`);

// Le niveau du roi n'est plus fiable dans la liste des membres : on lit les profils une fois par jour.
if (history.levels._d !== today) {
  const list = clanRaw.memberList || [];
  for (let i = 0; i < list.length; i += 5) {
    await Promise.all(list.slice(i, i + 5).map(async (m) => {
      try {
        const res = await fetch(`${API_BASE}/players/${encodeURIComponent(m.tag)}`, { headers: { Authorization: 'Bearer ' + TOKEN } });
        if (res.ok) {
          const p = await res.json();
          history.levels[m.tag] = { lvl: p.expLevel, best: p.bestTrophies, wins: p.wins, warDayWins: p.warDayWins, cards: p.cards?.length };
        }
      } catch {}
    }));
  }
  history.levels._d = today;
}

const members = (clanRaw.memberList || []).map((m) => ({
  tag: m.tag,
  name: m.name,
  role: m.role,
  expLevel: m.expLevel || history.levels[m.tag]?.lvl || 0,
  trophies: m.trophies,
  arena: m.arena?.name || '',
  clanRank: m.clanRank,
  donations: m.donations,
  donationsReceived: m.donationsReceived,
  lastSeen: parseApiDate(m.lastSeen),
}));

const clan = {
  tag: clanRaw.tag,
  name: clanRaw.name,
  type: clanRaw.type,
  description: clanRaw.description,
  clanScore: clanRaw.clanScore,
  clanWarTrophies: clanRaw.clanWarTrophies,
  requiredTrophies: clanRaw.requiredTrophies,
  donationsPerWeek: clanRaw.donationsPerWeek,
  location: clanRaw.location?.name || '',
  members: clanRaw.members,
};

function slimClan(c) {
  return {
    tag: c.tag,
    name: c.name,
    fame: c.fame || 0,
    repairPoints: c.repairPoints || 0,
    periodPoints: c.periodPoints || 0,
    clanScore: c.clanScore,
    finishTime: c.finishTime ? parseApiDate(c.finishTime) : null,
    participants: (c.participants || []).map((p) => ({
      tag: p.tag,
      name: p.name,
      fame: p.fame || 0,
      boatAttacks: p.boatAttacks || 0,
      decksUsed: p.decksUsed || 0,
      decksUsedToday: p.decksUsedToday || 0,
    })),
  };
}

const race = {
  state: raceRaw.state,
  sectionIndex: raceRaw.sectionIndex,
  periodIndex: raceRaw.periodIndex,
  periodType: raceRaw.periodType,
  clan: slimClan(raceRaw.clan || {}),
  clans: (raceRaw.clans || []).map(slimClan),
};

// ---------- Fusion du journal des courses (semaines terminées) ----------
const weekId = (w) => `${w.seasonId}-${w.sectionIndex}`;
const weeks = new Map((prev?.raceLog || []).map((w) => [w.id, w]));
for (const item of logRaw.items || []) {
  const standings = (item.standings || []).map((s) => {
    const c = slimClan(s.clan || {});
    const ours = c.tag === clan.tag;
    return {
      rank: s.rank,
      trophyChange: s.trophyChange,
      clan: { ...c, participants: ours ? c.participants.map(({ decksUsedToday, ...p }) => p) : undefined },
    };
  });
  const w = { id: weekId(item), seasonId: item.seasonId, sectionIndex: item.sectionIndex, createdDate: parseApiDate(item.createdDate), standings };
  weeks.set(w.id, w);
}
const raceLog = [...weeks.values()].sort((a, b) => (a.createdDate < b.createdDate ? 1 : -1)).slice(0, KEEP_WEEKS);

// ---------- Snapshots quotidiens ----------
function upsertDaily(arr, entry) {
  const i = arr.findIndex((e) => e.d === entry.d);
  if (i >= 0) arr[i] = entry;
  else arr.push(entry);
  arr.sort((a, b) => (a.d < b.d ? -1 : 1));
  while (arr.length > KEEP_DAYS) arr.shift();
}
upsertDaily(history.clan, { d: today, clanScore: clan.clanScore, clanWarTrophies: clan.clanWarTrophies, members: clan.members });
for (const m of members) {
  history.players[m.tag] ||= [];
  upsertDaily(history.players[m.tag], { d: today, t: m.trophies, don: m.donations, lvl: m.expLevel });
}

// ---------- Arrivées / départs ----------
const currentTags = new Set(members.map((m) => m.tag));
for (const m of members) {
  const r = (history.roster[m.tag] ||= { name: m.name, firstSeen: prev ? nowIso : null, lastInClan: nowIso, left: null });
  r.name = m.name;
  r.lastInClan = nowIso;
  if (r.left) { r.rejoined = nowIso; r.left = null; }
}
for (const [tag, r] of Object.entries(history.roster)) {
  if (!currentTags.has(tag) && !r.left) r.left = nowIso;
}
// Purge des anciens membres partis depuis plus de KEEP_DAYS
const cutoff = new Date(Date.now() - KEEP_DAYS * 86400e3).toISOString();
for (const [tag, r] of Object.entries(history.roster)) {
  if (r.left && r.left < cutoff) { delete history.roster[tag]; delete history.players[tag]; delete history.levels[tag]; }
}

// ---------- Decks par jour de guerre (max observé de decksUsedToday) ----------
if (race.periodType === 'warDay' || race.periodType === 'colosseum') {
  const key = `${raceRaw.seasonId ?? 's'}-${race.sectionIndex}-${race.periodIndex}`;
  const day = (history.warDays[key] ||= { periodIndex: race.periodIndex, sectionIndex: race.sectionIndex, firstSeen: nowIso, decks: {} });
  day.lastSeen = nowIso;
  for (const p of race.clan.participants) {
    day.decks[p.tag] = Math.max(day.decks[p.tag] || 0, p.decksUsedToday);
  }
  const keys = Object.keys(history.warDays).sort((a, b) => (history.warDays[a].firstSeen < history.warDays[b].firstSeen ? 1 : -1));
  for (const k of keys.slice(KEEP_WARDAY_WEEKS * 4)) delete history.warDays[k];
}

const bundle = { v: 1, generatedAt: nowIso, source: 'live', clan, members, race, raceLog, history };
const box = await encryptJSON(bundle, PASSWORD);
await mkdir(dirname(OUT_FILE), { recursive: true });
await writeFile(OUT_FILE, JSON.stringify(box));
console.log(`✅ ${clan.name} : ${members.length} membres, course ${race.periodType} (jour ${race.periodIndex}), ${raceLog.length} semaines d'historique.`);

function parseApiDate(s) {
  // Format API : 20261206T153012.000Z
  if (!s) return null;
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : s;
}
