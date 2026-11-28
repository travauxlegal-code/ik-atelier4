/* IK Atelier 4 — indemnités kilométriques (PWA, données locales) */
'use strict';

const STORE_KEY = 'ik-atelier4-v1';
const MOIS = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
const MOIS_COURT = ['Janv.','Févr.','Mars','Avr.','Mai','Juin','Juil.','Août','Sept.','Oct.','Nov.','Déc.'];
const TYPES = { client: 'Client', fournisseur: 'Fournisseur', autre: 'Autre' };
const IGN = 'https://data.geopf.fr';
const ORS = 'https://api.openrouteservice.org';

const $ = (s) => document.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const norm = (s) => (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
// fr-FR utilise des espaces insécables fines que jsPDF n'affiche pas : on les remplace
const clean = (s) => s.replace(/[  ]/g, ' ');
const fmtKm = (n) => clean((+n || 0).toLocaleString('fr-FR', { maximumFractionDigits: 1 })) + ' km';
const fmtEur = (n) => clean((+n || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }));
const fmtDate = (iso) => iso.split('-').reverse().join('/');
const esc = (s) => (s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- Données ---------- */
function defaults() {
  const y = new Date().getFullYear();
  return {
    settings: {
      atelier: { label: 'Moustoir-Ac, 56500', lon: -2.862078, lat: 47.849953, precise: false },
      nom: 'Benoît Le Gal', entreprise: 'Atelier 4', vehicule: '', cv: '',
      optim: 'fastest', orsKey: '', signature: '', lastBackup: null,
    },
    baremes: { [y]: 0.493 },
    contacts: [],
    trips: [],
  };
}
let db;
function load() {
  try { db = JSON.parse(localStorage.getItem(STORE_KEY)); } catch (e) { db = null; }
  const d = defaults();
  if (!db) db = d;
  db.settings = Object.assign(d.settings, db.settings);
  db.baremes = db.baremes || d.baremes;
  db.contacts = db.contacts || [];
  db.trips = db.trips || [];
}
function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); }
  catch (e) { toast('Impossible d’enregistrer : mémoire pleine ?'); }
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

const years = () => {
  const s = new Set(Object.keys(db.baremes).map(Number));
  db.trips.forEach((t) => s.add(+t.date.slice(0, 4)));
  return [...s].sort((a, b) => b - a);
};
const rate = (y) => {
  if (db.baremes[y] != null) return +db.baremes[y];
  const prev = Object.keys(db.baremes).map(Number).filter((k) => k < y).sort((a, b) => b - a)[0];
  return prev != null ? +db.baremes[prev] : 0.493;
};
const tripKm = (t) => (t.ar ? t.kmAller * 2 : t.kmAller);
const tripsOf = (y, m) => db.trips
  .filter((t) => +t.date.slice(0, 4) === y && (m == null || +t.date.slice(5, 7) === m + 1))
  .sort((a, b) => a.date.localeCompare(b.date) || a.created - b.created);
const sumKm = (list) => Math.round(list.reduce((s, t) => s + tripKm(t), 0) * 10) / 10;

/* ---------- État de l'interface ---------- */
let curYear = new Date().getFullYear();
let curMonth = new Date().getMonth();
let editingId = null;
let dest = null; // { label, lon, lat }

function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------- Navigation ---------- */
function show(view) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + view));
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  if (view === 'mois') renderMonth();
  if (view === 'annee') renderYear();
  if (view === 'carnet') renderCarnet();
  if (view === 'reglages') renderSettings();
  if (view === 'saisie') renderRecent();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));

function renderYearSelect() {
  const sel = $('#yearSelect');
  if (!years().includes(curYear)) db.baremes[curYear] = rate(curYear);
  sel.innerHTML = years().map((y) => `<option ${y === curYear ? 'selected' : ''}>${y}</option>`).join('');
}
$('#yearSelect').addEventListener('change', (e) => {
  curYear = +e.target.value;
  const active = document.querySelector('.view.active').id.replace('view-', '');
  show(active);
});

/* ---------- Géocodage & itinéraire ---------- */
async function fetchJSON(url, ms = 8000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function suggestAddresses(text) {
  try {
    const j = await fetchJSON(`${IGN}/geocodage/completion/?text=${encodeURIComponent(text)}&type=StreetAddress,PositionOfInterest&maximumResponses=7&terr=METROPOLE&lonlat=${db.settings.atelier.lon},${db.settings.atelier.lat}`);
    return (j.results || []).map((r) => ({
      label: r.fulltext, lon: r.x, lat: r.y,
      sub: r.kind && r.country === 'PositionOfInterest' ? r.kind : '',
    }));
  } catch (e) {
    if (!db.settings.orsKey) throw e;
    const j = await fetchJSON(`${ORS}/geocode/autocomplete?api_key=${encodeURIComponent(db.settings.orsKey)}&text=${encodeURIComponent(text)}&boundary.country=FR&size=7`);
    return (j.features || []).map((f) => ({ label: f.properties.label, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], sub: '' }));
  }
}
async function routeKm(from, to) {
  try {
    const u = `${IGN}/navigation/itineraire?resource=bdtopo-osrm&profile=car&optimization=${db.settings.optim}`
      + `&start=${from.lon},${from.lat}&end=${to.lon},${to.lat}&distanceUnit=kilometer&getSteps=false&geometryFormat=polyline`;
    const j = await fetchJSON(u, 12000);
    if (typeof j.distance !== 'number') throw new Error('Réponse IGN inattendue');
    return { km: j.distance, src: 'IGN' };
  } catch (e) {
    if (!db.settings.orsKey) throw e;
    const pref = db.settings.optim === 'shortest' ? 'shortest' : 'fastest';
    const r = await fetch(`${ORS}/v2/directions/driving-car`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: db.settings.orsKey },
      body: JSON.stringify({ coordinates: [[from.lon, from.lat], [to.lon, to.lat]], preference: pref }),
    });
    if (!r.ok) throw new Error('ORS ' + r.status);
    const j = await r.json();
    return { km: j.routes[0].summary.distance / 1000, src: 'ORS' };
  }
}

/* ---------- Liste déroulante générique ---------- */
function autocomplete(input, list, source, onPick) {
  let items = [], hl = -1, timer, seq = 0;
  const close = () => { list.classList.remove('open'); hl = -1; };
  const render = () => {
    if (!items.length) return close();
    list.innerHTML = items.map((it, i) => `<li data-i="${i}" class="${i === hl ? 'hl' : ''}">${esc(it.label)}${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</li>`).join('');
    list.classList.add('open');
  };
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < (source.min || 1)) { items = []; return close(); }
    timer = setTimeout(async () => {
      const my = ++seq;
      try { const res = await source.fn(q); if (my === seq) { items = res; hl = -1; render(); } }
      catch (e) { if (my === seq) { items = []; close(); } }
    }, source.delay || 0);
  });
  input.addEventListener('keydown', (e) => {
    if (!list.classList.contains('open')) return;
    if (e.key === 'ArrowDown') { hl = Math.min(hl + 1, items.length - 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { hl = Math.max(hl - 1, 0); render(); e.preventDefault(); }
    else if (e.key === 'Enter' && hl >= 0) { e.preventDefault(); pick(hl); }
    else if (e.key === 'Escape') close();
  });
  const pick = (i) => { const it = items[i]; close(); onPick(it); };
  list.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('li'); if (!li) return;
    e.preventDefault(); pick(+li.dataset.i);
  });
  input.addEventListener('blur', () => setTimeout(close, 150));
}

/* ---------- Saisie ---------- */
const form = $('#tripForm');
const fType = () => $('#fType .on').dataset.v;
function setType(v) { document.querySelectorAll('#fType button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); }
document.querySelectorAll('#fType button').forEach((b) => b.addEventListener('click', () => setType(b.dataset.v)));

function updateTotal() {
  const km = parseFloat($('#fKm').value) || 0;
  const tot = $('#fAR').checked ? km * 2 : km;
  const y = +($('#fDate').value || todayISO()).slice(0, 4);
  $('#kmTotal').textContent = fmtKm(tot);
  $('#eurTotal').textContent = fmtEur(tot * rate(y));
}
['#fKm', '#fDate'].forEach((s) => $(s).addEventListener('input', updateTotal));
$('#fAR').addEventListener('change', updateTotal);
$('#fKm').addEventListener('input', () => setKmStatus('saisie manuelle', ''));

function setKmStatus(txt, cls) { const el = $('#kmStatus'); el.textContent = txt; el.className = 'km-status ' + (cls || ''); }

async function computeKm() {
  if (!dest) return;
  setKmStatus('calcul…', '');
  try {
    const { km, src } = await routeKm(db.settings.atelier, dest);
    $('#fKm').value = Math.round(km * 10) / 10;
    setKmStatus(src, 'ok');
  } catch (e) {
    setKmStatus('à saisir', 'err');
    toast('Calcul d’itinéraire indisponible : saisissez les km à la main.');
  }
  updateTotal();
}

// Nom : suggestions depuis le carnet
autocomplete($('#fNom'), $('#nomList'), {
  fn: async (q) => db.contacts
    .filter((c) => norm(c.nom).includes(norm(q)))
    .sort((a, b) => norm(a.nom).indexOf(norm(q)) - norm(b.nom).indexOf(norm(q)) || (b.uses || 0) - (a.uses || 0))
    .slice(0, 8)
    .map((c) => ({ label: c.nom, sub: `${TYPES[c.type]} · ${c.adresse} · ${fmtKm(c.kmAller)}`, c })),
}, (it) => fillFromContact(it.c));

function fillFromContact(c) {
  $('#fNom').value = c.nom;
  setType(c.type);
  $('#fAdresse').value = c.adresse;
  dest = c.lon != null ? { label: c.adresse, lon: c.lon, lat: c.lat } : null;
  $('#fKm').value = c.kmAller;
  setKmStatus('carnet', 'ok');
  if (c.motif && !$('#fMotif').value) $('#fMotif').value = c.motif;
  updateTotal();
}
// Nom tapé en entier sans passer par la liste
$('#fNom').addEventListener('change', () => {
  const c = db.contacts.find((x) => norm(x.nom) === norm($('#fNom').value));
  if (c && !editingId) fillFromContact(c);
});

// Adresse : suggestions IGN
autocomplete($('#fAdresse'), $('#adrList'), { fn: suggestAddresses, min: 3, delay: 250 }, (it) => {
  $('#fAdresse').value = it.label;
  dest = { label: it.label, lon: it.lon, lat: it.lat };
  computeKm();
});
$('#fAdresse').addEventListener('input', () => { dest = null; });

function resetForm() {
  editingId = null; dest = null;
  form.reset();
  $('#fDate').value = todayISO();
  $('#fAR').checked = true;
  setType('client');
  setKmStatus('', '');
  $('#formTitle').textContent = 'Nouveau déplacement';
  $('#saveBtn').textContent = 'Enregistrer';
  $('#cancelEdit').hidden = true;
  updateTotal();
}
$('#cancelEdit').addEventListener('click', resetForm);

function editTrip(id) {
  const t = db.trips.find((x) => x.id === id); if (!t) return;
  show('saisie');
  editingId = id;
  $('#fDate').value = t.date; $('#fNom').value = t.nom; setType(t.type);
  $('#fAdresse').value = t.adresse; $('#fKm').value = t.kmAller; $('#fAR').checked = t.ar; $('#fMotif').value = t.motif || '';
  dest = t.lon != null ? { label: t.adresse, lon: t.lon, lat: t.lat } : null;
  setKmStatus('', '');
  $('#formTitle').textContent = 'Modifier le déplacement';
  $('#saveBtn').textContent = 'Mettre à jour';
  $('#cancelEdit').hidden = false;
  updateTotal();
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const kmAller = Math.round((parseFloat($('#fKm').value) || 0) * 10) / 10;
  if (kmAller <= 0) { toast('Indiquez le kilométrage.'); return; }
  const t = {
    id: editingId || uid(),
    created: editingId ? (db.trips.find((x) => x.id === editingId) || {}).created : Date.now(),
    date: $('#fDate').value || todayISO(),
    nom: $('#fNom').value.trim(), type: fType(),
    adresse: $('#fAdresse').value.trim(),
    lon: dest ? dest.lon : null, lat: dest ? dest.lat : null,
    kmAller, ar: $('#fAR').checked, motif: $('#fMotif').value.trim(),
  };
  if (editingId) db.trips = db.trips.map((x) => (x.id === editingId ? t : x));
  else db.trips.push(t);
  upsertContact(t, !editingId);
  const y = +t.date.slice(0, 4);
  if (db.baremes[y] == null) db.baremes[y] = rate(y);
  save();
  toast(editingId ? 'Déplacement mis à jour' : `Enregistré : ${fmtKm(tripKm(t))}`);
  curYear = y; curMonth = +t.date.slice(5, 7) - 1;
  renderYearSelect();
  resetForm();
  renderRecent();
});

function upsertContact(t, count) {
  let c = db.contacts.find((x) => norm(x.nom) === norm(t.nom));
  if (!c) { c = { id: uid(), uses: 0 }; db.contacts.push(c); }
  Object.assign(c, { nom: t.nom, type: t.type, adresse: t.adresse, lon: t.lon, lat: t.lat, kmAller: t.kmAller, motif: t.motif || c.motif || '' });
  if (count) c.uses = (c.uses || 0) + 1;
}

function tripLi(t, withDate = true) {
  return `<li>
    <div class="main"><strong>${esc(t.nom)}<span class="tag">${TYPES[t.type]}</span></strong>
    <small>${withDate ? fmtDate(t.date) + ' · ' : ''}${esc(t.adresse)}${t.motif ? ' · ' + esc(t.motif) : ''}</small></div>
    <span class="km">${fmtKm(tripKm(t))}</span>
    <button class="icon" data-edit="${t.id}" aria-label="Modifier">✎</button>
    <button class="icon" data-del="${t.id}" aria-label="Supprimer">✕</button></li>`;
}
function bindTripActions(ul, rerender) {
  ul.onclick = (e) => {
    const ed = e.target.closest('[data-edit]'); const del = e.target.closest('[data-del]');
    if (ed) editTrip(ed.dataset.edit);
    if (del) {
      const t = db.trips.find((x) => x.id === del.dataset.del);
      if (t && confirm(`Supprimer le déplacement du ${fmtDate(t.date)} chez ${t.nom} ?`)) {
        db.trips = db.trips.filter((x) => x.id !== t.id); save(); rerender(); toast('Déplacement supprimé');
      }
    }
  };
}
function renderRecent() {
  const list = [...db.trips].sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created).slice(0, 5);
  $('#recentList').innerHTML = list.length ? list.map((t) => tripLi(t)).join('') : '<li class="empty">Aucun déplacement pour l’instant</li>';
  bindTripActions($('#recentList'), renderRecent);
}

/* ---------- Mois ---------- */
function renderMonth() {
  $('#monthTabs').innerHTML = MOIS.map((m, i) => {
    const has = tripsOf(curYear, i).length;
    return `<button data-m="${i}" class="${i === curMonth ? 'on' : ''}">${MOIS_COURT[i]}${has ? '<span class="dot"></span>' : ''}</button>`;
  }).join('');
  $('#monthTabs').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { curMonth = +b.dataset.m; renderMonth(); } };
  const on = $('#monthTabs .on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' });

  const list = tripsOf(curYear, curMonth); const km = sumKm(list); const r = rate(curYear);
  $('#monthSummary').innerHTML = `
    <div><small>${MOIS[curMonth]} ${curYear}</small><span class="big">${list.length}</span> <small>trajet${list.length > 1 ? 's' : ''}</small></div>
    <div><small>Distance</small><span class="big">${fmtKm(km)}</span></div>
    <div><small>Montant (${String(r).replace('.', ',')} €/km)</small><span class="big">${fmtEur(km * r)}</span></div>`;
  $('#monthList').innerHTML = list.length ? list.map((t) => tripLi(t)).join('') : '<li class="empty">Aucun déplacement ce mois-ci</li>';
  bindTripActions($('#monthList'), renderMonth);
}
$('#pdfMonth').addEventListener('click', () => pdfMonth(curYear, curMonth));

/* ---------- Année ---------- */
function renderYear() {
  const r = rate(curYear);
  let tk = 0, tn = 0;
  $('#yearBody').innerHTML = MOIS.map((m, i) => {
    const l = tripsOf(curYear, i); const k = sumKm(l); tk += k; tn += l.length;
    return `<tr data-m="${i}"><td>${m}</td><td>${l.length || '–'}</td><td>${k ? fmtKm(k) : '–'}</td><td>${k ? fmtEur(k * r) : '–'}</td></tr>`;
  }).join('');
  tk = Math.round(tk * 10) / 10;
  $('#yearFoot').innerHTML = `<tr><td>Total ${curYear}</td><td>${tn}</td><td>${fmtKm(tk)}</td><td>${fmtEur(tk * r)}</td></tr>`;
  $('#yearSummary').innerHTML = `
    <div><small>Trajets ${curYear}</small><span class="big">${tn}</span></div>
    <div><small>Distance</small><span class="big">${fmtKm(tk)}</span></div>
    <div><small>Montant</small><span class="big">${fmtEur(tk * r)}</span></div>`;
  $('#yearRate').value = r;
  $('#yearBody').onclick = (e) => { const tr = e.target.closest('[data-m]'); if (tr) { curMonth = +tr.dataset.m; show('mois'); } };
}
$('#yearRate').addEventListener('change', (e) => {
  const v = parseFloat(String(e.target.value).replace(',', '.'));
  if (!(v > 0)) return;
  db.baremes[curYear] = v; save(); renderYear(); toast(`Barème ${curYear} : ${String(v).replace('.', ',')} €/km`);
});
$('#newYear').addEventListener('click', () => {
  const next = Math.max(...years()) + 1;
  const v = prompt(`Ouvrir l'année ${next}.\nBarème (€/km) :`, String(rate(next - 1)).replace('.', ','));
  if (v == null) return;
  const n = parseFloat(v.replace(',', '.'));
  if (!(n > 0)) { toast('Barème invalide'); return; }
  db.baremes[next] = n; save();
  curYear = next; curMonth = 0; renderYearSelect(); renderYear();
  toast(`Année ${next} ouverte`);
});
$('#pdfYear').addEventListener('click', () => pdfYear(curYear));

/* ---------- Carnet ---------- */
function renderCarnet() {
  const q = norm($('#carnetSearch').value);
  const list = db.contacts.filter((c) => !q || norm(c.nom + ' ' + c.adresse).includes(q)).sort((a, b) => norm(a.nom).localeCompare(norm(b.nom)));
  $('#carnetList').innerHTML = list.length ? list.map((c) => `<li>
    <div class="main"><strong>${esc(c.nom)}<span class="tag">${TYPES[c.type]}</span></strong><small>${esc(c.adresse)} · ${c.uses || 0} trajet${(c.uses || 0) > 1 ? 's' : ''}</small></div>
    <span class="km">${fmtKm(c.kmAller)}</span>
    <button class="icon" data-go="${c.id}" aria-label="Nouveau trajet">＋</button>
    <button class="icon" data-km="${c.id}" aria-label="Modifier les km">✎</button>
    <button class="icon" data-cdel="${c.id}" aria-label="Supprimer">✕</button></li>`).join('')
    : '<li class="empty">Le carnet se remplit automatiquement à chaque déplacement</li>';
}
$('#carnetSearch').addEventListener('input', renderCarnet);
$('#carnetList').addEventListener('click', (e) => {
  const get = (a) => { const b = e.target.closest(`[data-${a}]`); return b && db.contacts.find((c) => c.id === b.dataset[a]); };
  let c;
  if ((c = get('go'))) { show('saisie'); resetForm(); fillFromContact(c); }
  else if ((c = get('km'))) {
    const v = prompt(`Km aller pour ${c.nom} :`, String(c.kmAller).replace('.', ','));
    const n = v != null && parseFloat(v.replace(',', '.'));
    if (n > 0) { c.kmAller = n; save(); renderCarnet(); }
  } else if ((c = get('cdel'))) {
    if (confirm(`Retirer ${c.nom} du carnet ? (les déplacements déjà saisis sont conservés)`)) {
      db.contacts = db.contacts.filter((x) => x.id !== c.id); save(); renderCarnet();
    }
  }
});

/* ---------- Réglages ---------- */
let atelierPick = null;
function renderSettings() {
  const s = db.settings;
  $('#sAtelier').value = s.atelier.label; atelierPick = null;
  $('#atelierCoords').textContent = s.atelier.precise ? `Position : ${s.atelier.lat.toFixed(5)}, ${s.atelier.lon.toFixed(5)}` : 'Adresse approximative (centre du bourg) : choisissez l’adresse exacte dans la liste.';
  $('#sNom').value = s.nom; $('#sEntreprise').value = s.entreprise; $('#sVehicule').value = s.vehicule; $('#sCV').value = s.cv;
  $('#sOptim').value = s.optim; $('#sOrs').value = s.orsKey;
  $('#lastBackup').textContent = s.lastBackup ? `Dernière sauvegarde : ${new Date(s.lastBackup).toLocaleString('fr-FR')}` : 'Aucune sauvegarde effectuée.';
  loadSignature();
}
autocomplete($('#sAtelier'), $('#atelierList'), { fn: suggestAddresses, min: 3, delay: 250 }, (it) => {
  $('#sAtelier').value = it.label; atelierPick = { label: it.label, lon: it.lon, lat: it.lat, precise: true };
  $('#atelierCoords').textContent = `Position : ${it.lat.toFixed(5)}, ${it.lon.toFixed(5)} (à enregistrer)`;
});
$('#saveSettings').addEventListener('click', () => {
  const s = db.settings;
  if (atelierPick) s.atelier = atelierPick;
  s.nom = $('#sNom').value.trim(); s.entreprise = $('#sEntreprise').value.trim();
  s.vehicule = $('#sVehicule').value.trim(); s.cv = $('#sCV').value.trim();
  s.optim = $('#sOptim').value; s.orsKey = $('#sOrs').value.trim();
  save(); renderSettings(); toast('Réglages enregistrés');
});

// Signature
const pad = $('#sigPad'); const pctx = pad.getContext('2d');
let drawing = false, sigDirty = false;
function padPos(e) { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; }
function clearPad() { pctx.fillStyle = '#fff'; pctx.fillRect(0, 0, pad.width, pad.height); }
function loadSignature() {
  clearPad(); sigDirty = false;
  if (db.settings.signature) { const img = new Image(); img.onload = () => pctx.drawImage(img, 0, 0, pad.width, pad.height); img.src = db.settings.signature; }
}
pad.addEventListener('pointerdown', (e) => {
  drawing = true; sigDirty = true; pad.setPointerCapture(e.pointerId);
  const [x, y] = padPos(e); pctx.beginPath(); pctx.moveTo(x, y);
  pctx.lineWidth = 3; pctx.lineCap = 'round'; pctx.lineJoin = 'round'; pctx.strokeStyle = '#1a237e';
});
pad.addEventListener('pointermove', (e) => { if (!drawing) return; const [x, y] = padPos(e); pctx.lineTo(x, y); pctx.stroke(); });
pad.addEventListener('pointerup', () => { drawing = false; });
$('#sigClear').addEventListener('click', () => { clearPad(); sigDirty = true; });
$('#sigSave').addEventListener('click', () => {
  // canvas blanc = pas de signature
  const px = pctx.getImageData(0, 0, pad.width, pad.height).data;
  let blank = true; for (let i = 0; i < px.length; i += 16) if (px[i] < 250) { blank = false; break; }
  db.settings.signature = blank ? '' : pad.toDataURL('image/png');
  save(); sigDirty = false; toast(blank ? 'Signature effacée' : 'Signature enregistrée');
});

// Sauvegarde / restauration
$('#backupBtn').addEventListener('click', async () => {
  db.settings.lastBackup = Date.now(); save();
  const name = `ik-atelier4-sauvegarde-${todayISO()}.json`;
  const blob = new Blob([JSON.stringify(db, null, 1)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Sauvegarde IK Atelier 4' }); renderSettings(); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  download(blob, name); renderSettings();
});
$('#restoreBtn').addEventListener('click', () => $('#restoreFile').click());
$('#restoreFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (!data || !Array.isArray(data.trips) || !data.settings) throw new Error('format');
    if (!confirm(`Restaurer cette sauvegarde (${data.trips.length} déplacements, ${(data.contacts || []).length} contacts) ?\nLes données actuelles seront remplacées.`)) return;
    localStorage.setItem(STORE_KEY, JSON.stringify(data)); load();
    curYear = years()[0] || new Date().getFullYear();
    renderYearSelect(); renderSettings(); toast('Sauvegarde restaurée');
  } catch (err) { toast('Fichier de sauvegarde invalide'); }
});
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------- PDF ---------- */
const INK = [47, 47, 47];
const GOLD = [224, 186, 140];
let logoData = null;
fetch('icons/logo-pdf.png').then((r) => r.blob()).then((b) => new Promise((ok) => {
  const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.readAsDataURL(b);
})).then((d) => { logoData = d; }).catch(() => {});
function pdfBase(title) {
  if (!window.jspdf) { toast('Module PDF non chargé : ouvrez l’application une fois en ligne.'); return null; }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const s = db.settings;
  doc.setFillColor(...INK); doc.rect(0, 0, 210, 28, 'F');
  let tx = 14;
  if (logoData) { doc.addImage(logoData, 'PNG', 12, 4, 20, 20); tx = 37; }
  doc.setTextColor(...GOLD); doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
  doc.text((s.entreprise || 'Atelier 4').toUpperCase(), tx, 13.5, { charSpace: 0.6 });
  doc.setTextColor(255); doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.text(`Menuiserie et agencement sur mesure  ·  ${s.nom}  ·  ${s.atelier.label}`, tx, 20);
  doc.setTextColor(...INK); doc.setFont('helvetica', 'bold'); doc.setFontSize(13);
  doc.text(title, 14, 40);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  const veh = [s.vehicule || 'Véhicule non renseigné', s.cv ? `${s.cv} CV` : 'CV non renseignés'].join('  ·  ');
  doc.text(`Véhicule : ${veh}`, 14, 47);
  return doc;
}
function pdfFooter(doc, y) {
  const s = db.settings;
  if (y > 240) { doc.addPage(); y = 20; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(11);
  doc.text('Certifié exact', 120, y + 10);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
  doc.text(`À Moustoir-Ac, le ${fmtDate(todayISO())}`, 120, y + 16);
  doc.text(s.nom || '', 120, y + 21);
  if (s.signature) doc.addImage(s.signature, 'PNG', 120, y + 24, 60, 20);
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i); doc.setFontSize(7); doc.setTextColor(120);
    doc.text(`Page ${i} / ${pages}`, 196, 290, { align: 'right' });
    doc.setTextColor(...INK);
  }
}
const tableStyle = {
  styles: { font: 'helvetica', fontSize: 8.5, cellPadding: 2, textColor: INK },
  headStyles: { fillColor: GOLD, textColor: INK, fontStyle: 'bold' },
  alternateRowStyles: { fillColor: [246, 242, 236] },
  footStyles: { fillColor: INK, textColor: GOLD, fontStyle: 'bold' },
  margin: { left: 14, right: 14 },
  // en-têtes et totaux alignés comme les colonnes de chiffres
  didParseCell(d) {
    const cs = (d.table.settings && d.table.settings.columnStyles || {})[d.column.index];
    if (cs && cs.halign && d.section !== 'body') d.cell.styles.halign = cs.halign;
  },
};
function pdfMonth(y, m) {
  const list = tripsOf(y, m);
  if (!list.length) { toast('Aucun déplacement ce mois-ci'); return; }
  const doc = pdfBase(`Indemnités kilométriques — ${MOIS[m]} ${y}`); if (!doc) return;
  const r = rate(y); const km = sumKm(list);
  doc.text(`Barème appliqué : ${String(r).replace('.', ',')} €/km  ·  Départ : ${db.settings.atelier.label}`, 14, 52);
  doc.autoTable(Object.assign({}, tableStyle, {
    startY: 57,
    head: [['Date', 'Client / fournisseur', 'Destination', 'Motif', 'Trajet', 'Km']],
    body: list.map((t) => [fmtDate(t.date), `${t.nom}\n(${TYPES[t.type].toLowerCase()})`, t.adresse, t.motif || '', t.ar ? 'A/R' : 'Aller', clean(fmtKm(tripKm(t)))]),
    foot: [['', '', '', '', 'Total', fmtKm(km)]],
    columnStyles: { 0: { cellWidth: 20 }, 1: { cellWidth: 38 }, 3: { cellWidth: 36 }, 4: { cellWidth: 14 }, 5: { cellWidth: 20, halign: 'right' } },
  }));
  let yy = doc.lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.text(`Total kilomètres : ${fmtKm(km)}`, 14, yy);
  doc.text(`Barème : ${String(r).replace('.', ',')} €/km`, 14, yy + 6);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
  doc.text(`Montant des indemnités : ${fmtEur(km * r)}`, 14, yy + 14);
  pdfFooter(doc, yy + 14);
  doc.save(`IK_${y}-${String(m + 1).padStart(2, '0')}_${MOIS[m].normalize('NFD').replace(/[̀-ͯ]/g, '')}.pdf`);
}
function pdfYear(y) {
  const all = tripsOf(y);
  if (!all.length) { toast(`Aucun déplacement en ${y}`); return; }
  const doc = pdfBase(`Récapitulatif annuel des indemnités kilométriques — ${y}`); if (!doc) return;
  const r = rate(y);
  doc.text(`Barème appliqué : ${String(r).replace('.', ',')} €/km`, 14, 52);
  const rows = MOIS.map((mo, i) => { const l = tripsOf(y, i); const k = sumKm(l); return [mo, l.length || '–', k ? fmtKm(k) : '–', k ? fmtEur(k * r) : '–']; });
  const km = sumKm(all);
  doc.autoTable(Object.assign({}, tableStyle, {
    startY: 57,
    head: [['Mois', 'Trajets', 'Kilomètres', 'Montant']],
    body: rows,
    foot: [[`Total ${y}`, String(all.length), fmtKm(km), fmtEur(km * r)]],
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
  }));
  // détail par client/fournisseur
  const by = {};
  all.forEach((t) => { const k = t.nom; by[k] = by[k] || { nom: t.nom, type: t.type, n: 0, km: 0 }; by[k].n++; by[k].km += tripKm(t); });
  const det = Object.values(by).sort((a, b) => b.km - a.km);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(10);
  doc.text('Répartition par client / fournisseur', 14, doc.lastAutoTable.finalY + 10);
  doc.autoTable(Object.assign({}, tableStyle, {
    startY: doc.lastAutoTable.finalY + 13,
    head: [['Client / fournisseur', 'Type', 'Trajets', 'Kilomètres', 'Montant']],
    body: det.map((d) => [d.nom, TYPES[d.type], d.n, fmtKm(d.km), fmtEur(d.km * r)]),
    columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' } },
  }));
  const yy = doc.lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
  doc.text(`Total ${y} : ${fmtKm(km)}  ×  ${String(r).replace('.', ',')} €/km  =  ${fmtEur(km * r)}`, 14, yy);
  pdfFooter(doc, yy);
  doc.save(`IK_${y}_recapitulatif.pdf`);
}

/* ---------- Démarrage ---------- */
load();
renderYearSelect();
resetForm();
renderRecent();
if (!db.settings.atelier.precise) setTimeout(() => toast('Pensez à indiquer l’adresse exacte de l’atelier dans Réglages.'), 1200);
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
