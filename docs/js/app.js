import { decryptBox } from './crypto.js';
import { makeDemo } from './demo.js';
import { analyze, RULES, ROLE_LABEL, recruitmentProfile, daysSince, nextReset } from './model.js';
import { lineChart, barChart } from './charts.js';

// ---------- Config ----------
// Par défaut : https://<user>.github.io/<repo>/ → https://raw.githubusercontent.com/<user>/<repo>/data/data.enc.json
function defaultDataUrl() {
  if (window.CLAN_CONFIG?.dataUrl) return window.CLAN_CONFIG.dataUrl;
  const host = location.hostname;
  if (host.endsWith('.github.io')) {
    const user = host.replace('.github.io', '');
    const repo = location.pathname.split('/').filter(Boolean)[0] || `${user}.github.io`;
    return `https://raw.githubusercontent.com/${user}/${repo}/data/data.enc.json`;
  }
  return './data.enc.json';
}
const DATA_URL = defaultDataUrl();
const PW_KEY = 'clan-dashboard-pw';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n) => (n == null || !Number.isFinite(n) ? '–' : Math.round(n).toLocaleString('fr-FR'));
const pct = (x) => (x == null || !Number.isFinite(x) ? '–' : Math.round(x * 100) + ' %');
const shortDate = (iso) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const ago = (days) => {
  if (!Number.isFinite(days)) return 'jamais vu';
  if (days < 1 / 24) return "à l'instant";
  if (days < 1) return `il y a ${Math.round(days * 24)} h`;
  return `il y a ${Math.floor(days)} j`;
};

let state = { data: null, a: null, view: 'aujourdhui', password: null, sort: 'score', filter: 'all', q: '' };

// ---------- Démarrage ----------
let lastW = window.innerWidth, rT;
window.addEventListener('resize', () => {
  clearTimeout(rT);
  rT = setTimeout(() => { if (Math.abs(window.innerWidth - lastW) > 40 && state.data) { lastW = window.innerWidth; const y = scrollY; render(); scrollTo(0, y); } }, 250);
});
const VIEWS = ['aujourdhui', 'membres', 'guerre', 'decisions', 'clan', 'recrutement'];
window.addEventListener('hashchange', () => {
  const h = location.hash.slice(1);
  if (!VIEWS.includes(h) && document.getElementById(h)) { document.getElementById(h).scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  state.view = viewFromHash(); render();
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.password) reload(true); });
setInterval(() => { if (!document.hidden && state.password) reload(true); }, 5 * 60e3);

function viewFromHash() {
  const v = location.hash.replace('#', '').split('/')[0];
  return VIEWS.includes(v) ? v : state.view || 'aujourdhui';
}

async function init() {
  state.view = viewFromHash();
  const params = new URLSearchParams(location.search);
  if (params.has('demo')) return startDemo();
  const saved = localStorage.getItem(PW_KEY);
  if (saved) {
    state.password = saved;
    const ok = await reload();
    if (ok) return;
  }
  showLogin();
}

function startDemo() {
  state.password = null;
  setData(makeDemo());
}

async function reload(silent = false) {
  try {
    const res = await fetch(DATA_URL + (DATA_URL.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status === 404 ? 'nodata' : 'http ' + res.status);
    const box = await res.json();
    const data = await decryptBox(box, state.password);
    setData(data, silent);
    return true;
  } catch (e) {
    if (silent) return false;
    if (e.message === 'nodata') showLogin('Aucune donnée publiée pour l\'instant. Lance le workflow « Mise à jour des données » (voir le guide) ou essaie la démo.');
    else if (e.name === 'OperationError') { localStorage.removeItem(PW_KEY); showLogin('Mot de passe incorrect.'); }
    else showLogin('Impossible de charger les données (' + esc(e.message) + ').');
    return false;
  }
}

function setData(data, keepScroll = false) {
  const y = scrollY;
  state.data = data;
  state.a = analyze(data);
  $('#login').hidden = true;
  $('#app').hidden = false;
  render();
  if (keepScroll) scrollTo(0, y);
}

function showLogin(msg = '') {
  $('#app').hidden = true;
  $('#login').hidden = false;
  $('#login-msg').innerHTML = msg;
  const form = $('#login-form');
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const pw = $('#pw').value;
    if (!pw) return;
    state.password = pw;
    $('#login-msg').textContent = 'Déchiffrement…';
    const ok = await reload();
    if (ok && $('#remember').checked) localStorage.setItem(PW_KEY, pw);
  };
  $('#demo-btn').onclick = startDemo;
}

// ---------- Rendu ----------
function render() {
  const { data, a } = state;
  if (!data) return;
  document.title = `${data.clan.name} · Tableau de bord`;
  $('#clan-name').textContent = data.clan.name;
  const age = daysSince(data.generatedAt);
  $('#updated').innerHTML = `${data.source === 'demo' ? '<span class="pill warn">MODE DÉMO</span> ' : ''}Màj ${ago(age)}`;
  if (data.source !== 'demo' && age > 2 / 24) $('#updated').innerHTML += ' <span class="pill warn" title="Les données devraient se mettre à jour toutes les 15 min">en retard</span>';
  document.querySelectorAll('nav a').forEach((l) => l.classList.toggle('active', l.getAttribute('href') === '#' + state.view));
  $('#logout').textContent = data.source === 'demo' ? 'Quitter la démo' : 'Déconnexion';
  $('#logout').onclick = () => { localStorage.removeItem(PW_KEY); state = { ...state, data: null, password: null }; history.replaceState(null, '', location.pathname); showLogin(); };
  $('#refresh').onclick = () => (data.source === 'demo' ? startDemo() : reload());
  const views = { aujourdhui: viewToday, membres: viewMembers, guerre: viewWar, decisions: viewDecisions, clan: viewClan, recrutement: viewRecruit };
  const main = $('#main');
  main.innerHTML = '';
  views[state.view](main, a, data);
  window.scrollTo({ top: 0 });
}

const badge = (p) => `<span class="badge b-${p.badge.id}" title="${esc(p.badge.label)}">${p.badge.icon} ${esc(p.badge.label)}</span>`;
const scoreBar = (s) => `<span class="score"><span class="score-n">${s}</span><span class="score-bar"><i style="width:${s}%"></i></span></span>`;
const ring = (p, size = 44) => `<span class="ring r-${p.badge.id}" style="--v:${p.score};--s:${size}px" title="Score d'impact ${p.score}/100"><b>${p.score}</b></span>`;
const avatar = (p) => `<span class="av a-${p.badge.id}">${esc([...p.name.trim()][0] || '?').toUpperCase()}</span>`;
const playerLink = (p) => `<a href="#" class="plink" data-tag="${esc(p.tag)}">${esc(p.name)}</a>`;
const copyBtn = (target, label = '📋 Copier') => `<button class="btn copy" data-copy="${target}" data-label="${label}">${label}</button>`;

function wirePlayerLinks(root) {
  root.querySelectorAll('.plink, [data-open]').forEach((l) => l.addEventListener('click', (e) => { e.preventDefault(); openPlayer(l.dataset.tag || l.dataset.open); }));
  root.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const src = $(b.dataset.copy);
    const txt = src.value ?? src.textContent;
    try { await navigator.clipboard.writeText(txt); } catch { src.select?.(); document.execCommand('copy'); }
    b.textContent = '✔ Copié !';
    b.classList.add('done');
    setTimeout(() => { b.textContent = b.dataset.label || '📋 Copier'; b.classList.remove('done'); }, 2000);
  }));
  root.querySelectorAll('details.reveal').forEach((d) => d.addEventListener('toggle', () => d.querySelector('textarea')?.focus()));
}

function countdown(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
}

// ===== 1. Aujourd'hui =====
function viewToday(main, a, data) {
  const { rd } = a;
  const f = a.forecast;
  const cap = Math.min(50, data.members.length) * 4;
  const resetIn = nextReset(Date.now()) - Date.now();
  const resetLocal = new Date(nextReset(Date.now())).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const tasks = [];
  if (rd.isWar && a.warToday.length) tasks.push({ icon: '⚔️', tone: 'warning', html: `<b>${a.warToday.reduce((s, x) => s + x.left, 0)} decks</b> pas encore joués aujourd'hui`, href: '#rappel' });
  if (a.kick.length) tasks.push({ icon: '🚪', tone: 'critical', html: `<b>${a.kick.length} joueur${a.kick.length > 1 ? 's' : ''} à remplacer</b>`, href: '#decisions' });
  if (a.promote.length) tasks.push({ icon: '⬆️', tone: 'good', html: `<b>${a.promote.length} promotion${a.promote.length > 1 ? 's' : ''}</b> méritée${a.promote.length > 1 ? 's' : ''}`, href: '#decisions' });
  if (a.demote.length) tasks.push({ icon: '⬇️', tone: 'serious', html: `<b>${a.demote.length} gradé${a.demote.length > 1 ? 's' : ''}</b> qui ne montre${a.demote.length > 1 ? 'nt' : ''} pas l'exemple`, href: '#decisions' });
  if (a.mvp.length) tasks.push({ icon: '🏆', tone: 'gold', html: `Féliciter les <b>MVP</b> de la semaine`, href: '#mvp' });

  const ourF = f?.ours;
  const g = a.goal;
  const four = a.warToday.filter((x) => x.left === 4);
  const some = a.warToday.filter((x) => x.left < 4);
  const chip = (x) => `<button class="chip" data-open="${esc(x.player.tag)}">${avatar(x.player)}<span>${esc(x.player.name)}</span>${x.left < 4 ? `<b>${x.left}</b>` : ''}</button>`;

  main.innerHTML = `
    <section class="hero ${rd.isWar ? 'war' : 'training'}">
      <div class="hero-top">
        <div>
          <div class="eyebrow">${rd.isWar ? (rd.isColosseum ? '🏟️ Colisée' : '⚔️ Guerre de clans') : '🛠️ Entraînement'}</div>
          <h1>${rd.isWar ? `Jour ${rd.warDayNum} <span>/ 4</span>` : 'La guerre reprend jeudi'}</h1>
          ${rd.isWar ? `<div class="hero-sub">Fin de la journée dans <b>≈ ${countdown(resetIn)}</b> <span class="muted">(vers ${resetLocal})</span></div>` : `<div class="hero-sub">Profitez-en pour faire le ménage et recruter.</div>`}
        </div>
        ${ourF ? `<a class="hero-rank" href="#guerre"><span>Prévision</span><b>${ourF.projectedRank}<sup>${ourF.projectedRank === 1 ? 'er' : 'e'}</sup></b><span>sur ${f.rows.length}</span></a>` : ''}
      </div>
      ${rd.isWar ? `
      <div class="meter"><i style="width:${Math.round((a.decksToday / cap) * 100)}%"></i></div>
      <div class="meter-l"><span><b>${a.decksToday}</b> / ${cap} decks joués aujourd'hui</span><b>${pct(a.decksToday / cap)}</b></div>` : ''}
    </section>

    <section class="tasks">
      ${tasks.map((t) => `<a class="task t-${t.tone}" href="${t.href}"><span class="task-i">${t.icon}</span><span>${t.html}</span><span class="chev">›</span></a>`).join('') || '<div class="task t-good"><span class="task-i">✨</span><span>Rien à faire, le clan tourne tout seul.</span></div>'}
    </section>

    ${rd.isWar ? `
    <section class="card" id="rappel">
      <div class="card-h"><h3>Qui doit encore jouer ?</h3><span class="muted small">${a.warToday.length} joueur${a.warToday.length > 1 ? 's' : ''}</span></div>
      ${a.warToday.length ? `
        ${four.length ? `<div class="group-l">😴 Pas encore joué <span class="pill p-critical">${four.length}</span></div><div class="chips">${four.map(chip).join('')}</div>` : ''}
        ${some.length ? `<div class="group-l">⏳ Ont commencé <span class="pill p-warning">${some.length}</span> <span class="muted small">(decks restants)</span></div><div class="chips">${some.map(chip).join('')}</div>` : ''}
      ` : '<p class="big-ok">🎉 Tout le monde a joué ses 4 decks !</p>'}
      <textarea id="reminder" class="sr">${esc(buildReminder(a))}</textarea>
      <div class="cta-row">${copyBtn('#reminder', '📣 Copier le rappel pour le chat')}<details class="reveal"><summary>Voir le message</summary><textarea readonly rows="7">${esc(buildReminder(a))}</textarea></details></div>
    </section>` : `
    <section class="card" id="rappel">
      <div class="card-h"><h3>📣 Message du jour</h3></div>
      <textarea id="reminder" rows="6">${esc(buildReminder(a))}</textarea>
      ${copyBtn('#reminder')}
    </section>`}

    <section class="grid2">
      <a class="card goal" href="#clan">
        <div class="card-h"><h3>🏆 Objectif Légendaire</h3><span class="muted small">${nf(g.current)} / ${nf(g.target)}</span></div>
        <div class="meter gold"><i style="width:${Math.round(g.progress * 100)}%"></i></div>
        <p class="small">${g.left === 0 ? '🎉 Atteint !' : g.weeks && g.weeks <= 52 ? `Au rythme actuel (${g.perWeek > 0 ? '+' : ''}${Math.round(g.perWeek)}/sem.) : <b>≈ ${g.weeks} semaines</b>.` : `Rythme actuel : <b>${g.perWeek == null ? '–' : (g.perWeek > 0 ? '+' : '') + Math.round(g.perWeek)}/semaine</b>. Il faut finir plus souvent dans le haut de la course pour accélérer.`}</p>
      </a>
      <div class="card">
        <div class="card-h"><h3>👥 Le clan</h3><span class="muted small">${data.members.length}/50</span></div>
        <div class="badgebar">${RULES.badges.map((b) => `<span class="seg s-${b.id}" style="flex:${a.counts[b.id] || 0.0001}" title="${b.label} : ${a.counts[b.id]}"></span>`).join('')}</div>
        <div class="legend">${RULES.badges.map((b) => `<a href="#membres" data-filter="${b.id}">${b.icon} <b>${a.counts[b.id]}</b> ${b.label}</a>`).join('')}</div>
      </div>
    </section>

    ${a.mvp.length ? `
    <section class="card mvp" id="mvp">
      <div class="card-h"><h3>🏆 MVP de la semaine dernière</h3><span class="muted small">${a.lastWeek ? shortDate(a.lastWeek.createdDate) : ''}</span></div>
      <div class="podium">${[1, 0, 2].filter((i) => a.mvp[i]).map((i) => { const m = a.mvp[i]; return `<button class="step st-${i + 1}" data-open="${esc(m.tag)}"><span class="medal">${['🥇', '🥈', '🥉'][i]}</span><b>${esc(m.name)}</b><span>${nf(m.fame)} fame</span><span class="muted small">${m.decksUsed}/16 decks</span><i></i></button>`; }).join('')}</div>
      ${a.improvers.length ? `<p class="small">📈 Plus gros progrès : ${a.improvers.map((x) => `${playerLink(x.player)} <span class="good">+${Math.round(x.delta)} decks</span>`).join(' · ')}</p>` : ''}
      <textarea id="bravo" class="sr">${esc(bravoMessage(a))}</textarea>
      ${copyBtn('#bravo', '🎉 Copier le message de félicitations')}
    </section>` : ''}
  `;
  main.querySelectorAll('[data-filter]').forEach((l) => l.addEventListener('click', () => { state.filter = l.dataset.filter; }));
  wirePlayerLinks(main);
}

function bravoMessage(a) {
  const medals = ['🥇', '🥈', '🥉'];
  const lines = a.mvp.map((m, i) => `${medals[i]} ${m.name} : ${nf(m.fame)} fame`);
  let txt = `🏆 MVP DE LA GUERRE 🏆\n${lines.join('\n')}`;
  if (a.improvers.length) txt += `\n📈 Gros progrès : ${a.improvers.map((x) => x.player.name).join(', ')}`;
  if (a.perfect.length) txt += `\n✅ 16/16 decks : ${a.perfect.slice(0, 25).join(', ')}${a.perfect.length > 25 ? '…' : ''}`;
  return txt + `\nMerci à tous, on lâche rien cette semaine ⚔️🔥`;
}

function buildReminder(a) {
  const { rd } = a;
  if (rd.isWar) {
    if (!a.warToday.length) return `🎉 Bravo à tous, 100 % des decks joués aujourd'hui ! On continue comme ça demain ⚔️`;
    const lines = a.warToday.map((x) => `• ${x.player.name} : ${x.left} deck${x.left > 1 ? 's' : ''}`);
    const f = a.forecast?.ours;
    const race = f ? `\nOn est partis pour finir ${f.projectedRank}${f.projectedRank === 1 ? 'ers' : 'es'} de la course${a.forecast.gap ? `, il nous manque ~${a.forecast.gap.decks} decks pour passer devant ${a.forecast.gap.name}` : ''} !` : '';
    return `⚔️ RAPPEL GUERRE (jour ${rd.warDayNum}/4) ⚔️\nIl reste des decks à jouer aujourd'hui :\n${lines.join('\n')}${race}\nMerci de jouer vos 4 decks avant la fin de la journée 💪 (règle du clan : 12 decks minimum par semaine)`;
  }
  const late = a.players.filter((p) => p.lastWeek != null && p.lastWeek < RULES.okDecks && p.role !== 'leader');
  return `🛠️ Entraînement en cours, la guerre reprend jeudi !\nRappel des règles : 4 decks par jour de guerre (minimum 12 sur la semaine), 2 semaines ratées = exclusion, 7 jours sans connexion = exclusion.${late.length ? `\nLa semaine dernière, en dessous du minimum : ${late.map((p) => `${p.name} (${p.lastWeek}/16)`).join(', ')}. On compte sur vous cette semaine 🙏` : '\nSemaine dernière : tout le monde a respecté le minimum, merci ! 🔥'}`;
}

// ===== 2. Membres =====
function viewMembers(main, a) {
  const filters = [
    ['all', 'Tous'], ...RULES.badges.map((b) => [b.id, `${b.icon} ${b.label}`]), ['new', '🆕 Nouveaux'], ['staff', '⭐ Gradés'],
  ];
  const count = (id) => (id === 'all' ? a.players.length : id === 'new' ? a.players.filter((p) => p.isNew).length : id === 'staff' ? a.players.filter((p) => p.role !== 'member').length : a.counts[id]);
  main.innerHTML = `
    <section class="card sticky-tools">
      <div class="toolbar">
        <input id="q" type="search" placeholder="🔎 Rechercher un joueur…" value="${esc(state.q)}">
        <select id="sort" aria-label="Trier">
          <option value="score">Tri : score</option>
          <option value="decks">Tri : decks / semaine</option>
          <option value="seen">Tri : dernière connexion</option>
          <option value="donations">Tri : dons</option>
          <option value="trophies">Tri : trophées</option>
          <option value="role">Tri : grade</option>
        </select>
      </div>
      <div class="fchips">${filters.map(([id, l]) => `<button class="fchip ${state.filter === id ? 'on' : ''}" data-f="${id}">${l} <span>${count(id)}</span></button>`).join('')}</div>
    </section>
    <section class="plist" id="rows"></section>
    <p class="muted small center">Score d'impact = guerre 60 % · activité 15 % · dons 15 % · progression 10 %. Touchez un joueur pour sa fiche.</p>`;
  $('#sort').value = state.sort;
  const draw = () => {
    const q = state.q.toLowerCase();
    let list = a.players.filter((p) => (!q || p.name.toLowerCase().includes(q)) && (state.filter === 'all' || (state.filter === 'new' ? p.isNew : state.filter === 'staff' ? p.role !== 'member' : p.badge.id === state.filter)));
    const key = {
      score: (p) => -p.score, decks: (p) => -(p.avgDecks ?? -1), seen: (p) => p.seenDays, donations: (p) => -p.donations, trophies: (p) => -p.trophies,
      role: (p) => -({ leader: 3, coLeader: 2, elder: 1, member: 0 }[p.role] * 1000 + p.score),
    }[state.sort];
    list = list.slice().sort((x, y) => key(x) - key(y));
    $('#rows').innerHTML = list.map((p) => `
      <button class="prow ${p.ghost ? 'ghost' : ''}" data-open="${esc(p.tag)}">
        ${ring(p)}
        <span class="pmain">
          <span class="pname">${esc(p.name)} ${p.role !== 'member' ? `<span class="role r-${p.role}">${ROLE_LABEL[p.role]}</span>` : ''}${p.isNew ? ' <span class="role">🆕</span>' : ''}</span>
          <span class="pmeta">${p.verdict.icon} ${esc(p.verdict.title)} · <span class="${p.seenDays > RULES.ghostDays ? 'bad' : p.seenDays > 3 ? 'warn' : ''}">vu ${ago(p.seenDays)}</span></span>
        </span>
        <span class="pdecks" title="Decks de guerre des dernières semaines (la plus récente à gauche)">
          ${p.recentDecks.length ? p.recentDecks.map((d) => `<i class="dk ${d >= RULES.okDecks ? 'ok' : d >= RULES.missedBelow ? 'mid' : 'ko'}">${d}</i>`).join('') : '<i class="dk na">–</i>'}
          ${a.rd.isWar && p.current ? `<span class="today">auj. ${p.current.decksUsedToday}/4</span>` : ''}
        </span>
        <span class="pstats hide-s"><b>${nf(p.donations)}</b><span>dons</span></span>
        <span class="pstats hide-s"><b>${nf(p.trophies)}</b><span>trophées</span></span>
      </button>`).join('') || '<p class="muted center">Aucun joueur.</p>';
    wirePlayerLinks($('#rows'));
  };
  $('#q').oninput = (e) => { state.q = e.target.value; draw(); };
  $('#sort').onchange = (e) => { state.sort = e.target.value; draw(); };
  main.querySelectorAll('.fchip').forEach((b) => b.addEventListener('click', () => {
    state.filter = b.dataset.f;
    main.querySelectorAll('.fchip').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  }));
  draw();
}

// ===== 3. Guerre =====
function viewWar(main, a, data) {
  const f = a.forecast;
  const rd = a.rd;
  const byDecks = a.players.slice().sort((x, y) => (x.current?.decksUsed ?? 0) - (y.current?.decksUsed ?? 0));
  const maxSoFar = rd.isWar ? rd.warDayNum * 4 : 0;
  main.innerHTML = `
    ${f ? `<section class="card">
      <h3>🚤 Course de bateaux : prévision ${rd.isWar ? `(jour ${rd.warDayNum}/4)` : ''}</h3>
      <p class="muted small">Projection au rythme actuel de chaque clan (decks/jour × fame/deck). Fiabilité : ${f.confidence}.</p>
      ${river(f)}
      <details class="reveal"><summary>Détail par clan (decks, fame/deck…)</summary><div class="table-wrap"><table>
        <thead><tr><th>Prév.</th><th>Clan</th><th>Fame</th><th>Prévu</th><th class="hide-s">Decks auj.</th><th class="hide-s">Decks/jour</th><th class="hide-s">Fame/deck</th><th class="hide-s">Joueurs</th></tr></thead>
        <tbody>${f.rows.map((r) => `<tr class="${r.ours ? 'ours' : ''}">
          <td><b>${r.projectedRank}</b></td><td>${esc(r.name)}${r.finished ? ' 🏁' : ''}</td><td>${nf(r.fame)}</td>
          <td>${f.finishLine && r.projected >= f.finishLine ? '🏁 arrivée' : nf(r.projected)}</td>
          <td class="hide-s">${nf(r.decksToday)}</td><td class="hide-s">${nf(r.perDay)}</td><td class="hide-s">${nf(r.fpd)}</td><td class="hide-s">${r.participants}</td></tr>`).join('')}</tbody>
      </table></div></details>
      ${f.gap ? `<p class="callout">💡 Pour passer devant <b>${esc(f.gap.name)}</b>, il faut environ <b>${nf(f.gap.decks)} decks de plus</b> que notre rythme actuel d'ici la fin de la semaine.</p>` : f.ours?.projectedRank === 1 ? '<p class="callout good">🏆 On est en tête des prévisions, il suffit de garder le rythme.</p>' : ''}
    </section>` : ''}
    ${rd.isWar ? `<section class="card">
      <h3>Decks de la semaine en cours <span class="muted">(max ${maxSoFar} à ce jour)</span></h3>
      <div class="chart-box" id="c-week"></div>
      <p class="muted small">Du moins actif au plus actif. Vert : au rythme de 12/16 ou plus · orange : en retard · rouge : très en retard. Ligne : rythme minimum.</p>
    </section>` : ''}
    <section class="card">
      <h3>Dernières semaines de guerre</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Semaine</th><th>Rang</th><th>Fame</th><th>Participation</th><th class="hide-s">Joueurs actifs</th><th>Trophées</th></tr></thead>
        <tbody>${a.weeks.slice(0, 10).map((w) => `<tr><td>${shortDate(w.createdDate)}</td><td>${w.rank ?? '–'}<sup>${w.rank === 1 ? 'er' : 'e'}</sup></td><td>${nf(w.fame)}</td>
          <td class="${w.participation >= 0.85 ? 'good' : w.participation < 0.7 ? 'bad' : ''}">${pct(w.participation)}</td><td class="hide-s">${w.activePlayers}</td><td>${w.trophyChange >= 0 ? '+' : ''}${w.trophyChange}</td></tr>`).join('')}</tbody>
      </table></div>
    </section>
    <section class="card">
      <h3>Adversaires des dernières courses</h3>
      <div class="table-wrap"><table>
        <thead><tr><th>Clan</th><th>Croisé</th><th>Devant nous</th><th>Fame moy.</th></tr></thead>
        <tbody>${opponents(a).map((o) => `<tr><td>${esc(o.name)}</td><td>${o.n}×</td><td>${o.ahead}×</td><td>${nf(o.avgFame)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Pas encore d\'historique.</td></tr>'}</tbody>
      </table></div>
    </section>`;
  if (rd.isWar) {
    barChart($('#c-week'), byDecks.map((p) => {
      const d = p.current?.decksUsed ?? 0;
      const tone = d >= maxSoFar * 0.75 ? 'good' : d >= maxSoFar * 0.5 ? 'warning' : 'critical';
      return { x: '', y: d, tone, tip: `<b>${esc(p.name)}</b><br>${d} decks cette semaine · ${p.current?.decksUsedToday ?? 0}/4 aujourd'hui` };
    }), { max: Math.max(4, maxSoFar), height: 170, refLine: maxSoFar * 0.75 });
  }
}

function river(f) {
  const max = Math.max(...f.rows.map((r) => Math.max(r.projected, r.fame)), 1);
  return `<div class="river">${f.rows.map((r) => {
    const now = (r.fame / max) * 100, proj = (Math.max(r.projected, r.fame) / max) * 100;
    return `<div class="lane ${r.ours ? 'ours' : ''}">
      <div class="lane-l"><b>${r.projectedRank}</b> ${esc(r.name)}</div>
      <div class="water"><i class="proj" style="width:${proj}%"></i><i class="done" style="width:${now}%"></i><span class="boat" style="left:${now}%">${r.ours ? '🚢' : '⛵'}</span></div>
      <div class="lane-v">${nf(r.fame)} <span class="muted">→ ${nf(r.projected)}</span></div>
    </div>`; }).join('')}<div class="river-leg"><span><i class="done"></i> fame actuelle</span><span><i class="proj"></i> projection fin de semaine</span></div></div>`;
}

function opponents(a) {
  const map = new Map();
  for (const w of a.weeks) {
    for (const s of w.standings) {
      if (s.clan.tag === state.data.clan.tag) continue;
      const o = map.get(s.clan.tag) || { name: s.clan.name, n: 0, ahead: 0, fame: 0 };
      o.n++; o.fame += s.clan.fame; if (w.rank && s.rank < w.rank) o.ahead++;
      o.name = s.clan.name;
      map.set(s.clan.tag, o);
    }
  }
  return [...map.values()].map((o) => ({ ...o, avgFame: o.fame / o.n })).sort((x, y) => y.ahead - x.ahead || y.n - x.n).slice(0, 15);
}

// ===== 4. Décisions =====
function viewDecisions(main, a) {
  const item = (p, text, extra = '') => `<button class="decision" data-open="${esc(p.tag)}">${avatar(p)}<span class="grow"><span class="pname">${esc(p.name)} <span class="role r-${p.role}">${ROLE_LABEL[p.role]}</span>${extra}</span><span class="why">${text}</span></span>${ring(p, 38)}</button>`;
  main.innerHTML = `
    <section class="card">
      <h3>🚪 À exclure (${a.kick.length})</h3>
      <p class="muted small">Règles : plus de ${RULES.ghostDays} jours sans connexion, ou ${RULES.missedWeeksToKick} semaines d'affilée à moins de ${RULES.missedBelow} decks. Classés du plus urgent au moins urgent.</p>
      ${a.kick.length > 10 ? `<p class="callout">💡 ${a.kick.length} joueurs d'un coup, c'est beaucoup. Exclure par vagues de 5 à 10 (en commençant par le haut de la liste) tout en recrutant en parallèle, pour ne jamais descendre sous ~40 membres.</p>` : ''}
      ${a.kick.map((k) => item(k.player, k.reasons.map(esc).join(' · '), ``)).join('') || '<p>Personne. 👏</p>'}
    </section>
    <section class="card">
      <h3>⚠️ À surveiller (${a.watch.length})</h3>
      <p class="muted small">Pas encore exclus : 1 semaine ratée, sous le minimum de ${RULES.okDecks} decks, ou peu connectés.</p>
      ${a.watch.map((p) => item(p, [p.lastWeek != null ? `dernière semaine ${p.lastWeek}/16 decks` : '', p.seenDays > 4 ? `vu ${ago(p.seenDays)}` : ''].filter(Boolean).join(' · '))).join('') || '<p>Personne.</p>'}
    </section>
    <section class="card">
      <h3>⬆️ Promotions conseillées (${a.promote.length})</h3>
      <p class="muted small">Les 5 meilleurs candidats aîné (score ≥ 70 et 12+ decks les 2 dernières semaines) et 2 co-chefs max (score ≥ 85, 14+ decks 4 semaines de suite, connecté tous les jours).</p>
      ${a.promote.map((x) => item(x.player, esc(x.why), ` <span class="arrow">→ ${ROLE_LABEL[x.to]}</span>`)).join('') || '<p>Aucune pour le moment.</p>'}
    </section>
    <section class="card">
      <h3>⬇️ Rétrogradations à envisager (${a.demote.length})</h3>
      ${a.demote.map((x) => item(x.player, esc(x.why), ` <span class="arrow">→ ${ROLE_LABEL[x.to]}</span>`)).join('') || '<p>Aucune.</p>'}
    </section>
    <section class="card">
      <h3>💬 Message d'avertissement</h3>
      <textarea id="warnmsg" rows="5">${esc(warnMessage(a))}</textarea>
      <button class="btn" data-copy="#warnmsg">📋 Copier</button>
    </section>`;
  wirePlayerLinks(main);
}

function warnMessage(a) {
  if (!a.watch.length && !a.kick.length) return 'Merci à tous, aucun avertissement cette semaine ! 🔥';
  const names = [...a.kick.map((k) => k.player.name), ...a.watch.map((p) => p.name)];
  return `⚠️ Petit point du clan : ${names.join(', ')}, vous êtes en dessous des règles (12 decks de guerre par semaine minimum, connexion au moins tous les 7 jours). Sans amélioration la semaine prochaine, on devra libérer votre place pour des joueurs actifs. Merci de votre compréhension 🙏`;
}

// ===== 5. Évolution du clan =====
function viewClan(main, a, data) {
  const h = data.history?.clan || [];
  const goal = 3000;
  const wt = data.clan.clanWarTrophies;
  main.innerHTML = `
    <section class="kpis">
      <div class="kpi"><div class="kpi-v">${nf(data.clan.clanScore)}</div><div class="kpi-l">Trophées du clan</div></div>
      <div class="kpi"><div class="kpi-v">${nf(wt)}</div><div class="kpi-l">Trophées de guerre</div><div class="kpi-s">${wt >= goal ? '🏆 Légendaire atteint !' : `encore ${nf(goal - wt)} pour Légendaire`}</div></div>
      <div class="kpi"><div class="kpi-v">${pct(a.avgParticipation4)}</div><div class="kpi-l">Participation 4 sem.</div><div class="kpi-s">objectif 85 %</div></div>
      <div class="kpi"><div class="kpi-v">${data.members.length}</div><div class="kpi-l">Membres</div></div>
    </section>
    <section class="card goal">
      <div class="card-h"><h3>🏆 Objectif ligue Légendaire</h3><span class="muted small">${nf(a.goal.current)} / ${nf(a.goal.target)}</span></div>
      <div class="meter gold"><i style="width:${Math.round(a.goal.progress * 100)}%"></i></div>
      <p class="small">Rythme des 6 dernières courses : <b>${a.goal.perWeek == null ? '–' : (a.goal.perWeek > 0 ? '+' : '') + Math.round(a.goal.perWeek)} trophées/semaine</b>. Pour y être dans 3 mois, il faudrait <b>+${nf(Math.ceil(a.goal.left / 13))}/semaine</b>. Le levier n°1 : la participation (actuellement ${pct(a.avgParticipation4)}).</p>
    </section>
    <section class="card"><h3>Trophées de guerre</h3><div class="chart-box" id="c-wt"></div></section>
    <section class="card"><h3>Fame par semaine de guerre</h3><div class="chart-box" id="c-fame"></div></section>
    <section class="card"><h3>Participation aux guerres</h3><div class="chart-box" id="c-part"></div><p class="muted small">Ligne : objectif 85 %.</p></section>
    <section class="card"><h3>Trophées du clan</h3><div class="chart-box" id="c-score"></div></section>
    <section class="card"><h3>Effectif</h3><div class="chart-box" id="c-mem"></div></section>
    <section class="card"><h3>Arrivées et départs récents</h3>${movements(data)}</section>`;
  const d = (x) => shortDate(x + 'T12:00:00Z');
  lineChart($('#c-wt'), h.map((x) => ({ x: d(x.d), y: x.clanWarTrophies })), { label: 'trophées de guerre' });
  const wk = a.weeks.slice(0, 15).reverse();
  barChart($('#c-fame'), wk.map((w) => ({ x: shortDate(w.createdDate), y: w.fame, tip: `<b>${nf(w.fame)} fame</b><br>${shortDate(w.createdDate)} · ${w.rank}${w.rank === 1 ? 'er' : 'e'}` })), {});
  barChart($('#c-part'), wk.map((w) => ({ x: shortDate(w.createdDate), y: Math.round(w.participation * 100), tone: w.participation >= 0.85 ? 'good' : w.participation >= 0.7 ? 'warning' : 'critical' })), { max: 100, refLine: 85, unit: ' %', label: 'participation' });
  lineChart($('#c-score'), h.map((x) => ({ x: d(x.d), y: x.clanScore })), { label: 'trophées du clan' });
  lineChart($('#c-mem'), h.map((x) => ({ x: d(x.d), y: x.members })), { label: 'membres' });
}

function movements(data) {
  const r = Object.entries(data.history?.roster || {});
  const ev = [];
  for (const [tag, x] of r) {
    if (x.firstSeen) ev.push({ t: x.firstSeen, txt: `🟢 ${esc(x.name)} est arrivé` });
    if (x.left) ev.push({ t: x.left, txt: `🔴 ${esc(x.name)} est parti` });
  }
  ev.sort((a, b) => (a.t < b.t ? 1 : -1));
  const recent = ev.filter((e) => daysSince(e.t) < 30).slice(0, 20);
  return recent.length ? `<ul class="plain">${recent.map((e) => `<li>${e.txt} <span class="muted small">${shortDate(e.t)}</span></li>`).join('')}</ul>` : '<p class="muted">Rien sur les 30 derniers jours (le suivi démarre à la première mise à jour).</p>';
}

// ===== 6. Recrutement =====
function viewRecruit(main, a, data) {
  const r = recruitmentProfile(a.players, data.clan);
  const free = 50 - data.members.length + a.kick.length;
  const ad = `🔥 ${data.clan.name} (${data.clan.tag}) recrute ! 🔥\nClan actif ${data.clan.location ? 'FR ' : ''}en progression, ${nf(data.clan.clanWarTrophies)} trophées de guerre, objectif ligue Légendaire.\n✅ ${nf(r.minTrophies)}+ trophées · niveau ${r.minLevel}+\n⚔️ 4 decks par jour de guerre (12 minimum par semaine)\n🎁 Dons réguliers · ambiance sympa · promotions au mérite\nRejoins-nous !`;
  main.innerHTML = `
    <section class="card">
      <h3>🎯 Profil type à chercher</h3>
      <p class="muted small">Calculé à partir de vos ${r.sample} joueurs 🔥 Piliers et ✅ Solides.</p>
      <div class="kpis">
        <div class="kpi"><div class="kpi-v">${nf(r.minTrophies)}+</div><div class="kpi-l">Trophées minimum conseillés</div><div class="kpi-s">médiane des bons joueurs : ${nf(r.medianTrophies)}</div></div>
        <div class="kpi"><div class="kpi-v">${r.minLevel}+</div><div class="kpi-l">Niveau du roi</div><div class="kpi-s">médiane : ${r.medianLevel}</div></div>
        <div class="kpi"><div class="kpi-v">${r.avgDecks ? r.avgDecks.toFixed(1) : '–'}</div><div class="kpi-l">Decks/semaine de vos bons joueurs</div><div class="kpi-s">ce qu'on attend d'un nouveau</div></div>
        <div class="kpi ${free > 0 ? 'good' : ''}"><div class="kpi-v">${free}</div><div class="kpi-l">Places à libérer / pourvoir</div><div class="kpi-s">${50 - data.members.length} libres + ${a.kick.length} à exclure</div></div>
      </div>
      ${r.currentRequired != null && r.currentRequired < r.minTrophies - 300 ? `<p class="callout">💡 Votre seuil d'entrée actuel est de ${nf(r.currentRequired)} trophées. Le monter vers ${nf(r.minTrophies)} filtrerait les joueurs trop faibles pour la guerre.</p>` : ''}
    </section>
    <section class="card">
      <h3>📢 Annonce de recrutement</h3>
      <textarea id="ad" rows="8">${esc(ad)}</textarea>
      <button class="btn" data-copy="#ad">📋 Copier</button>
      <p class="muted small">À poster dans le chat global, sur RoyaleAPI (recrutement) ou sur Discord / Reddit.</p>
    </section>
    <section class="card">
      <h3>✅ Checklist avant d'accepter</h3>
      <ul class="plain">
        <li>Regarder son profil : a-t-il fait ses decks de guerre dans son ancien clan ? (RoyaleAPI → onglet River Race)</li>
        <li>Niveau des cartes cohérent avec ses trophées (pas un compte rush)</li>
        <li>Lui envoyer les règles dès l'arrivée : 4 decks/jour de guerre, minimum 12/semaine</li>
        <li>Il apparaîtra 🆕 ici et sera jugé dès sa première semaine complète</li>
      </ul>
    </section>`;
  wirePlayerLinks(main);
}

// ===== Fiche joueur =====
function openPlayer(tag) {
  const p = state.a.players.find((x) => x.tag === tag);
  if (!p) return;
  const dlg = $('#player');
  const parts = [['Guerre', p.parts.war, '60 %'], ['Activité', p.parts.activity, '15 %'], ['Dons', p.parts.donations, '15 %'], ['Progression', p.parts.progression, '10 %']];
  const warDays = Object.values(state.data.history?.warDays || {}).sort((a, b) => (a.firstSeen < b.firstSeen ? -1 : 1)).slice(-12);
  $('#player-body').innerHTML = `
    <div class="p-head">
      ${avatar(p)}<div class="grow"><h2>${esc(p.name)}</h2><div class="muted">${esc(p.tag)} · ${ROLE_LABEL[p.role]} · niveau ${p.expLevel} · ${nf(p.trophies)} 🏆</div></div>
      <div class="p-score">${ring(p, 56)}</div>
    </div>
    <div class="verdict v-${p.verdict.tone}"><div class="v-h">${p.verdict.icon} <b>${esc(p.verdict.title)}</b></div><div>${esc(p.verdict.text)}</div>
      <textarea id="pmsg" class="sr">${esc(p.verdict.msg)}</textarea>
      <details class="reveal"><summary>Message privé à lui envoyer</summary><textarea readonly rows="4">${esc(p.verdict.msg)}</textarea></details>
      ${copyBtn('#pmsg', '💬 Copier le message')}
    </div>
    <div class="parts">${parts.map(([l, v, w]) => `<div><span>${l} <span class="muted small">${w}</span></span><span class="score-bar"><i style="width:${Math.round(v * 100)}%"></i></span><span class="small">${Math.round(v * 100)}</span></div>`).join('')}</div>
    <ul class="plain facts">
      <li>Dernière connexion : <b>${ago(p.seenDays)}</b></li>
      <li>Decks moyens : <b>${p.avgDecks != null ? p.avgDecks.toFixed(1) + '/16' : '–'}</b> sur ${p.recentDecks.length} semaine(s) ${p.consecMissed ? `· <span class="bad">${p.consecMissed} semaine(s) ratée(s) d'affilée</span>` : ''}</li>
      <li>Efficacité : <b>${p.fpd ? nf(p.fpd) : '–'} fame/deck</b> ${p.fpdRatio ? `(${p.fpdRatio >= 1 ? '+' : ''}${Math.round((p.fpdRatio - 1) * 100)} % vs médiane du clan)` : ''}</li>
      <li>Dons cette semaine : <b>${nf(p.donations)}</b> (reçus ${nf(p.donationsReceived)})</li>
      ${p.current ? `<li>Semaine en cours : <b>${p.current.decksUsed} decks</b>, ${nf(p.current.fame)} fame${state.a.rd.isWar ? ` · aujourd'hui ${p.current.decksUsedToday}/4` : ''}</li>` : ''}
      <li><a href="https://royaleapi.com/player/${encodeURIComponent(p.tag.replace('#', ''))}" target="_blank" rel="noopener">Voir sur RoyaleAPI ↗</a></li>
    </ul>
    <h3>Decks par semaine de guerre</h3><div class="chart-box" id="pc-decks"></div>
    ${warDays.length ? `<h3>Decks par jour de guerre</h3><div class="daydots">${warDays.map((d) => { const n = d.decks[p.tag]; return `<span class="dd ${n == null ? 'na' : n >= 4 ? 'ok' : n > 0 ? 'mid' : 'ko'}" title="${shortDate(d.firstSeen)} : ${n ?? '–'}/4">${n ?? '–'}</span>`; }).join('')}</div>` : ''}
    <h3>Trophées</h3><div class="chart-box" id="pc-troph"></div>`;
  dlg.showModal();
  wirePlayerLinks($('#player-body'));
  const wk = p.weekHistory.slice(0, 12).reverse();
  barChart($('#pc-decks'), wk.map((w) => ({ x: shortDate(w.date), y: w.p?.decksUsed ?? 0, tone: !w.p ? '' : w.p.decksUsed >= RULES.okDecks ? 'good' : w.p.decksUsed >= RULES.missedBelow ? 'warning' : 'critical', tip: w.p ? `<b>${w.p.decksUsed}/16 decks</b> · ${nf(w.p.fame)} fame<br>${shortDate(w.date)}` : `Pas dans le clan<br>${shortDate(w.date)}` })), { max: 16, refLine: RULES.okDecks, height: 140 });
  lineChart($('#pc-troph'), p.history.map((h) => ({ x: shortDate(h.d + 'T12:00:00Z'), y: h.t })), { label: 'trophées', height: 140 });
}
$('#player-close').addEventListener('click', () => $('#player').close());
$('#player').addEventListener('click', (e) => { if (e.target.id === 'player') $('#player').close(); });

init();
