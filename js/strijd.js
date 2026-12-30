// Veroveren: ieder een eigen eiland, dat je met tegels laat groeien tot je bij de ander komt.
// Gebruikt de gedeelde opslag van samen.js, met daarbij:
//   werelden/<code>/soort            'strijd'
//   werelden/<code>/ronde            nummer van de kaart; een nieuwe ronde = een nieuwe kaart
//   werelden/<code>/land/r<ronde>/<q>_<r>   { v: eigenaar, n: soldaten, w: versie, b: 1 als hier een burcht staat }
//   werelden/<code>/tegels/<q + 100 * ronde>_<r>   { t, d, v } als bij samen bouwen; S is een supertegel, of 'm_<legertegel>_<burchthoogte>'
//   spelers/<wie>: n is hier het tijdstip waarop de burcht kwam te staan; daarna is er eerst opbouwtijd. Erbij komt strijd (false = vrede), kl (kleur), kroon (veroverde burchten)
// Elke zet verhoogt w met precies 1. Hadden twee mensen dezelfde tegel tegelijk, dan weigert de server de tweede.
// De server weigert ook het innemen van een tegel van iemand die op vrede staat of er niet is (firebase-regels.json).
const STRIJD = { hoek: 7, opbouw: 90000, begingoud: 12, soldaat: 3, elke: 3, rust: 1400, wacht: 10000, weg: 90000, verst: 45, burcht: 30, uitbouw: [0, 0, 20, 40], hoogte: [0, 5, 9, 14],
  tegelTijd: 7, tegelMax: 5, tegelBegin: 3, driehoek: 5, vijf: 20,
  kleuren: [0xe0443a, 0x2f6fe0, 0x8a3fc0, 0xf08a1c, 0xf4f4f4, 0x2b2f3a], extra: { berg: 2, bos: 1 }, waarde: { dorp: 3, akker: 2 },
  zak: { kazerne: 3, haven: 2, katapult: 2, muur: 4, toren: 2, weide: 2, bos: 2, akker: 3, berg: 2, dorp: 2, bloemen: 1 }, eerst: ['kazerne', 'akker', 'haven'],
  meng: { weide: ['bos', 'akker', 'dorp'], bos: ['weide', 'bloemen'], akker: ['weide', 'bloemen'], berg: ['bos', 'weide'], dorp: ['weide', 'bos'] } };
// Legertegels. Een driehoek van dezelfde geeft een sterkere versie (op).
const LEGER = {
  kazerne: { naam: 'Kazerne', soort: 'Aanval', tekst: 'Traint vanzelf soldaten.', op: 'Drie kazernes samen trainen twee keer zo snel!', elke: [9, 4.5], max: [8, 16] },
  haven: { naam: 'Haven', soort: 'Aanval', tekst: 'Soldaten varen hiervandaan tot 4 tegels ver.', op: 'Drie havens samen: je schepen varen nu 7 tegels ver!', ver: [4, 7] },
  katapult: { naam: 'Katapult', soort: 'Aanval', tekst: 'Schiet op soldaten tot 2 tegels ver.', op: 'Drie katapulten samen schieten verder en harder!', elke: [8, 8], ver: [2, 3], raakt: [1, 2] },
  muur: { naam: 'Muur', soort: 'Verdediging', tekst: 'Verdedigt met 4 extra. Een driehoek wordt een burcht.', op: 'Drie muren samen: er staat een nieuwe burcht!', af: [4, 4] },
  toren: { naam: 'Wachttoren', soort: 'Verdediging', tekst: 'Geeft zichzelf en alle buurtegels 2 extra verdediging.', op: 'Drie torens samen: nu 4 extra verdediging!', af: [2, 4] },
};
const inStrijd = () => !!samen?.strijd;

// ---------- de eilanden: zes even goede hoeken met in het midden een rijk eiland van niemand
function strijdKaart(code, ronde) {
  const r = toeval([...(code + ronde)].reduce((a, c) => Math.imul(a, 31) + c.charCodeAt(0) | 0, 7)), m = new Map(), hussel = l => { for (let i = l.length; i--;) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
  const eiland = (q, s, hart, rand, g) => { m.set(sleutel(q, s), { q, r: s, type: hart, g }); DIRS.forEach(([a, b], i) => m.set(sleutel(q + a, s + b), { q: q + a, r: s + b, type: rand[i] })); };
  eiland(0, 0, 'weide', ['dorp', 'berg', 'dorp', 'akker', 'dorp', 'bos'], ['kamp']);
  const rand = hussel(['strand', 'strand', 'akker', 'bos', 'weide', 'berg']); HOEKEN.forEach((k, i) => { const [q, s] = k.split(',').map(Number); eiland(q, s, 'weide', rand.map((_, d) => rand[(d - i + 6) % 6])); });
  return m;
}
var HOEKEN = Array.from({ length: 6 }, (_, i) => { let q = STRIJD.hoek, s = 0; for (let j = 0; j < i; j++) [q, s] = [-s, q + s]; return sleutel(q, s); });

// ---------- lezen
const landPad = k => `land/r${samen.strijd.ronde}/${docId(k)}`;
function landOp(k) { const d = samen.boom.land?.['r' + samen.strijd.ronde]?.[docId(k)]; return d && typeof d.v === 'string' && tegels.has(k) ? { v: d.v, n: heel(d.n, 999), w: heel(d.w, 1e9), b: d.b ? 1 : 0 } : null; }
const alHetLand = () => Object.keys(samen.boom.land?.['r' + samen.strijd.ronde] || {}).map(x => x.replace('_', ',')).map(k => [k, landOp(k)]).filter(x => x[1]);
const extraOp = k => { const m = /^m_([a-z]*)_([1-3]?)$/.exec(samen.docs.get(k)?.S || ''); return { m: m && Object.hasOwn(LEGER, m[1]) ? m[1] : null, h: +(m?.[2] || 1) }; }; // legertegel en burchthoogte
const legerOp = k => extraOp(k).m, extraTekst = (m, h) => `m_${m || ''}_${h || ''}`, tegelPad2 = k => { const [q, r] = k.split(',').map(Number); return `tegels/${q + 100 * samen.strijd.ronde}_${r}`; };
const buurK = (k, d) => naast(k, d), isLeger = (k, m, v) => legerOp(k) === m && landOp(k)?.v === v;
const opM = (k, m, v) => m !== 'muur' && DIRS.some((_, d) => isLeger(buurK(k, d), m, v) && isLeger(buurK(k, d + 1), m, v)) ? 1 : 0; // deel van een driehoek
function dekking(k, v, b) { // extra verdediging, los van de soldaten
  const x = extraOp(k); let toren = 0; for (const a of [k, ...DIRS.map((_, d) => buurK(k, d))]) if (isLeger(a, 'toren', v)) toren = Math.max(toren, LEGER.toren.af[opM(a, 'toren', v)]);
  return (b ? STRIJD.hoogte[x.h] : 0) + (x.m === 'muur' ? 4 : 0) + toren + (x.m ? 0 : STRIJD.extra[tegels.get(k).type] || 0);
}
const afweer = (k, l = landOp(k)) => l ? l.n + dekking(k, l.v, l.b) : 0;
const vaart = k => legerOp(k) === 'haven' ? LEGER.haven.ver[opM(k, 'haven', landOp(k)?.v)] : 1;
const spelerNaam = id => id === samen.id ? samen.ik.naam : netteNaam(samen.boom.spelers?.[id]?.naam);
const spelerKleur = id => { if (!inStrijd()) return kleurVan(id); const kl = id === samen.id ? samen.ik.kl : samen.boom.spelers?.[id]?.kl; return STRIJD.kleuren[Number.isInteger(kl) ? kl % 6 : 4] ?? STRIJD.kleuren[4]; };
const isEr = id => { const h = samen.boom.hier?.[id]; return !!h?.ts && Date.now() + samen.scheef - h.ts < STRIJD.weg - 5000; };
const opbouw = id => { const n = id === samen.id ? samen.ik.n : samen.boom.spelers?.[id]?.n; return Math.min(STRIJD.opbouw / 1000, Math.max(0, Math.ceil((getal(n, 0, 1e15) + STRIJD.opbouw - Date.now() - samen.scheef) / 1000))); }; // seconden
const inVrede = id => id === samen.id ? !samen.ik.strijd : samen.boom.spelers?.[id]?.strijd !== true;
function waaromNiet(id) { // null = aanvallen mag
  if (!samen.ik.strijd) return 'Jij speelt in vrede. Zet de strijd aan om iemand aan te vallen.';
  const s = Math.ceil((samen.strijd.vanaf - Date.now()) / 1000); if (s > 0) return `Je kunt over ${s} seconden aanvallen`;
  const zelf = opbouw(samen.id), ander = opbouw(id); if (zelf) return `Eerst opbouwen: over ${zelf} seconden kun je aanvallen`; if (ander) return `${spelerNaam(id)} bouwt nog op, nog ${ander} seconden`;
  if (inVrede(id)) return `${spelerNaam(id)} speelt in vrede, die tegels zijn veilig`;
  return isEr(id) ? null : `${spelerNaam(id)} is er nu niet, die tegels zijn veilig`;
}
const inkomen = land => 1 + Math.floor(land.filter(([, l]) => l.v === samen.id).reduce((a, [k]) => a + (legerOp(k) ? .5 : STRIJD.waarde[tegels.get(k).type] || 1), 0) / 5);

// ---------- zetten. De inhoud wordt pas bepaald als de zet aan de beurt is, met de kaart van dat moment.
const landDoc = (k, v, n, b) => ({ v, n, w: heel(samen.boom.land?.['r' + samen.strijd.ronde]?.[docId(k)]?.w, 1e9) + 1, ...(b ? { b: 1 } : {}) });
function landZet(maak, klaar, ookNiets) { const S = samen, ronde = S.strijd.ronde; bewaarZet([], () => samen === S && S.strijd.ronde === ronde ? maak() : { stop: 1 }).then(goed => { if (samen === S && S.strijd.ronde === ronde && (goed !== null || ookNiets)) klaar(goed); }); }
function trek(van, naar, helft) {
  const S = samen; let uit = null;
  landZet(() => {
    const a = landOp(van), d = landOp(naar); if (!a || a.v !== S.id || !a.n) return { stop: 1 };
    const n = helft ? Math.ceil(a.n / 2) : a.n, eigen = d?.v === S.id; if (hexAfstand(tegels.get(van), tegels.get(naar)) > vaart(van)) return { stop: 1 }; const sterk = eigen ? 0 : afweer(naar, d); if (!eigen && d && (n <= sterk || waaromNiet(d.v))) return { stop: 1 };
    uit = { n, d, eigen, over: eigen ? d.n + n : n - sterk };
    return { [landPad(van)]: landDoc(van, S.id, a.n - n, a.b), [landPad(naar)]: landDoc(naar, S.id, uit.over, d?.b), ...(d?.b && !eigen ? { [tegelPad2(naar) + '/S']: extraTekst(legerOp(naar), 1) } : {}) };
  }, goed => {
    if (!goed) { melding('Net te laat, de kaart was al veranderd'); return; }
    S.strijd.rust.set(naar, Date.now() + STRIJD.rust); if (S.strijd.keus === van) kiesTegel(naar);
    if (uit.eigen) return; strijdOpen(); geluid.noot(era.tegels[tegels.get(naar).type].noot);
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
  const vrij = k => { const l = landOp(k); return !l || l.v === S.id; }, kaal = k => vrij(k) && !tegels.get(k).super && !legerOp(k) && k !== '0,0' && tegels.get(k).type !== 'berg', plek = ver(HOEKEN.filter(k => vrij(k) && ruimte(k) > 2)) || ver([...tegels.keys()].filter(kaal));
  if (!plek) { melding('De kaart is vol. Begin een nieuwe ronde.'); return; }
  landZet(() => { if (!vrij(plek)) return { stop: 1 }; const u = { [landPad(plek)]: landDoc(plek, S.id, 5 + (landOp(plek)?.n || 0), 1), [tegelPad2(plek) + '/S']: extraTekst(null, 1) }; for (const b of buren(tegels.get(plek))) if (b && !landOp(b.k)) u[landPad(b.k)] = landDoc(b.k, S.id, 0); return u; }, goed => {
    if (!goed) { if (poging < 8) setTimeout(() => { if (samen === S && inStrijd() && !mijnBurcht()) zetBurcht(poging + 1); }, 250 + Math.random() * 300); else melding('Je burcht plaatsen lukte niet. Open het spel opnieuw.'); return; }
    S.ik.n = Math.round(Date.now() + S.scheef); bewaarZet([], () => ({}));
    if (!Number.isInteger(S.ik.kl)) { const bezet = Object.entries(S.boom.spelers || {}).filter(([id]) => id !== S.id).map(([, d]) => d?.kl), h = Math.max(0, HOEKEN.indexOf(plek)); S.ik.kl = [0, 1, 2, 3, 4, 5].map(i => (h + i) % 6).find(i => !bezet.includes(i)) ?? h; bewaarZet([], () => ({})); tekenLand(); }
    S.strijd.had = true; strijdOpen(); naarBurcht(); kiesTegel(null); melding('Dit is jouw eiland. Leg je tegel op een open plek aan de rand.');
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

// ---------- tegels leggen: steeds een willekeurige, er komt er elke paar seconden een bij
function vulStrijd() { const B = samen.strijd; while (B.hand.length < 2) { if (!B.zak.length) { B.zak = Object.entries(STRIJD.zak).flatMap(([s, n]) => Array(n).fill(s)); for (let i = B.zak.length; i--;) { const j = Math.floor(Math.random() * (i + 1)); [B.zak[i], B.zak[j]] = [B.zak[j], B.zak[i]]; } } const s = B.zak.shift(), m = STRIJD.meng[s]; B.hand.push(m && Math.random() < .35 ? s + '+' + m[Math.floor(Math.random() * m.length)] : s); } hand[0] = LEGER[B.hand[0]] ? 'weide' : B.hand[0]; }
function strijdOpen() { // open plekken: alleen aan je eigen land
  const nu = new Set(); for (const [k, l] of alHetLand()) if (l.v === samen.id) DIRS.forEach((_, d) => { const b = buurK(k, d); if (!tegels.has(b) && Math.max(...b.split(',').map(x => Math.abs(+x))) <= STRIJD.verst) nu.add(b); });
  for (const [k, s] of [...open]) if (!nu.has(k)) { s.pool.weg(s.id); open.delete(k); } for (const k of nu) if (!open.has(k)) { const [x, z] = midden(...k.split(',').map(Number)); open.set(k, plaats(P.ring, x, -.02, z)); }
  if (proefT && !open.has(proefT.t.k)) wisProef();
}
function legStrijd(q, r, rot) {
  const S = samen, B = S.strijd, k = sleutel(q, r), wat = B.hand[0], m = LEGER[wat] ? wat : null, type = m ? 'weide' : wat; if (B.tegels < 1) { melding('Je volgende tegel komt er zo aan'); return; }
  B.tegels--; B.hand.shift(); vulStrijd(); toonStrijd(); bewaarGoud(); let burcht = false;
  landZet(() => {
    if (tegels.has(k) || !DIRS.some((_, d) => landOp(buurK(k, d))?.v === S.id)) return { stop: 1 };
    burcht = m === 'muur' && DIRS.some((_, d) => [d, d + 1].every(i => { const b = buurK(k, i); return isLeger(b, 'muur', S.id) && !landOp(b).b; }));
    return { [tegelPad2(k)]: { t: type, d: rot ?? 0, v: S.id, ...(m ? { S: extraTekst(m, burcht ? 1 : 0) } : {}) }, [landPad(k)]: landDoc(k, S.id, burcht ? 2 : 0, burcht) };
  }, goed => {
    if (!goed) { B.tegels++; B.hand.unshift(wat); vulStrijd(); toonStrijd(); melding('Hier was net iemand anders eerder. Je krijgt je tegel terug.'); return; }
    geluid.noot(m ? 1 : era.tegels[delen(type)[0]].noot); if (m) { if (burcht || opM(k, m, S.id)) { geluid.klaar(); melding(LEGER[m].op); } } else beloon(k, type);
  }, true);
}
function beloon(k, type) { // natuurtegels: een driehoek en vijf aan elkaar leveren goud op
  const S = samen, B = S.strijd, t = tegels.get(k); if (!t) return; let goud = 0; const zin = [];
  for (const s of delen(type)) {
    const mijn = x => { const u = tegels.get(x); return is(u, s) && !legerOp(x) && landOp(x)?.v === S.id; }, g = new Set([k]); for (const a of g) DIRS.forEach((_, d) => { const b = buurK(a, d); if (mijn(b)) g.add(b); });
    const kan = [...g].filter(x => !tegels.get(x).super && !landOp(x).b && x !== '0,0');
    if (Math.floor(g.size / 5) > [...g].filter(x => tegels.get(x).super === s).length && kan.length) { const x = kan.sort((a, b) => !!tegels.get(a).deel - !!tegels.get(b).deel)[0]; goud += STRIJD.vijf; zin.push(`Supertegel: ${era.tegels[s].vijf}!`); bewaarZet([], () => samen === S && S.strijd === B && !legerOp(x) && !landOp(x)?.b ? { [tegelPad2(x) + '/S']: s } : { stop: 1 }); }
    else if (DIRS.some((_, d) => mijn(buurK(k, d)) && mijn(buurK(k, d + 1)))) { goud += STRIJD.driehoek; zin.push(`Driehoek van ${era.tegels[s].naam.toLowerCase()}!`); }
  }
  if (goud) { B.goud += goud; geluid.klaar(); melding(`${zin.join(' ')} +${goud} goud`); toonStrijd(); }
}
const bouwKost = () => { const k = samen.strijd.keus, l = k && landOp(k); if (l?.v !== samen.id) return null; if (l.b) { const h = extraOp(k).h; return h < 3 ? { k, kost: STRIJD.uitbouw[h + 1], h: h + 1, tekst: 'Burcht uitbouwen' } : null; } return tegels.get(k).super || legerOp(k) || k === '0,0' || tegels.get(k).type === 'berg' ? null : { k, kost: STRIJD.burcht, h: 1, tekst: 'Burcht bouwen' }; };
function bouwBurcht() {
  const S = samen, B = S.strijd, w = bouwKost(); if (!w) return; if (B.goud < w.kost) { melding(`Hiervoor heb je ${w.kost} goud nodig`); return; } B.goud -= w.kost; toonStrijd();
  landZet(() => { const l = landOp(w.k); return l?.v === S.id && !!l.b === w.h > 1 ? { [landPad(w.k)]: landDoc(w.k, S.id, l.n, 1), [tegelPad2(w.k) + '/S']: extraTekst(legerOp(w.k), w.h) } : { stop: 1 }; },
    goed => { if (!goed) { B.goud += w.kost; toonStrijd(); melding('Bouwen lukte net niet'); return; } geluid.klaar(); tekenDoelen(); melding(w.h > 1 ? `Je burcht verdedigt nu met ${STRIJD.hoogte[w.h]} extra` : 'Er staat een nieuwe burcht'); }, true);
}
// Kazernes en katapulten werken vanzelf, zolang de eigenaar in het spel is.
function vanzelf(dt) {
  const S = samen, B = S.strijd, beurt = (k, d) => { const u = (B.klok.get(k) || 0) + dt; B.klok.set(k, u >= d ? 0 : u); return u >= d; }, groei = [], schot = [];
  for (const [k, l] of alHetLand()) if (l.v === S.id) { const m = legerOp(k); if (m === 'kazerne') { const o = opM(k, m, S.id); if (l.n < LEGER.kazerne.max[o] && beurt(k, LEGER.kazerne.elke[o])) groei.push(k); } else if (m === 'katapult') { const o = opM(k, m, S.id); if (beurt(k, LEGER.katapult.elke[o])) schot.push([k, o]); } }
  if (groei.length) landZet(() => { const u = {}; for (const k of groei) { const l = landOp(k); if (l?.v === S.id) u[landPad(k)] = landDoc(k, S.id, Math.min(999, l.n + 1), l.b); } return Object.keys(u).length ? u : { stop: 1 }; }, () => { });
  for (const [k, o] of schot) { const t = tegels.get(k), doel = () => alHetLand().filter(([a, l]) => l.v !== S.id && l.n && hexAfstand(t, tegels.get(a)) <= LEGER.katapult.ver[o] && !waaromNiet(l.v)).sort((a, b) => b[1].n - a[1].n)[0]; if (doel()) landZet(() => { const d = doel(); return d && landOp(k)?.v === S.id ? { [landPad(d[0])]: landDoc(d[0], d[1].v, Math.max(0, d[1].n - LEGER.katapult.raakt[o]), d[1].b) } : { stop: 1 }; }, () => { }); }
}

// ---------- aanraken
function kiesTegel(k) { samen.strijd.keus = k; tekenDoelen(); toonStrijd(); }
function tikStrijd(k) {
  const B = samen.strijd, van = B.keus, a = van && landOp(van), d = landOp(k); if (open.has(k)) { if (B.keus) kiesTegel(null); if (B.tegels < 1) melding('Je volgende tegel komt er zo aan'); else if (proefT?.t.k === k) leg(); else zetProef(...k.split(',').map(Number)); return; } wisProef(); if (!tegels.has(k)) { kiesTegel(null); return; }
  if (van && van !== k && a?.v === samen.id && a.n && hexAfstand(tegels.get(van), tegels.get(k)) <= vaart(van)) {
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
    burcht: mk(box(.62, .26, .62, 0xc9c3b4, 0, 0, 0), box(.36, .52, .36, 0xdad4c4, 0, 0, 0), ...[-1, 1].flatMap(x => [-1, 1].flatMap(z => [cil(.1, .12, .42, 8, 0xb9b3a5, x * .31, 0, z * .31), cil(.13, .13, .05, 8, 0xdad4c4, x * .31, .42, z * .31)])), box(.16, .18, .03, 0x5b3d2a, 0, 0, .32), cil(.012, .012, .34, 5, 0x5b3d2a, 0, .52, 0)),
    hoog2: mk(...[-1, 1].flatMap(x => [-1, 1].map(z => cil(0, .16, .24, 8, 0x4f7f8f, x * .31, .47, z * .31))), box(.4, .08, .4, 0xc9c3b4, 0, .5, 0)),
    hoog3: mk(...rondom(6, .72, (x, z) => [cil(.09, .11, .3, 7, 0xb9b3a5, x, 0, z), cil(0, .13, .18, 7, ROOD, x, .3, z)])),
    boot: mk(box(.5, .1, .9, 0x7a4e2f, 0, -.05, 0), box(.36, .08, 1.1, 0x8a5a3b, 0, -.05, 0), cil(.02, .02, .7, 5, HOUT, 0, 0, 0), box(.4, .36, .02, 0xfff8e6, 0, .3, .02)),
    steen: mk(bol(.09, 0x7f8a8f, 0, 0, 0)),
    kazerne: mk(box(.62, .24, .4, 0xd9c9a6, 0, 0, 0), dak(.5, .24, .7, 0xa8432f, 0, .24, 0, Math.PI / 2), box(.13, .17, .02, 0x4a3524, 0, 0, .2), box(.34, .02, .02, HOUT, 0, .16, .42), ...[-.12, 0, .12].map(x => cil(.009, .009, .32, 4, 0x8d969c, x, 0, .43, -.12)), cil(.1, .1, .03, 8, 0xc94f3d, -.36, .05, .33, 1.2)),
    haven: mk(box(.34, .06, .95, 0x9c6b43, -.24, .02, 0), ...[-.4, 0, .4].flatMap(z => [cil(.03, .03, .18, 6, HOUT, -.42, 0, z), cil(.03, .03, .18, 6, HOUT, -.06, 0, z)]), box(.2, .1, .52, 0x7a4e2f, .24, .03, 0), box(.13, .08, .68, 0x8a5a3b, .24, .05, 0), cil(.015, .015, .62, 5, HOUT, .24, .08, 0), box(.3, .3, .015, 0xfff8e6, .24, .34, .02), box(.14, .12, .14, LICHTHOUT, -.24, .08, .26)),
    katapult: mk(box(.09, .07, .6, HOUT, -.16, .1, 0), box(.09, .07, .6, HOUT, .16, .1, 0), box(.4, .06, .07, LICHTHOUT, 0, .12, .2), box(.4, .06, .07, LICHTHOUT, 0, .12, -.2), ...[-.23, .23].flatMap(x => [-.2, .2].map(z => deel(new THREE.CylinderGeometry(.1, .1, .05, 9), 0x5b3d2a, x, .1, z, 0, 0, Math.PI / 2))), box(.05, .34, .05, HOUT, -.16, .14, .02), box(.05, .34, .05, HOUT, .16, .14, .02), box(.05, .62, .05, LICHTHOUT, 0, .18, .16, -.75), cil(.1, .06, .07, 8, 0x5b3d2a, 0, .6, -.3), bol(.075, 0x7f8a8f, 0, .7, -.3)),
    muur: mk(...DIRS.flatMap((_, i) => { const a = -i * Math.PI / 3, x = Math.cos(a) * .7, z = Math.sin(a) * .7; return [box(.12, .26, .8, 0xb9b3a5, x, 0, z, 0, -a), ...[-.28, 0, .28].map(o => box(.13, .08, .14, 0xdad4c4, x - Math.sin(a) * o, .26, z + Math.cos(a) * o, 0, -a))]; })),
    toren: mk(cil(.2, .26, .7, 9, 0xc9c3b4, 0, 0, 0), cil(.28, .22, .1, 9, 0xdad4c4, 0, .7, 0), ...rondom(6, .23, (x, z) => box(.08, .08, .08, 0xdad4c4, x, .8, z)), cil(0, .24, .34, 9, 0x3f6f8a, 0, .86, 0), box(.1, .15, .02, 0x4a3524, 0, 0, .25)) };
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
    const t = tegels.get(k), l = t && landOp(k), c = l && spelerKleur(l.v), x = l && extraOp(k), sterk = x?.m && opM(k, x.m, l.v), teken = l ? [c, l.n, l.b, x.m, l.b && x.h, sterk].join() : ''; const bezet = !!(l && (l.b || x.m)); if (t && !!t.bezet !== bezet) { t.bezet = bezet; const loopt = animaties.has(t); kleed(t); if (loopt) animaties.add(t); if (bezet) zetDier(t, null); }
    let g = LAND.get(k); if ((g?.userData.teken ?? '') === teken) continue;
    const was = g?.userData || { n: 0 }; if (l) { if (l.v === was.v ? l.n > was.n : l.n) meer.push([k, l.v]); } if (was.v && (!l || l.v !== was.v || l.n < was.n)) minder.push([k, was.v, l?.v === was.v]);
    if (g) { scene.remove(g); LAND.delete(k); } if (!l) continue; const K = kleurGeos(c);
    g = new THREE.Group(); g.position.set(t.x, 0, t.z); g.userData = { teken, n: l.n, v: l.v }; const rand = new THREE.Mesh(G.rand, K.mat); rand.position.y = .035; g.add(rand);
    if (l.b) { const b = new THREE.Mesh(G.burcht, MAT), v = new THREE.Mesh(K.vlag, MAT); b.castShadow = true; v.position.y = 0; g.add(b, v); if (x.h > 1) g.add(new THREE.Mesh(G.hoog2, MAT)); if (x.h > 2) g.add(new THREE.Mesh(G.hoog3, MAT)); }
    if (x.m && !(l.b && x.m !== 'muur')) { const e = new THREE.Mesh(G[x.m], MAT); e.castShadow = true; if (sterk) e.scale.set(1.12, 1.4, 1.12); g.add(e); if (sterk) { const r = rand.clone(); r.scale.setScalar(.84); g.add(r); } }
    const leger = new THREE.Group(); g.add(leger); g.userData.leger = leger;
    for (let i = 0; i < Math.min(l.n, 6); i++) { const m = new THREE.Mesh(K.man, MAT); m.castShadow = true; m.scale.setScalar(.95); m.position.set(PLEKKEN[i][0], 0, PLEKKEN[i][1]); leger.add(m); }
    if (l.n) { const s = new THREE.Sprite(getal3d(l.n, c)); s.scale.set(.62, .35, 1); s.position.y = l.b || x.m === 'toren' ? 1.3 : x.m ? .85 : t.type === 'berg' || t.type === 'bos' || t.type === 'dorp' ? 1 : .68; s.renderOrder = 9; leger.add(s); }
    scene.add(g); LAND.set(k, g);
  }
  if (!rustig) for (const [k, v] of meer) { const bij = tegels.get(k), van = minder.find(([a, w]) => w === v && a !== k && hexAfstand(tegels.get(a), bij) <= 9); if (van) { const a = tegels.get(van[0]), L = LAND.get(k).userData; L.u = 0; L.dx = a.x - bij.x; L.dz = a.z - bij.z; van.weg = 1; if (hexAfstand(a, bij) > 1) { L.boot = new THREE.Mesh(G.boot, MAT); L.boot.rotation.y = Math.atan2(-L.dx, -L.dz); L.leger.add(L.boot); } L.duur = .55 * Math.max(1, hexAfstand(a, bij) * .6); L.leger.children.forEach(m => { if (m.isMesh) m.rotation.y = Math.atan2(-L.dx, -L.dz); }); } }
  if (!rustig) for (const m of minder) if (m[2] && !m.weg) { const t = tegels.get(m[0]), van = alHetLand().find(([k, l]) => l.v !== m[1] && legerOp(k) === 'katapult' && hexAfstand(t, tegels.get(k)) <= 3); if (van) { const a = tegels.get(van[0]), s = new THREE.Mesh(G.steen, MAT); scene.add(s); STENEN.push({ s, a, t, u: 0 }); } }
}
const STENEN = [];
function tekenDoelen() {
  DOEL.splice(0).forEach(m => { scene.remove(m); m.material.dispose(); }); if (!inStrijd()) return; const k = samen.strijd.keus, l = k && landOp(k), t = k && tegels.get(k); if (!t) return;
  const zet = (t, c, o) => { const m = new THREE.Mesh(landGeos().vlak, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })); m.position.set(t.x, .05, t.z); scene.add(m); DOEL.push(m); };
  zet(t, 0xffffff, .5); if (l?.v !== samen.id || !l.n) return; const n = samen.strijd.helft ? Math.ceil(l.n / 2) : l.n;
  const ver = vaart(k); for (const b of ver === 1 ? buren(t) : [...tegels.values()].filter(b => b !== t && hexAfstand(b, t) <= ver)) if (b) { const d = landOp(b.k); if (!d || d.v === samen.id) zet(b, d ? 0xeaf6e4 : 0xffd65c, d ? .22 : .42); else if (!waaromNiet(d.v)) zet(b, n > afweer(b.k, d) ? 0xff5a3c : 0x39443f, .5); }
}
function beweegLand(dt, tijd) {
  if (!inStrijd()) return; for (const g of LAND.values()) { const L = g.userData; if (L.u === undefined) continue; L.u = Math.min(1, L.u + dt / L.duur); const f = 1 - L.u * L.u * (3 - 2 * L.u); L.leger.position.set(L.dx * f, Math.abs(Math.sin(L.u * 12)) * .05 * (L.u < 1), L.dz * f); if (L.u === 1) { delete L.u; if (L.boot) { L.leger.remove(L.boot); delete L.boot; } } }
  for (let i = STENEN.length; i--;) { const o = STENEN[i]; o.u += dt / .8; if (o.u >= 1) { scene.remove(o.s); STENEN.splice(i, 1); geluid.tik('val', o.t); continue; } o.s.position.set(o.a.x + (o.t.x - o.a.x) * o.u, .5 + Math.sin(o.u * Math.PI) * 1.3, o.a.z + (o.t.z - o.a.z) * o.u); }
  for (const m of DOEL) m.position.y = .05 + (rustig ? 0 : Math.sin(tijd * 3) * .012);
  const B = samen.strijd; if (document.hidden || !mijnBurcht()) return; if ((B.seconde += dt) >= .5) { vanzelf(B.seconde); B.seconde = 0; }
  const op = opbouw(samen.id); if (op !== B.op) { if (!op && B.op) { melding('De opbouwtijd is voorbij, nu kan er gevochten worden'); geluid.klaar(); tekenDoelen(); } B.op = op; $('st-tijd').textContent = op ? `Opbouwen: nog ${op} s` : ''; }
  if (B.tegels < STRIJD.tegelMax && (B.tegelT += dt) >= STRIJD.tegelTijd) { B.tegelT = 0; B.tegels++; toonStrijd(); }
  if ((B.tel += dt) >= STRIJD.elke) { B.tel = 0; { B.goud = Math.min(9999, B.goud + inkomen(alHetLand())); toonStrijd(); bewaarGoud(); } tekenDoelen(); }
}

// ---------- scherm
const goudSleutel = S => samenSleutel(S.code) + '-goud';
function bewaarGoud() { const S = samen; try { localStorage.setItem(goudSleutel(S), JSON.stringify([S.strijd.ronde, S.strijd.goud, S.strijd.tegels, S.strijd.hand])); } catch { } }
const strijdBeeld = h => beelden[LEGER[h] ? 'm_' + h : h];
function toonStrijd() {
  if (!inStrijd()) return; const S = samen, B = S.strijd, land = alHetLand(), mijn = land.filter(([, l]) => l.v === S.id).length, k = B.keus, t = k && tegels.get(k), l = k && landOp(k), h = B.hand[0], H = LEGER[h];
  $('st-goud').textContent = B.goud; $('st-bij').textContent = `+${inkomen(land)}`; $('st-land').textContent = mijn;
  $('st-beeld').src = strijdBeeld(h); $('st-straks').src = strijdBeeld(B.hand[1]); $('st-over').textContent = B.tegels; $('st-kaart').classList.toggle('op', !B.tegels); $('st-kaart').setAttribute('aria-label', `Je tegel: ${H?.naam || tegelNaam(h)}. ${B.tegels} klaar om te leggen.`);
  const m = t && legerOp(k), plus = t && l ? dekking(k, l.v, l.b) : t ? STRIJD.extra[t.type] || 0 : 0, man = n => `${n} ${n === 1 ? 'soldaat' : 'soldaten'}`;
  $('st-naam').textContent = !t ? (H?.naam || tegelNaam(h)) : l?.b ? `Burcht van ${l.v === S.id ? 'jou' : spelerNaam(l.v)}` : m ? LEGER[m].naam : tegelNaam(t.type + (t.deel ? '+' + t.deel : ''));
  $('st-tekst').textContent = !t ? (H ? `${H.soort}: ${H.tekst[0].toLowerCase()}${H.tekst.slice(1)}` : `Land: ${delen(h).some(s => STRIJD.waarde[s]) ? 'levert extra goud op' : STRIJD.extra[delen(h)[0]] ? `verdedigt met ${STRIJD.extra[delen(h)[0]]} extra` : 'levert goud op'}. Driehoek: +${STRIJD.driehoek} goud.`)
    : (!l ? 'Van niemand, vrij om in te nemen' : l.v === S.id ? `Van jou, ${man(l.n)}` : `Van ${spelerNaam(l.v)}, ${man(l.n)}`) + (plus ? `. Verdediging +${plus}.` : '.') + (m === 'haven' && l?.v === S.id ? ` Vaart ${vaart(k)} tegels ver.` : '');
  const w = bouwKost(); $('st-een').disabled = B.goud < STRIJD.soldaat; $('st-vijf').disabled = B.goud < STRIJD.soldaat * 5; $('st-helft').innerHTML = B.helft ? 'Stuur helft' : 'Stuur alles';
  $('st-bouw').hidden = !w; $('st-vijf').hidden = !!w; if (w) { $('st-bouw').innerHTML = `${w.tekst}<small>${w.kost} goud</small>`; $('st-bouw').disabled = B.goud < w.kost; }
  const b = $('st-vrede'); b.textContent = S.ik.strijd ? 'Strijd aan' : 'Vrede'; b.setAttribute('aria-label', S.ik.strijd ? 'De strijd is aan. Tik voor vrede.' : 'Je speelt in vrede. Tik om de strijd aan te zetten.'); b.classList.toggle('vrede', !S.ik.strijd);
}
function strijdScherm(soort, wie) {
  const naam = spelerNaam(wie), T = { gewonnen: ['Jij wint deze ronde!', `Je hebt de burcht van ${naam} veroverd en er staat geen andere burcht meer.`, 'Verder spelen'], verloren: ['Je burcht is veroverd', `${naam} heeft je burcht ingenomen. Je overgebleven tegels houd je, en je kunt meteen opnieuw beginnen op een vrij eiland.`, 'Nieuwe burcht bouwen'] }[soort];
  $('sd-titel').textContent = T[0]; $('sd-tekst').textContent = T[1]; $('sd-ja').textContent = T[2]; $('sd-ja').dataset.doe = soort === 'verloren' ? 'herbouw' : 'strijddicht'; document.querySelectorAll('dialog[open]').forEach(d => d.close()); $('d-strijd').showModal();
}
// Nieuws uit de opslag: tegels die van eigenaar of aantal veranderden, of een nieuwe ronde.
function strijdNieuws(land, raak) {
  const S = samen, B = S.strijd, r = heel(S.boom.ronde) || 1; if (r !== B.ronde) { beginRonde(r, true); return; }
  if (raak.size) verzoen(raak); if (!land.size && !raak.size) return; const ks = [...land].filter(k => tegels.has(k)); let kwijt = null;
  for (const k of ks) { const was = LAND.get(k)?.userData.v, l = landOp(k); if (was === S.id && l && l.v !== S.id) kwijt = l.v; }
  tekenLand(); strijdOpen(); tekenDoelen(); toonStrijd(); toonSpelers();
  if (kwijt) { if (B.had && !mijnBurcht()) { B.had = false; strijdScherm('verloren', kwijt); } else { melding(`${spelerNaam(kwijt)} heeft een tegel van je veroverd`); geluid.toon(196, .14, .4, 'sine', 0, 130); } }
}
function wisLand() { LAND.forEach(g => scene.remove(g)); LAND.clear(); DOEL.splice(0).forEach(m => { scene.remove(m); m.material.dispose(); }); STENEN.splice(0).forEach(o => scene.remove(o.s)); }
function maakStrijd(S) { // hangt de strijd aan een wereld die net geladen is
  const ronde = heel(S.boom.ronde) || 1, g = lees(goudSleutel(S)); S.basis = strijdKaart(S.code, ronde); S.strijd = { ronde, goud: Array.isArray(g) && g[0] === ronde ? heel(g[1], 9999) : STRIJD.begingoud, tegels: Array.isArray(g) && g[0] === ronde ? heel(g[2], STRIJD.tegelMax) : STRIJD.tegelBegin, hand: Array.isArray(g?.[3]) && g[0] === ronde ? g[3].filter(h => typeof h === 'string' && (Object.hasOwn(LEGER, h) || geldig(h))).slice(0, 2) : STRIJD.eerst.slice(), zak: [], tegelT: 0, seconde: 0, klok: new Map(), tel: 0, keus: null, helft: false, rust: new Map(), vanaf: 0, had: false };
  S.leesTegels();
  S.stop.push(() => { wisLand(); toonStrijdDelen(false); });
}
function toonStrijdDelen(aan) { document.body.classList.toggle('strijd', aan); for (const id of ['strijd-stand', 'p-strijd', 'menu-strijd']) $(id).hidden = !aan; for (const id of ['voorraad', 'standen', 'menu-regels']) $(id).hidden = aan; }
function beginStrijd() { toonStrijdDelen(true); vulStrijd(); tekenLand(); wens.d = 17;
  if (Object.keys(samen.boom.land?.['r' + samen.strijd.ronde] || {}).some(x => !tegels.has(x.replace('_', ',')))) { nieuweRonde(); return; } // kaart uit een oudere versie van het spel
  const k = mijnBurcht(); if (k) { samen.strijd.had = true; strijdOpen(); kiesTegel(null); naarBurcht(); } else zetBurcht(); toonStrijd(); }
function beginRonde(r) {
  const S = samen; wisLand(); document.querySelectorAll('dialog[open]').forEach(d => d.close()); S.basis = strijdKaart(S.code, r); Object.assign(S.strijd, { ronde: r, goud: STRIJD.begingoud, tegels: STRIJD.tegelBegin, hand: STRIJD.eerst.slice(), zak: [], keus: null, had: false }); S.strijd.rust.clear(); S.strijd.klok.clear(); S.leesTegels(); opnieuw(strijdWereld(S)); zetStand('strijd'); verzoen(new Set([...S.basis.keys(), ...S.docs.keys()]), true); beginStrijd(); melding(`Ronde ${r} begint`);
}
const strijdWereld = S => ({ v: 1, voorraad: {}, hand: [], gevonden: [...gevonden], punten: {}, tegels: [...S.basis.values()].map(t => [t.q, t.r, t.type, t.g ? { H: [['kamp', 0, 1, {}]] } : {}]) });
