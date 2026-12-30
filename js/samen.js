// Samen bouwen aan een gedeelde wereld, bewaard in een Firebase Realtime Database (adres in instelling.js).
// We gebruiken alleen de webadressen van die database, dus er is geen extra bibliotheek nodig.
// Een wereld heeft een geheime code van 20 tekens; wie de link met die code heeft, bouwt mee.
//   werelden/<code>/start                 tijdstip waarop de wereld begon
//   werelden/<code>/tegels/<q>_<r>        { t: soort, d: draaiing, r: rivierzijden, v: wie, S: supertegel, P: [project, hoek, nummer], H: { p<plek>: { b: gebouw, af, v: wie, in: materiaal } } }
//   werelden/<code>/spelers/<wie>         { naam, n: aantal tegels, plus: verdiend, min: uitgegeven }
//   werelden/<code>/hier/<wie>            { naam, ts, q, r } wie er nu is en waar die een tegel past
// Een zet gaat in een keer naar de server: helemaal of helemaal niet. De regels (firebase-regels.json) weigeren een tegel op een bezette plek.
// De pot met punten is de som van alle spelers; ieder schrijft alleen zijn eigen bijdrage.
// De startwereld staat niet in de opslag maar komt uit data.js: verander era.start dus niet meer.
let samen = null;
const KLEUREN = [0xe2604a, 0x3f86c9, 0xe0913f, 0x8f5bb5, 0x2f9c74, 0xd9558c, 0x5c6fd6, 0xb98a1f];
const kleurVan = id => KLEUREN[[...String(id)].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7) % KLEUREN.length];
const netteNaam = s => (typeof s === 'string' ? s.replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 20) : '') || 'Iemand';
const docId = k => k.replace(',', '_'), kan = () => !!SAMEN_DB && !window.claude;
const lokaal = (k, maak) => { try { let v = localStorage.getItem(k); if (!v && maak) localStorage.setItem(k, v = maak()); return v; } catch { return maak?.(); } };
const wacht = ms => new Promise(r => setTimeout(r, ms));
const willekeurig = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => 'abcdefghijkmnpqrstuvwxyz23456789'[x % 32]).join('');
const codeUit = s => /(?:^|samen-)([a-z0-9]{20})$/.exec(String(s).trim())?.[1] || null;
const samenLink = code => location.href.split('#')[0] + '#samen-' + code;

// ---------- de opslag
const adres = (code, pad = '', extra = {}) => { const u = new URL(SAMEN_DB); u.pathname = `/werelden/${code}${pad}.json`; for (const k in extra) u.searchParams.set(k, extra[k]); return u.href; };
async function stuur(code, pad, methode, inhoud, rest) { // geeft true, of false als de server het weigert; gooit bij geen verbinding
  const r = await fetch(adres(code, pad, { print: 'silent' }), { method: methode, body: inhoud === undefined ? undefined : JSON.stringify(inhoud), signal: AbortSignal.timeout?.(15000), ...rest });
  if (r.status === 400 || r.status === 401 || r.status === 403) return false; if (!r.ok) throw new Error('opslag ' + r.status); return true;
}
function zetPad(boom, delen, w) { const [k, ...r] = delen; if (k === undefined) return w ?? null; const uit = { ...(boom && typeof boom === 'object' ? boom : {}) }, v = zetPad(uit[k], r, w); if (v === null || v === undefined || (typeof v === 'object' && !Object.keys(v).length)) delete uit[k]; else uit[k] = v; return uit; }
// Houdt een live kopie van de hele wereld bij en zegt welke delen veranderden.
function luister(S, opNieuws) {
  let bron = null, gezien = Date.now();
  const verwerk = l => { const raak = new Set(); const land = new Set(); let spelers = false, hier = false, alles = false;
    for (const [pad, w] of l) { const d = pad.split('/').filter(Boolean); if (d[0] === 'land' && d.length === 3 && w && S.boom.land?.[d[1]]?.[d[2]]?.w > w.w) continue; // ouder nieuws dan we al hebben
      S.boom = zetPad(S.boom, d, w) || {}; if (!d.length) alles = true; else if (d[0] === 'tegels') d[1] ? raak.add(S.naarK(d[1]) || '') : alles = true; else if (d[0] === 'spelers') spelers = true; else if (d[0] === 'hier') hier = true; else if (d[0] === 'land') d[2] ? land.add(d[2].replace('_', ',')) : S.basis.forEach((_, k) => land.add(k)); }
    if (alles) S.basis.forEach((_, k) => land.add(k));
    if (alles || raak.size) { const oud = S.docs; S.leesTegels(); if (alles) for (const k of new Set([...oud.keys(), ...S.docs.keys()])) if (JSON.stringify(oud.get(k)) !== JSON.stringify(S.docs.get(k))) raak.add(k); }
    raak.delete(''); opNieuws(raak, spelers || alles, hier || alles, land); };
  // Bij Veroveren heeft elke ronde zijn eigen strook van 100 breed in de opslag.
  S.naarK = id => { if (!/^-?\d{1,4}_-?\d{1,4}$/.test(id)) return null; if (!S.strijd) return id.replace('_', ','); const [q, r] = id.split('_').map(Number), x = q - 100 * S.strijd.ronde; return Math.abs(x) < 50 ? sleutel(x, r) : null; };
  S.leesTegels = () => { S.docs = new Map(Object.entries(S.boom.tegels || {}).map(([id, d]) => [S.naarK(id), d]).filter(([k]) => k)); };
  S.verwerk = verwerk;
  const open = () => { bron?.close(); gezien = Date.now(); bron = new EventSource(adres(S.code));
    const hoor = f => e => { gezien = Date.now(); if (S.dicht) return; try { f(JSON.parse(e.data)); } catch (x) { console.warn(x); } };
    bron.addEventListener('put', hoor(({ path, data }) => { zetVerbinding(S, true); verwerk([[path, data]]); }));
    bron.addEventListener('patch', hoor(({ path, data }) => verwerk(Object.entries(data).map(([k, w]) => [path + '/' + k, w]))));
    bron.addEventListener('keep-alive', () => { gezien = Date.now(); zetVerbinding(S, true); });
    bron.onerror = () => zetVerbinding(S, false); };
  open();
  const t = setInterval(() => { if (!document.hidden && (bron.readyState === 2 || Date.now() - gezien > 80000)) open(); }, 5000);
  const terug = () => { if (!document.hidden && (bron.readyState === 2 || Date.now() - gezien > 45000)) open(); }; document.addEventListener('visibilitychange', terug); addEventListener('online', terug);
  S.stop.push(() => { bron.close(); clearInterval(t); document.removeEventListener('visibilitychange', terug); removeEventListener('online', terug); });
}
function zetVerbinding(S, aan) { if (S.aan === aan) return; S.aan = aan; if (samen === S) toonSpelers(); }

// ---------- van opslag naar tegel
function basisTegels() { // de startwereld, met rivieren die op elkaar aansluiten
  const m = new Map(era.start.map(([q, r, type, g]) => [sleutel(q, r), { q, r, type, g }]));
  for (const t of m.values()) if (t.type === 'rivier') t.rl = DIRS.map((_, d) => d).filter(d => m.get(sleutel(t.q + DIRS[d][0], t.r + DIRS[d][1]))?.type === 'rivier');
  return m;
}
const soortOp = (S, k) => S.basis.get(k)?.type ?? (geldig(S.docs.get(k)?.t) ? S.docs.get(k).t : null);
const naast = (k, d) => { const [q, r] = k.split(',').map(Number), [a, b] = DIRS[(d + 6) % 6]; return sleutel(q + a, r + b); };
function projectOp(S, k) { // telt pas als alle drie de tegels het project hebben
  const lees1 = x => { const P = S.docs.get(x)?.P, h = soortOp(S, x); return Array.isArray(P) && h && delen(h).includes(P[0]) && HOEK[P[1]] ? P : null; };
  const P = lees1(k); if (!P) return null; const v = P[1], a = lees1(naast(k, v)), b = lees1(naast(k, v + 1));
  return a && b && a[0] === P[0] && b[0] === P[0] && a[1] === (v + 2) % 6 && b[1] === (v + 4) % 6 ? [P[0], v, P[2] === 1 ? 1 : 0] : null;
}
const riviersOp = (S, k) => S.basis.get(k)?.rl || (Array.isArray(S.docs.get(k)?.r) ? S.docs.get(k).r : []);
function gewenst(S, k) {
  const type = soortOp(S, k); if (!type) return null; const d = S.docs.get(k) || {}, s = delen(type), H = [];
  S.basis.get(k)?.g?.forEach((id, p) => H.push([id, p, 1, {}, null]));
  for (const [x, g] of Object.entries(d.H && typeof d.H === 'object' ? d.H : {})) { const p = +x.slice(1); if (HOEK[p] && g && Object.hasOwn(era.recepten, g.b) && !H.some(h => h[1] === p)) H.push([g.b, p, g.af ? 1 : 0, g.in || {}, String(g.v)]); }
  return { type, rot: Math.floor(getal(d.d, 0, 5)), van: d.v ? String(d.v) : null, S: s.includes(d.S) ? d.S : null, P: projectOp(S, k), H,
    r: s.includes('rivier') ? DIRS.map((_, i) => i).filter(i => { const b = naast(k, i), h = soortOp(S, b); return h && delen(h).includes('rivier') && (riviersOp(S, k).includes(i) || riviersOp(S, b).includes((i + 3) % 6)); }).slice(0, 3) : null };
}
const alsBewaard = w => ({ ...(w.type.includes('+') ? { d: [delen(w.type)[1], w.rot] } : {}), ...(w.r ? { r: w.r } : {}), ...(w.S ? { S: w.S } : {}), ...(w.P ? { P: w.P } : {}), ...(w.H.length ? { H: w.H } : {}) });

// Brengt de tegels op het scherm gelijk met de opslag. Tegels waar je zelf net aan schrijft slaan we over.
function verzoen(veranderde, stil) {
  if (!samen) return; const S = samen, ks = new Set(), vies = new Set(), verhuisd = []; let nieuws = '';
  for (const k of veranderde) { ks.add(k); for (let d = 0; d < 6; d++) ks.add(naast(k, d)); }
  const mee = [...ks].filter(k => !S.bezig.has(k)).map(k => [k, gewenst(S, k)]);
  for (const [k, w] of mee) {
    const t = tegels.get(k), [q, r] = k.split(',').map(Number); if (!w) { if (t) { legTegel(q, r, null); verhuisd.push(k); } continue; }
    if (t && t.type + (t.deel ? '+' + t.deel : '') === w.type && (!t.deel || t.rot === w.rot)) { t.van = w.van; continue; }
    if (proefT?.t.k === k) { wisProef(); if (!stil) melding('Daar legde net iemand anders een tegel'); }
    legTegel(q, r, delen(w.type)[0], { anim: !rustig && !stil, herstel: alsBewaard({ ...w, S: null, P: null, H: [] }) }).van = w.van; verhuisd.push(k);
  }
  for (const [k, w] of mee) {
    const t = tegels.get(k); if (!t || !w) continue;
    if (t.super !== w.S) { t.super = w.S; vies.add(t); buren(t).forEach(b => b && vies.add(b)); if (w.S && !stil && w.van) nieuws = `Er is een supertegel bij: ${era.tegels[w.S].vijf}`; }
    if (String(t.pr && [t.pr.soort, t.pr.v, t.pr.n]) !== String(w.P)) { t.pr = null; if (w.P) { zetProject(t, ...w.P); if (!stil && w.P[1] < 2) nieuws = `Er is een project gebouwd: ${era.projecten[w.P[0]][w.P[2]][0].toLowerCase()}`; } vies.add(t); buren(t).forEach(b => b && vies.add(b)); }
    if (w.r) { const oud = t.rl; t.rl = w.r.slice(); koppelWater(t); if (oud.slice().sort().join() !== t.rl.slice().sort().join()) { vies.add(t); buren(t).forEach(b => b && vies.add(b)); } }
    for (const g of t.gebs.slice()) if (!w.H.some(h => h[1] === g.p && h[0] === g.id && h[4] === (g.van ?? null))) { t.gebs.splice(t.gebs.indexOf(g), 1); vies.add(t); }
    for (const [id, p, klaar, inn, van] of w.H) {
      let g = t.gebs.find(g => g.p === p); const nieuw = !g; if (nieuw) { g = maakGeb(id, p, !!klaar); g.van = van; t.gebs.push(g); }
      if (nieuw || van !== S.id) for (const m in g.in) { const n = getal(inn[m], 0, era.recepten[id].kost[m]); if (n !== g.in[m]) { g.in[m] = n; vies.add(t); } }
      if (nieuw || (klaar && !g.af)) { g.af = !!klaar; vies.add(t); }
    }
  }
  for (const t of vies) if (tegels.get(t.k) === t && !animaties.has(t)) kleed(t);
  if (!vies.size && !verhuisd.length) return;
  if (proefT) zetProef(proefT.t.q, proefT.t.r, proefT.t.rot);
  werkBewonersBij(); toonKansen(); toonProject(); if (nieuws) { melding(nieuws); geluid.klaar(); }
}

// ---------- van tegel naar opslag
// Zetten gaan een voor een, in volgorde. Zonder verbinding wachten ze. Tot die tijd laat verzoen() die tegels met rust.
function bewaarZet(ks, maak) {
  const S = samen; for (const k of ks) S.bezig.set(k, (S.bezig.get(k) || 0) + 1); S.wachtend++;
  const p = S.rij = S.rij.then(async () => {
    const velden = { ...maak(), ['spelers/' + S.id]: S.mij() }; if (velden.stop) return null;
    for (let i = 0; ; i++) try { const goed = await stuur(S.code, '', 'PATCH', velden); if (goed) { S.verwerk(Object.entries(velden)); } return goed; } catch { zetVerbinding(S, false); if (S.dicht && i > 2) return false; await wacht(Math.min(8000, 700 * 2 ** i)); }
  });
  p.then(goed => { S.wachtend--; if (goed) zetVerbinding(S, true); setTimeout(() => { const los = ks.filter(k => { const n = S.bezig.get(k) - 1; n ? S.bezig.set(k, n) : S.bezig.delete(k); return !n; }); if (samen === S) verzoen(los, true); }, 700); });
  return p;
}
const tegelPad = k => 'tegels/' + docId(k);
function telMij(per, teken, soort = 'plus') { const m = samen.ik[soort]; for (const s in per) m[s] = Math.max(0, (m[s] || 0) + teken * per[s]); }
const gebouwDoc = (t, p) => { const g = t?.gebs.find(g => g.p === p); return g ? { b: g.id, af: g.af ? 1 : 0, v: g.van, in: { ...g.in } } : null; };
// Een tegel leggen, met de punten en supertegels erbij. Was iemand anders net eerder, dan krijg je je tegel terug.
function samenLeg(t, actie) {
  const S = samen; t.van = S.id; S.ik.n++; telMij(actie.punten, 1);
  const doc = { t: actie.type, d: t.rot, v: S.id }, r = is(t, 'rivier') ? t.rl.filter(d => is(buur(t, d), 'rivier')) : []; if (r.length) doc.r = r;
  const velden = {}, supers = actie.supers.map(k => [k, tegels.get(k).super]); for (const [k, s] of supers) if (k === t.k) doc.S = s; else velden[tegelPad(k) + '/S'] = s; velden[tegelPad(t.k)] = doc;
  bewaarZet([t.k, ...actie.supers], () => velden).then(goed => {
    actie.gelegd = goed; if (goed || samen !== S || actie.weg) return;
    const i = stapel.indexOf(actie); if (i >= 0) stapel.splice(i, 1); stapel.push(actie); ongedaan(true); melding('Hier was net iemand anders eerder. Je krijgt je tegel terug.');
  });
  toonSpelers();
}
function samenTerug(s) { // een zet teruggenomen
  const S = samen; s.weg = true;
  if (s.soort === 'tegel') { S.ik.n = Math.max(0, S.ik.n - 1); telMij(s.punten, -1); bewaarZet([s.k, ...s.supers], () => s.gelegd ? { [tegelPad(s.k)]: null, ...Object.fromEntries(s.supers.filter(k => k !== s.k).map(k => [tegelPad(k) + '/S', null])) } : {}); }
  else if (s.soort === 'project') { telMij({ [s.wat]: s.kost }, -1, 'min'); bewaarZet(s.ks, () => Object.fromEntries(s.ks.map(k => [tegelPad(k) + '/P', null]))); }
  else if (tegels.has(s.k)) samenGeb(tegels.get(s.k), s.g.p);
  toonSpelers();
}
const magTerug = s => s.soort !== 'tegel' || !buren(tegels.get(s.k) || { q: s.q, r: s.r }).some(b => b?.van && b.van !== samen.id && !s.buren.includes(b.k));
function samenProject(drie, soort, n, kost) {
  const S = samen; telMij({ [soort]: kost }, 1, 'min');
  bewaarZet(drie.map(([t]) => t.k), () => Object.fromEntries(drie.map(([t, v]) => [tegelPad(t.k) + '/P', [soort, v % 6, n]]))).then(goed => { if (goed === false && samen === S) melding('Het project kon niet worden bewaard'); });
}
function samenGeb(t, p) { const g = t.gebs.find(g => g.p === p); if (g && g.van !== samen.id) return; const doc = gebouwDoc(t, p); bewaarZet([t.k], () => ({ [tegelPad(t.k) + '/H/p' + p]: doc })); }

// ---------- de pot, de spelers en wie er nu is
const heel = (v, max = 1e6) => Math.floor(getal(v, 0, max));
function toonPot() {
  const S = samen; if (!S) return; const alle = Object.entries(S.boom.spelers || {}).filter(([id]) => id !== S.id).map(([, d]) => d).concat(S.ik);
  for (const s of TYPES) punten[s] = Math.max(0, alle.reduce((a, d) => a + heel(d?.plus?.[s]) - heel(d?.min?.[s]), 0));
  toonProject(); if (modus === 'project') toonKansen(); toonSpelers();
}
function toonSpelers() {
  const S = samen; $('medespelers').hidden = $('menu-samen').hidden = !S; if (!S) return;
  const regel = (kleur, tekst, extra) => { const li = document.createElement('li'), i = document.createElement('i'), b = document.createElement('span'); i.style.background = '#' + kleur.toString(16).padStart(6, '0'); b.textContent = tekst; li.append(i, b); if (extra) { const s = document.createElement('small'); s.textContent = extra; li.append(s); } return li; };
  $('medespelers').replaceChildren(...(!S.aan ? [regel(0xffd65c, S.wachtend ? 'Wacht op verbinding' : 'Even geen verbinding')] : []), ...S.hier.slice(0, 4).map(h => regel(spelerKleur(h.id), h.naam, S.strijd && inVrede(h.id) ? 'vrede' : '')), ...(S.hier.length > 4 ? [regel(0xb9d6bf, `en ${S.hier.length - 4} anderen`)] : []));
  const l = Object.entries(S.boom.spelers || {}).filter(([id]) => id !== S.id).concat([[S.id, S.ik]]).map(([id, d]) => S.strijd ? [id, netteNaam(d?.naam), alHetLand().filter(([, l]) => l.v === id).length, heel(d?.kroon)] : [id, netteNaam(d?.naam), heel(d?.n), TYPES.reduce((a, s) => a + heel(d?.plus?.[s]), 0)]);
  $('samen-lijst').replaceChildren(...l.filter(([id, , n]) => n || id === S.id).sort((a, b) => b[2] - a[2]).map(([id, naam, n, p]) => regel(spelerKleur(id), naam + (id === S.id ? ' (jij)' : ''), S.strijd ? `${n} ${n === 1 ? 'tegel' : 'tegels'}, ${p} ${p === 1 ? 'burcht' : 'burchten'} veroverd` : `${n} ${n === 1 ? 'tegel' : 'tegels'}, ${p} punten`)));
}
// Laat anderen zien dat je er bent en waar je een tegel past. Wie 80 seconden niets laat horen, telt niet meer mee.
function samenPlek(ook) {
  const S = samen; if (!S || document.hidden) return; const plek = proefT && !S.strijd ? [proefT.t.q, proefT.t.r] : null, s = String(plek); if (s === S.plekWas && !ook) return; S.plekWas = s; clearTimeout(S.plekT);
  S.plekT = setTimeout(() => { if (samen === S) stuur(S.code, '/hier/' + S.id, 'PUT', { naam: S.ik.naam, ts: { '.sv': 'timestamp' }, ...(plek ? { q: plek[0], r: plek[1] } : {}) }).catch(() => { }); }, ook ? 0 : 250);
}
function ikBenWeg(S) { clearTimeout(S.plekT); stuur(S.code, '/hier/' + S.id, 'DELETE', undefined, { keepalive: true }).catch(() => { }); }
function toonHier() {
  const S = samen; if (!S) return; const alle = S.boom.hier || {}, nu = Date.now(); if (alle[S.id]?.ts && alle[S.id].ts !== S.mijnTs) { S.mijnTs = alle[S.id].ts; S.scheef = S.mijnTs - nu; }
  S.hier = Object.entries(alle).filter(([id, h]) => id !== S.id && h?.ts && nu + S.scheef - h.ts < 80000).map(([id, h]) => ({ id, naam: netteNaam(h.naam), plek: Number.isInteger(h.q) && Number.isInteger(h.r) ? [h.q, h.r] : null }));
  const nodig = new Map(S.hier.filter(h => h.plek).map(h => [h.id, h]));
  for (const [k, m] of S.ringen) if (!nodig.has(k)) { scene.remove(m); m.material.dispose(); S.ringen.delete(k); }
  for (const [k, h] of nodig) { let m = S.ringen.get(k); if (!m) { m = new THREE.Mesh(spook.geometry, new THREE.MeshBasicMaterial({ transparent: true, opacity: .55, depthWrite: false, color: kleurVan(k) })); scene.add(m); S.ringen.set(k, m); } const [x, z] = midden(...h.plek); m.position.set(x, .02, z); }
  toonSpelers();
}

// ---------- erin en eruit
let samenPoging = 0, samenCode = null;
let samenTegen = false; const codeSleutel = tegen => OPSLAG + (tegen ? '-code-strijd' : '-code');
function samenTekst(s) {
  const T = { samen: ['Samen bouwen', 'Iedereen krijgt zijn eigen tegels en materialen. De punten gaan in één pot, waar je samen projecten van koopt. Je eigen wereld blijft gewoon bestaan.', 'Nieuwe gezamenlijke wereld'], tegen: ['Veroveren', 'Iedereen begint op een eigen eiland. Leg tegels om te groeien: land voor goud, kazernes, havens en katapulten om aan te vallen, muren en torens om je te verdedigen. Verover de burchten van de anderen. Vrede kan altijd: één tik, en niemand kan je tegels nog pakken.', 'Nieuwe eilanden maken'], link: ['Meedoen', 'Je hebt een link gekregen naar een gedeelde wereld. Vul je naam in en doe mee. Je eigen wereld blijft gewoon bestaan.', 'Nieuwe gezamenlijke wereld'] }[s];
  $('samen-titel').textContent = T[0]; $('samen-uitleg').textContent = T[1]; $('samen-maak').textContent = T[2];
}
function toonSamen(code, tegen) {
  samenPoging++; const uitLink = code || codeUit(location.hash); samenTegen = !!tegen; samenCode = (tegen === undefined ? uitLink : null) || lokaal(codeSleutel(samenTegen)) || null; samenTekst(tegen === undefined && !!uitLink && uitLink !== lokaal(codeSleutel(false)) ? 'link' : samenTegen ? 'tegen' : 'samen'); document.querySelectorAll('dialog[open]').forEach(d => d.close());
  $('i-naam').value = lokaal(OPSLAG + '-naam') || ''; $('i-link').value = ''; samenKnoppen(false); samenVorm(!!samenCode); $('d-samen').showModal();
}
function samenVorm(bekend) { $('samen-stand').textContent = ''; $('samen-bekend').hidden = !bekend; $('samen-nieuw').hidden = bekend; }
const samenKnoppen = uit => document.querySelectorAll('#d-samen button').forEach(b => { b.disabled = uit && b.dataset.doe !== 'start'; });
async function startSamen(hoe) { // hoe: 'verder', 'link' of 'nieuw'
  const zeg = s => { $('samen-stand').textContent = s; }, naam = $('i-naam').value.trim();
  if (!naam) { zeg('Vul eerst een naam in, dan weten de anderen wie er bouwt.'); $('i-naam').focus(); return; }
  const code = hoe === 'nieuw' ? willekeurig(20) : hoe === 'link' ? codeUit($('i-link').value) : samenCode; if (!code) { zeg('Deze link klopt niet. Plak de hele link die je hebt gekregen.'); return; }
  const poging = ++samenPoging, weg = () => poging !== samenPoging; try { localStorage.setItem(OPSLAG + '-naam', netteNaam(naam)); } catch { }
  samenKnoppen(true); zeg('Verbinden...'); const mis = s => { if (!weg()) { samenPoging++; samenKnoppen(false); zeg(s); } S?.stop.forEach(f => f()); }; let S = null;
  try {
    if (hoe === 'nieuw' && !await (samenTegen ? stuur(code, '', 'PATCH', { start: { '.sv': 'timestamp' }, soort: 'strijd', ronde: 1 }) : stuur(code, '/start', 'PUT', { '.sv': 'timestamp' }))) { mis(samenTegen ? 'Veroveren staat nog niet aan in de database. De nieuwe regels moeten er eerst in.' : 'Een nieuwe wereld maken lukte niet. Probeer het later nog eens.'); return; }
    const r = await fetch(adres(code, '/start'), { signal: AbortSignal.timeout?.(15000) }), begin = r.ok ? await r.json() : null; if (weg()) return;
    if (!r.ok && r.status !== 401) throw new Error('opslag ' + r.status); if (!begin) { mis('Deze wereld bestaat niet. Controleer of je de hele link hebt.'); return; }
  } catch { mis('De gezamenlijke wereld is nu niet bereikbaar. Heb je internet?'); return; }
  S = { code, id: lokaal(OPSLAG + '-ik', () => willekeurig(10)), basis: basisTegels(), boom: {}, docs: new Map(), bezig: new Map(), rij: Promise.resolve(), wachtend: 0, hier: [], ringen: new Map(), stop: [], ik: null, aan: true, scheef: 0, plekWas: 'x', dicht: false };
  S.mij = () => JSON.parse(JSON.stringify(S.ik)); const laat = setTimeout(() => mis('De gezamenlijke wereld is nu niet bereikbaar. Probeer het later nog eens.'), 20000);
  S.stop.push(() => { clearTimeout(laat); S.dicht = true; });
  luister(S, (raak, spelers, hier, land) => { if (samen === S) { if (S.strijd) { if (hier) toonHier(); if (spelers) { toonSpelers(); tekenLand(); } strijdNieuws(land, raak); return; } if (raak.size) verzoen(raak); if (spelers) toonPot(); if (hier) toonHier(); return; } clearTimeout(laat); if (weg()) S.stop.forEach(f => f()); else if (!S.binnen) { S.binnen = true; { if (S.boom.soort === 'strijd') maakStrijd(S); gaSamen(S, netteNaam(naam)); } } });
}
function gaSamen(S, naam) {
  const oud = S.boom.spelers?.[S.id], getallen = o => Object.fromEntries(TYPES.map(s => [s, heel(o?.[s])]));
  S.ik = { naam, n: heel(oud?.n, S.strijd ? 1e15 : 1e6), plus: getallen(oud?.plus), min: getallen(oud?.min), ...(S.strijd ? { strijd: oud?.strijd !== false, kroon: heel(oud?.kroon), ...(Number.isInteger(oud?.kl) ? { kl: oud.kl } : {}) } : {}) };
  schrijf(); // de wereld waar je was veilig wegleggen
  const d = lees(samenSleutel(S.code)), ks = new Set([...S.basis.keys(), ...S.docs.keys()]), l = [...ks].map(k => [k, gewenst(S, k)]).filter(x => x[1]);
  try { localStorage.setItem(codeSleutel(!!S.strijd), S.code); } catch { }
  wissel(null, { v: 1, voorraad: d?.voorraad || era.voorraad, hand: d?.hand || [], gevonden: d?.gevonden || [], punten: {}, tegels: l.map(([k, w]) => [...k.split(',').map(Number), delen(w.type)[0], alsBewaard(w)]) }, S);
  if (S.strijd) { toonHier(); beginStrijd(); } else { verzoen(ks, true); toonPot(); toonHier(); } if (oud?.naam !== naam) bewaarZet([], () => ({}));
  const hartslag = setInterval(() => { samenPlek(true); toonHier(); }, 30000), wegOfTerug = () => document.hidden ? ikBenWeg(S) : samenPlek(true), weg = () => ikBenWeg(S); document.addEventListener('visibilitychange', wegOfTerug); addEventListener('pagehide', weg);
  S.stop.push(() => { clearInterval(hartslag); document.removeEventListener('visibilitychange', wegOfTerug); removeEventListener('pagehide', weg); }); samenPlek(true);
  if (!S.strijd) melding(S.docs.size ? 'Welkom in de gezamenlijke wereld' : 'De gezamenlijke wereld is klaar. Nodig anderen uit via het menu.');
}
const samenSleutel = code => `${OPSLAG}-samen-${code.slice(0, 8)}`;
function stopSamen() {
  samenPoging++; const S = samen; if (!S) return; samen = null; S.stop.forEach(f => f()); S.ringen.forEach(m => { scene.remove(m); m.material.dispose(); }); ikBenWeg(S); toonSpelers();
}
async function nodigUit() {
  const link = samenLink(samen.code), zeg = s => { $('samen-link').textContent = s; };
  if (navigator.share) try { await navigator.share({ title: 'Stille hoek', text: samen.strijd ? 'Speel tegen mij in Stille hoek:' : 'Bouw mee aan onze wereld in Stille hoek:', url: link }); return; } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(link); zeg('Link gekopieerd. Plak hem in een berichtje.'); } catch { zeg('Kopieer deze link: ' + link); }
}
addEventListener('hashchange', () => { const c = codeUit(location.hash); if (c && kan() && c !== samen?.code) toonSamen(c); });
