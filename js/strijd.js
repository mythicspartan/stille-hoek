// Veroveren: tegen elkaar op een vaste kaart. Gebruikt de gedeelde opslag van samen.js, met daarbij:
//   werelden/<code>/soort            'strijd'
//   werelden/<code>/ronde            nummer van de kaart; een nieuwe ronde = een nieuwe kaart
//   werelden/<code>/land/r<ronde>/<q>_<r>   { v: eigenaar, n: soldaten, w: versie, b: 1 als hier de burcht staat }
//   spelers/<wie> krijgt erbij       strijd (false = vrede), kl (kleur), kroon (veroverde burchten)
// Elke zet verhoogt w met precies 1. Hadden twee mensen dezelfde tegel tegelijk, dan weigert de server de tweede.
// De server weigert ook een aanval op iemand die op vrede staat of er niet is (firebase-regels.json).
const STRIJD = { straal: 5, hoek: 4, begingoud: 10, soldaat: 3, elke: 3, rust: 1400, wacht: 10000, weg: 90000,
  kleuren: [0xe0443a, 0x2f6fe0, 0x8a3fc0, 0xf08a1c, 0xf4f4f4, 0x2b2f3a], extra: { berg: 2, bos: 1 }, burcht: 2, waarde: { dorp: 3, akker: 2 } };
const inStrijd = () => !!samen?.strijd;

// ---------- de kaart: een zesde deel, zes keer gedraaid, zodat elke hoek even goed is
function strijdKaart(code, ronde) {
  const r = toeval([...(code + ronde)].reduce((a, c) => Math.imul(a, 31) + c.charCodeAt(0) | 0, 7)), m = new Map([['0,0', { q: 0, r: 0, type: 'weide', g: ['kamp'] }]]), R = STRIJD.straal, vak = [];
  for (let q = 1; q <= R; q++) for (let s = 0; q + s <= R; s++) vak.push([q, s]);
  const binnen = vak.filter(([q, s]) => q + s > 1 && q + s < 4), dorp = binnen[Math.floor(r() * binnen.length)];
  const zak = ['weide', 'weide', 'weide', 'bos', 'bos', 'bos', 'akker', 'akker', 'berg', 'berg', 'bloemen'];
  for (const [q0, s0] of vak) {
    const rand = q0 + s0 === R, kies = zak[Math.floor(r() * zak.length)], zand = rand && r() < .6;
    const type = q0 === STRIJD.hoek && !s0 ? 'weide' : q0 === dorp[0] && s0 === dorp[1] ? 'dorp' : zand ? 'strand' : kies;
    for (let i = 0, q = q0, s = s0; i < 6; i++, [q, s] = [-s, q + s]) m.set(sleutel(q, s), { q, r: s, type });
  }
  return m;
}
const HOEKEN = Array.from({ length: 6 }, (_, i) => { let q = STRIJD.hoek, s = 0; for (let j = 0; j < i; j++) [q, s] = [-s, q + s]; return sleutel(q, s); });

// ---------- lezen
const landPad = k => `land/r${samen.strijd.ronde}/${docId(k)}`;
function landOp(k) { const d = samen.boom.land?.['r' + samen.strijd.ronde]?.[docId(k)]; return d && typeof d.v === 'string' && tegels.has(k) ? { v: d.v, n: heel(d.n, 999), w: heel(d.w, 1e9), b: d.b ? 1 : 0 } : null; }
const alHetLand = () => Object.keys(samen.boom.land?.['r' + samen.strijd.ronde] || {}).map(x => x.replace('_', ',')).map(k => [k, landOp(k)]).filter(x => x[1]);
const afweer = (k, l = landOp(k)) => l ? l.n + (l.b ? STRIJD.burcht : 0) + (STRIJD.extra[tegels.get(k).type] || 0) : 0;
const spelerNaam = id => id === samen.id ? samen.ik.naam : netteNaam(samen.boom.spelers?.[id]?.naam);
const spelerKleur = id => { if (!inStrijd()) return kleurVan(id); const kl = id === samen.id ? samen.ik.kl : samen.boom.spelers?.[id]?.kl; return STRIJD.kleuren[Number.isInteger(kl) ? kl % 6 : 4] ?? STRIJD.kleuren[4]; };
const isEr = id => { const h = samen.boom.hier?.[id]; return !!h?.ts && Date.now() + samen.scheef - h.ts < STRIJD.weg - 5000; };
const inVrede = id => id === samen.id ? !samen.ik.strijd : samen.boom.spelers?.[id]?.strijd !== true;
function waaromNiet(id) { // null = aanvallen mag
  if (!samen.ik.strijd) return 'Jij speelt in vrede. Zet de strijd aan om iemand aan te vallen.';
  const s = Math.ceil((samen.strijd.vanaf - Date.now()) / 1000); if (s > 0) return `Je kunt over ${s} seconden aanvallen`;
  if (inVrede(id)) return `${spelerNaam(id)} speelt in vrede, die tegels zijn veilig`;
  return isEr(id) ? null : `${spelerNaam(id)} is er nu niet, die tegels zijn veilig`;
}
const inkomen = land => 1 + Math.floor(land.filter(([, l]) => l.v === samen.id).reduce((a, [k]) => a + (STRIJD.waarde[tegels.get(k).type] || 1), 0) / 5);

// ---------- zetten. De inhoud wordt pas bepaald als de zet aan de beurt is, met de kaart van dat moment.
const landDoc = (k, v, n, b) => ({ v, n, w: (landOp(k)?.w || 0) + 1, ...(b ? { b: 1 } : {}) });
function landZet(maak, klaar, ookNiets) { const S = samen, ronde = S.strijd.ronde; bewaarZet([], () => samen === S && S.strijd.ronde === ronde ? maak() : { stop: 1 }).then(goed => { if (samen === S && S.strijd.ronde === ronde && (goed !== null || ookNiets)) klaar(goed); }); }
function trek(van, naar, helft) {
  const S = samen; let uit = null;
  landZet(() => {
    const a = landOp(van), d = landOp(naar); if (!a || a.v !== S.id || !a.n) return { stop: 1 };
    const n = helft ? Math.ceil(a.n / 2) : a.n, eigen = d?.v === S.id, sterk = eigen ? 0 : afweer(naar, d); if (!eigen && d && (n <= sterk || waaromNiet(d.v))) return { stop: 1 };
    uit = { n, d, eigen, over: eigen ? d.n + n : n - sterk };
    return { [landPad(van)]: landDoc(van, S.id, a.n - n, a.b), [landPad(naar)]: landDoc(naar, S.id, uit.over, eigen && d.b) };
  }, goed => {
    if (!goed) { melding('Net te laat, de kaart was al veranderd'); return; }
    S.strijd.rust.set(naar, Date.now() + STRIJD.rust); if (S.strijd.keus === van) kiesTegel(naar);
    if (uit.eigen) return; geluid.noot(era.tegels[tegels.get(naar).type].noot);
    if (uit.d?.b) { S.ik.kroon = (S.ik.kroon || 0) + 1; bewaarZet([], () => ({})); geluid.klaar(); const nog = alHetLand().some(([, l]) => l.b && l.v !== S.id); nog ? melding(`Je hebt de burcht van ${spelerNaam(uit.d.v)} veroverd!`) : strijdScherm('gewonnen', uit.d.v); }
    else if (uit.d) melding(`Tegel van ${spelerNaam(uit.d.v)} veroverd`);
  });
}
function train(aantal) {
  const S = samen, B = S.strijd, plek = trainPlek(), n = Math.min(aantal, Math.floor(B.goud / STRIJD.soldaat)); if (!plek) { melding('Je hebt een burcht of een dorp nodig om soldaten te trainen'); return; } if (n < 1) { melding(`Een soldaat kost ${STRIJD.soldaat} goud`); return; }
  B.goud -= n * STRIJD.soldaat; toonStrijd(); let klaar = false;
  landZet(() => { const l = landOp(plek); if (l?.v !== S.id) return { stop: 1 }; klaar = true; return { [landPad(plek)]: landDoc(plek, S.id, Math.min(999, l.n + n), l.b) }; }, goed => { if (!goed) { B.goud += n * STRIJD.soldaat; toonStrijd(); melding('Trainen lukte net niet'); } else geluid.tik('hamer', tegelPlek(plek)); });
}
const tegelPlek = k => { const t = tegels.get(k); return new THREE.Vector3(t.x, 0, t.z); };
const mijnBurcht = () => alHetLand().find(([, l]) => l.v === samen.id && l.b)?.[0] || null;
const trainPlek = () => { const k = samen.strijd.keus, l = k && landOp(k); return l?.v === samen.id && (l.b || tegels.get(k).type === 'dorp') ? k : mijnBurcht(); };
// Een burcht neerzetten: liefst in een lege hoek zo ver mogelijk van de anderen, anders op eigen of vrij land.
function zetBurcht(poging = 0) {
  const S = samen, anderen = alHetLand().filter(([, l]) => l.b && l.v !== S.id).map(([k]) => tegels.get(k)), ruimte = k => Math.min(99, ...anderen.map(t => hexAfstand(t, tegels.get(k)))), ver = l => l.sort((a, b) => ruimte(b) - ruimte(a))[0];
  const vrij = k => { const l = landOp(k); return !l || (l.v === S.id); }, plek = ver(HOEKEN.filter(k => vrij(k) && ruimte(k) > 2)) || ver([...tegels.keys()].filter(k => k !== '0,0' && vrij(k)));
  if (!plek) { melding('De kaart is vol. Begin een nieuwe ronde.'); return; }
  landZet(() => { if (!vrij(plek)) return { stop: 1 }; const u = { [landPad(plek)]: landDoc(plek, S.id, 3 + (landOp(plek)?.n || 0), 1) }; for (const b of buren(tegels.get(plek))) if (b && !landOp(b.k)) u[landPad(b.k)] = landDoc(b.k, S.id, 0); return u; }, goed => {
    if (!goed) { if (poging < 8) setTimeout(() => { if (samen === S && inStrijd() && !mijnBurcht()) zetBurcht(poging + 1); }, 250 + Math.random() * 300); else melding('Je burcht plaatsen lukte niet. Open het spel opnieuw.'); return; }
    if (!Number.isInteger(S.ik.kl)) { const bezet = Object.entries(S.boom.spelers || {}).filter(([id]) => id !== S.id).map(([, d]) => d?.kl), h = Math.max(0, HOEKEN.indexOf(plek)); S.ik.kl = [0, 1, 2, 3, 4, 5].map(i => (h + i) % 6).find(i => !bezet.includes(i)) ?? h; bewaarZet([], () => ({})); tekenLand(); }
    S.strijd.had = true; kiesTegel(plek); naarBurcht(); melding('Dit is jouw burcht. Tik op een buurtegel om je soldaten te sturen.');
  }, true);
}
function naarBurcht() { const k = mijnBurcht(), t = k && tegels.get(k); if (t) { wens.x = t.x; wens.z = t.z; wens.d = Math.min(wens.d, 18); } }
function wisselStrijd() {
  const S = samen; S.ik.strijd = !S.ik.strijd; if (S.ik.strijd) S.strijd.vanaf = Date.now() + STRIJD.wacht; bewaarZet([], () => ({}));
  melding(S.ik.strijd ? 'De strijd is aan. Over 10 seconden kun je aanvallen.' : 'Vrede. Niemand kan je tegels pakken, en jij die van een ander ook niet.'); toonStrijd(); tekenDoelen(); toonSpelers();
}
let rondeT;
function vraagRonde() { const b = $('b-ronde'); if (b.dataset.zeker) { delete b.dataset.zeker; b.textContent = 'Nieuwe ronde op een nieuwe kaart'; doe('ronde'); return; } b.dataset.zeker = 1; b.textContent = 'Ja, nieuwe kaart voor iedereen'; clearTimeout(rondeT); rondeT = setTimeout(() => { delete b.dataset.zeker; b.textContent = 'Nieuwe ronde op een nieuwe kaart'; }, 5000); }
function nieuweRonde() { const S = samen; bewaarZet([], () => ({ ronde: S.strijd.ronde + 1 })).then(goed => { if (samen === S && goed === false) melding('Iemand anders was al een nieuwe ronde begonnen'); }); }

// ---------- aanraken
function kiesTegel(k) { samen.strijd.keus = k; tekenDoelen(); toonStrijd(); }
function tikStrijd(k) {
  const B = samen.strijd, van = B.keus, a = van && landOp(van), d = landOp(k); if (!tegels.has(k)) { kiesTegel(null); return; }
  if (van && van !== k && a?.v === samen.id && a.n && hexAfstand(tegels.get(van), tegels.get(k)) === 1) {
    if ((B.rust.get(van) || 0) > Date.now()) { melding('Je soldaten rusten heel even uit'); return; }
    const n = B.helft ? Math.ceil(a.n / 2) : a.n;
    if (d && d.v !== samen.id) { const nee = waaromNiet(d.v); if (nee) { melding(nee); return; } if (n <= afweer(k, d)) { melding(`Te sterk: je hebt ${afweer(k, d) + 1} soldaten nodig en stuurt er ${n}`); return; } }
    B.rust.set(van, Date.now() + 400); trek(van, k, B.helft); return;
  }
  kiesTegel(k === van ? null : k);
}

// ---------- tekenen
const LAND = new Map(), DOEL = []; let landGeo = null;
function landGeos() {
  if (landGeo) return landGeo; const vorm = new THREE.Shape(), gat = new THREE.Path(), h = (v, r) => { for (let i = 0; i <= 6; i++) { const a = i * Math.PI / 3 + Math.PI / 6, x = Math.cos(a) * r, y = Math.sin(a) * r; i ? v.lineTo(x, y) : v.moveTo(x, y); } }; h(vorm, .97); h(gat, .86); vorm.holes.push(gat);
  return landGeo = { rand: new THREE.ShapeGeometry(vorm).rotateX(-Math.PI / 2), vlak: new THREE.CylinderGeometry(.8, .8, .03, 6),
    burcht: mk(box(.62, .26, .62, 0xc9c3b4, 0, 0, 0), box(.36, .52, .36, 0xdad4c4, 0, 0, 0), ...[-1, 1].flatMap(x => [-1, 1].flatMap(z => [cil(.1, .12, .42, 8, 0xb9b3a5, x * .31, 0, z * .31), cil(.13, .13, .05, 8, 0xdad4c4, x * .31, .42, z * .31)])), box(.16, .18, .03, 0x5b3d2a, 0, 0, .32), cil(.012, .012, .34, 5, 0x5b3d2a, 0, .52, 0)) };
}
const perKleur = new Map();
function kleurGeos(c) { // soldaat, vlag en randmateriaal per spelerkleur
  if (!perKleur.has(c)) perKleur.set(c, { mat: new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .92 }), vlag: mk(box(.2, .13, .015, c, .11, .72, 0)),
    man: mk(cil(.045, .09, .18, 7, c, 0, .05, 0), cil(.022, .022, .06, 5, 0x4a3524, -.03, 0, 0), cil(.022, .022, .06, 5, 0x4a3524, .03, 0, 0), bol(.058, 0xf0c090, 0, .28, 0), cil(.03, .068, .05, 7, 0x8d969c, 0, .3, 0), cil(.008, .008, .4, 4, 0x6b4a30, .1, .02, .03), cil(0, .02, .06, 4, 0xcfd6da, .1, .42, .03), box(.02, .13, .11, 0xeaf6e4, -.09, .09, .02)) });
  return perKleur.get(c);
}
const naamplaat = new Map();
function getal3d(n, c) {
  const id = n + '/' + c; if (!naamplaat.has(id)) {
    if (naamplaat.size > 300) { naamplaat.forEach(m => { m.map.dispose(); m.dispose(); }); naamplaat.clear(); LAND.forEach(g => g.userData.teken = ''); }
    const k = document.createElement('canvas'); k.width = 128; k.height = 72; const x = k.getContext('2d'), licht = (c >> 16) * .3 + (c >> 8 & 255) * .6 + (c & 255) * .1 > 170; x.fillStyle = '#' + c.toString(16).padStart(6, '0'); x.strokeStyle = licht ? '#173a2f' : '#fff'; x.lineWidth = 6; x.beginPath(); x.roundRect(20, 6, 88, 60, 26); x.fill(); x.stroke();
    x.fillStyle = licht ? '#173a2f' : '#fff'; x.font = '600 44px Fredoka,system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n, 64, 39); const T = new THREE.CanvasTexture(k); T.colorSpace = THREE.SRGBColorSpace; naamplaat.set(id, new THREE.SpriteMaterial({ map: T, depthTest: false, transparent: true, fog: false }));
  } return naamplaat.get(id);
}
const PLEKKEN = [[0, .6], [-.42, .42], [.42, .42], [-.55, .02], [.55, .02], [0, -.6]];
function tekenLand(raak = tegels.keys()) {
  if (!inStrijd()) return; const G = landGeos(), minder = [], meer = [];
  for (const k of raak) {
    const t = tegels.get(k), l = t && landOp(k), c = l && spelerKleur(l.v), teken = l ? [c, l.n, l.b].join() : ''; let g = LAND.get(k); if ((g?.userData.teken ?? '') === teken) continue;
    const was = g?.userData || { n: 0 }; if (l) { if (l.v === was.v ? l.n > was.n : l.n) meer.push([k, l.v]); } if (was.v && (!l || l.v !== was.v || l.n < was.n)) minder.push([k, was.v]);
    if (g) { scene.remove(g); LAND.delete(k); } if (!l) continue; const K = kleurGeos(c);
    g = new THREE.Group(); g.position.set(t.x, 0, t.z); g.userData = { teken, n: l.n, v: l.v }; const rand = new THREE.Mesh(G.rand, K.mat); rand.position.y = .035; g.add(rand);
    if (l.b) { const b = new THREE.Mesh(G.burcht, MAT), v = new THREE.Mesh(K.vlag, MAT); b.castShadow = true; g.add(b, v); }
    const leger = new THREE.Group(); g.add(leger); g.userData.leger = leger;
    for (let i = 0; i < Math.min(l.n, 6); i++) { const m = new THREE.Mesh(K.man, MAT); m.castShadow = true; m.scale.setScalar(.95); m.position.set(PLEKKEN[i][0], 0, PLEKKEN[i][1]); leger.add(m); }
    if (l.n) { const s = new THREE.Sprite(getal3d(l.n, c)); s.scale.set(.62, .35, 1); s.position.y = l.b ? 1.05 : t.type === 'berg' || t.type === 'bos' || t.type === 'dorp' ? 1 : .68; s.renderOrder = 9; leger.add(s); }
    scene.add(g); LAND.set(k, g);
  }
  if (!rustig) for (const [k, v] of meer) { const bij = tegels.get(k), van = minder.find(([a, w]) => w === v && hexAfstand(tegels.get(a), bij) === 1); if (van) { const a = tegels.get(van[0]), L = LAND.get(k).userData; L.u = 0; L.dx = a.x - bij.x; L.dz = a.z - bij.z; L.leger.children.forEach(m => { if (m.isMesh) m.rotation.y = Math.atan2(-L.dx, -L.dz); }); } }
}
function tekenDoelen() {
  DOEL.splice(0).forEach(m => { scene.remove(m); m.material.dispose(); }); if (!inStrijd()) return; const k = samen.strijd.keus, l = k && landOp(k), t = k && tegels.get(k); if (!t) return;
  const zet = (t, c, o) => { const m = new THREE.Mesh(landGeos().vlak, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })); m.position.set(t.x, .05, t.z); scene.add(m); DOEL.push(m); };
  zet(t, 0xffffff, .5); if (l?.v !== samen.id || !l.n) return; const n = samen.strijd.helft ? Math.ceil(l.n / 2) : l.n;
  for (const b of buren(t)) if (b) { const d = landOp(b.k); if (!d || d.v === samen.id) zet(b, d ? 0xeaf6e4 : 0xffd65c, d ? .22 : .42); else if (!waaromNiet(d.v)) zet(b, n > afweer(b.k, d) ? 0xff5a3c : 0x39443f, .5); }
}
function beweegLand(dt, tijd) {
  if (!inStrijd()) return; for (const g of LAND.values()) { const L = g.userData; if (L.u === undefined) continue; L.u = Math.min(1, L.u + dt / .55); const f = 1 - L.u * L.u * (3 - 2 * L.u); L.leger.position.set(L.dx * f, Math.abs(Math.sin(L.u * 12)) * .05 * (L.u < 1), L.dz * f); if (L.u === 1) delete L.u; }
  for (const m of DOEL) m.position.y = .05 + (rustig ? 0 : Math.sin(tijd * 3) * .012);
  const B = samen.strijd; if ((B.tel += dt) >= STRIJD.elke) { B.tel = 0; if (!document.hidden && mijnBurcht()) { B.goud = Math.min(9999, B.goud + inkomen(alHetLand())); toonStrijd(); bewaarGoud(); } tekenDoelen(); }
}

// ---------- scherm
const goudSleutel = S => samenSleutel(S.code) + '-goud';
function bewaarGoud() { const S = samen; try { localStorage.setItem(goudSleutel(S), JSON.stringify([S.strijd.ronde, S.strijd.goud])); } catch { } }
function toonStrijd() {
  if (!inStrijd()) return; const S = samen, B = S.strijd, land = alHetLand(), mijn = land.filter(([, l]) => l.v === S.id).length, k = B.keus, t = k && tegels.get(k), l = k && landOp(k);
  $('st-goud').textContent = B.goud; $('st-bij').textContent = `+${inkomen(land)}`; $('st-land').textContent = `${mijn} van ${tegels.size}`;
  const plus = t ? (STRIJD.extra[t.type] || 0) + (l?.b ? STRIJD.burcht : 0) : 0, man = n => `${n} ${n === 1 ? 'soldaat' : 'soldaten'}`;
  $('st-naam').textContent = !t ? 'Kies een tegel' : l?.b ? `Burcht van ${l.v === S.id ? 'jou' : spelerNaam(l.v)}` : era.tegels[t.type].naam;
  $('st-tekst').textContent = !t ? 'Tik op een tegel met jouw soldaten en daarna op een buurtegel.' : (!l ? 'Van niemand, vrij om in te nemen' : l.v === S.id ? `Van jou, ${man(l.n)}` : `Van ${spelerNaam(l.v)}, ${man(l.n)}`) + (plus ? `. Verdediging +${plus}` : '') + (STRIJD.waarde[t.type] ? '. Levert extra goud op' : '');
  $('st-een').disabled = B.goud < STRIJD.soldaat; $('st-vijf').disabled = B.goud < STRIJD.soldaat * 5; $('st-helft').textContent = B.helft ? 'Stuur helft' : 'Stuur alles';
  const b = $('st-vrede'); b.textContent = S.ik.strijd ? 'Strijd aan' : 'Vrede'; b.setAttribute('aria-label', S.ik.strijd ? 'De strijd is aan. Tik voor vrede.' : 'Je speelt in vrede. Tik om de strijd aan te zetten.'); b.classList.toggle('vrede', !S.ik.strijd);
}
function strijdScherm(soort, wie) {
  const naam = spelerNaam(wie), T = { gewonnen: ['Jij wint deze ronde!', `Je hebt de burcht van ${naam} veroverd en er staat geen andere burcht meer.`, 'Verder spelen'], verloren: ['Je burcht is veroverd', `${naam} heeft je burcht ingenomen. Je overgebleven tegels houd je, en je kunt meteen opnieuw beginnen op een vrije plek.`, 'Nieuwe burcht bouwen'] }[soort];
  $('sd-titel').textContent = T[0]; $('sd-tekst').textContent = T[1]; $('sd-ja').textContent = T[2]; $('sd-ja').dataset.doe = soort === 'verloren' ? 'herbouw' : 'strijddicht'; document.querySelectorAll('dialog[open]').forEach(d => d.close()); $('d-strijd').showModal();
}
// Nieuws uit de opslag: tegels die van eigenaar of aantal veranderden, of een nieuwe ronde.
function strijdNieuws(land) {
  const S = samen, B = S.strijd, r = heel(S.boom.ronde) || 1; if (r !== B.ronde) { beginRonde(r, true); return; }
  if (!land.size) return; const ks = [...land].filter(k => tegels.has(k)); let kwijt = null;
  for (const k of ks) { const was = LAND.get(k)?.userData.v, l = landOp(k); if (was === S.id && l && l.v !== S.id) kwijt = l.v; }
  tekenLand(ks); tekenDoelen(); toonStrijd(); toonSpelers();
  if (kwijt) { if (B.had && !mijnBurcht()) { B.had = false; strijdScherm('verloren', kwijt); } else { melding(`${spelerNaam(kwijt)} heeft een tegel van je veroverd`); geluid.toon(196, .14, .4, 'sine', 0, 130); } }
}
function wisLand() { LAND.forEach(g => scene.remove(g)); LAND.clear(); DOEL.splice(0).forEach(m => { scene.remove(m); m.material.dispose(); }); }
function maakStrijd(S) { // hangt de strijd aan een wereld die net geladen is
  const ronde = heel(S.boom.ronde) || 1, g = lees(goudSleutel(S)); S.basis = strijdKaart(S.code, ronde); S.strijd = { ronde, goud: Array.isArray(g) && g[0] === ronde ? heel(g[1], 9999) : STRIJD.begingoud, tel: 0, keus: null, helft: false, rust: new Map(), vanaf: 0, had: false };
  S.stop.push(() => { wisLand(); toonStrijdDelen(false); });
}
function toonStrijdDelen(aan) { for (const id of ['strijd-stand', 'p-strijd', 'menu-strijd']) $(id).hidden = !aan; for (const id of ['voorraad', 'standen', 'menu-regels']) $(id).hidden = aan; }
function beginStrijd() { toonStrijdDelen(true); tekenLand(); wens.d = 17; const k = mijnBurcht(); if (k) { samen.strijd.had = true; kiesTegel(k); naarBurcht(); } else zetBurcht(); toonStrijd(); }
function beginRonde(r) {
  const S = samen; wisLand(); document.querySelectorAll('dialog[open]').forEach(d => d.close()); S.basis = strijdKaart(S.code, r); Object.assign(S.strijd, { ronde: r, goud: STRIJD.begingoud, keus: null, had: false }); S.strijd.rust.clear(); opnieuw(strijdWereld(S)); zetStand('strijd'); beginStrijd(); melding(`Ronde ${r} begint`);
}
const strijdWereld = S => ({ v: 1, voorraad: {}, hand: [], gevonden: [...gevonden], punten: {}, tegels: [...S.basis.values()].map(t => [t.q, t.r, t.type, t.g ? { H: [['kamp', 0, 1, {}]] } : {}]) });
