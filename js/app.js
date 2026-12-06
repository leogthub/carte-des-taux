// Programme principal du site : carte, fiches pays, actualités et récap du jour.
import { PAYS } from "./pays.js";

// ---------- Réglages ----------
const PALIERS = [1, 2, 3, 4, 5, 7, 10, 15]; // bornes de la légende, en %
const COULEURS = ["#1f4e63", "#22707c", "#2e9487", "#69b38a", "#b8c978", "#e8c15a", "#f09a3e", "#e8683a", "#d23c3c"];
const REGIONS = {
  "Europe": ["XM", "GB", "CH", "NO", "SE", "DK", "IS", "PL", "CZ", "HU", "RO", "RS", "MK", "TR", "RU"],
  "Amériques": ["US", "CA", "BR", "MX", "CL", "CO", "PE", "AR"],
  "Asie-Pacifique": ["JP", "CN", "IN", "AU", "NZ", "KR", "HK", "ID", "MY", "PH", "TH"],
  "Moyen-Orient & Afrique": ["IL", "SA", "KW", "ZA", "MA"],
};
const NOMS_10A = { FR: "France (OAT)", DE: "Allemagne (Bund)", IT: "Italie (BTP)", ES: "Espagne (Bonos)" };
const MATURITES = ["3M", "2A", "5A", "10A", "30A"];
const LIB_MAT = { "3M": "3 mois", "2A": "2 ans", "5A": "5 ans", "10A": "10 ans", "30A": "30 ans" };

// ---------- Petits outils de mise en forme ----------
const pct = (x, n = 2) => x == null ? "–" : x.toLocaleString("fr-FR", { minimumFractionDigits: n, maximumFractionDigits: n }) + " %";
const pb = (x) => x == null ? "–" : (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(Math.round(x * 100)) + " pb";
const sens = (x) => x == null || Math.abs(x) < 0.005 ? "stable" : x > 0 ? "hausse" : "baisse";
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
function dateFr(d) {
  if (!d) return "–";
  const [a, m, j] = d.split("-");
  return j ? `${+j} ${MOIS[+m - 1]} ${a}` : `${MOIS[+m - 1]} ${a}`;
}
function ilYa(iso) {
  const min = Math.round((Date.now() - new Date(iso)) / 6e4);
  if (min < 60) return `il y a ${Math.max(min, 1)} min`;
  if (min < 1440) return `il y a ${Math.round(min / 60)} h`;
  const j = Math.round(min / 1440);
  return j === 1 ? "hier" : `il y a ${j} j`;
}
const echapper = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const couleur = (x) => COULEURS[PALIERS.findIndex((p) => x < p) === -1 ? PALIERS.length : PALIERS.findIndex((p) => x < p)];
// La Fed fixe une fourchette : la BRI donne son milieu, on réaffiche la fourchette.
const afficheTaux = (code, x) => code === "US" ? `${pct(x - 0.125)}`.replace(" %", "") + "–" + pct(x + 0.125) : pct(x);

// ---------- Chargement des données ----------
const [taux, actus, monde] = await Promise.all([
  fetch("data/taux.json").then((r) => r.json()),
  fetch("data/actualites.json").then((r) => r.json()),
  fetch("https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json").then((r) => r.json()),
]);
const D = taux.directeurs;
const E = taux.etat;
const CODES = Object.keys(PAYS).filter((c) => D[c]);
const isoVersCode = {};
for (const c of CODES) for (const iso of PAYS[c].iso) isoVersCode[iso] = c;

document.getElementById("maj").innerHTML =
  `Mise à jour<br>${new Date(taux.miseAJour).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })}`;

// ---------- Bandeau des principaux taux ----------
const bandeau = document.getElementById("bandeau");
bandeau.innerHTML = CODES.filter((c) => PAYS[c].principal).map((c) => {
  const v = D[c].variation12m;
  return `<button class="tic" data-code="${c}"><b>${PAYS[c].banque}</b><span class="val">${afficheTaux(c, D[c].actuel)}</span>` +
    `<span class="${sens(v)}" title="Variation sur 12 mois">${pb(v)}</span></button>`;
}).join("");
bandeau.addEventListener("click", (e) => { const b = e.target.closest(".tic"); if (b) ouvrirFiche(b.dataset.code, true); });

// ---------- Carte ----------
const carte = L.map("carte", { worldCopyJump: false, minZoom: 1.5, maxZoom: 6, zoomSnap: 0.25, attributionControl: true,
  maxBounds: [[-70, -200], [85, 200]] });
carte.attributionControl.setPrefix("").addAttribution("Fond : Natural Earth · Données : BRI, BCE, FRED");
const largeur = document.getElementById("carte").clientWidth;
carte.setView([28, 12], largeur < 600 ? 1.5 : largeur < 1000 ? 2 : 2.25);

const pays = topojson.feature(monde, monde.objects.countries).features.filter((f) => f.id !== "010"); // sans l'Antarctique
// Les pays à cheval sur la ligne de changement de date (Russie, Fidji) dessinent sinon une bande sur toute la carte.
function deroulerAnneau(anneau) {
  for (let i = 1; i < anneau.length; i++) {
    while (anneau[i][0] - anneau[i - 1][0] > 180) anneau[i][0] -= 360;
    while (anneau[i][0] - anneau[i - 1][0] < -180) anneau[i][0] += 360;
  }
}
for (const f of pays) {
  const g = f.geometry;
  if (!g) continue;
  const polygones = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
  polygones.forEach((poly) => poly.forEach(deroulerAnneau));
}
const calques = {}; // code -> liste de calques Leaflet
let selection = null;

function style(f) {
  const code = isoVersCode[f.id];
  if (!code) return { color: "#0a0d12", weight: 0.5, fillColor: "#1a212c", fillOpacity: 1 };
  return { color: "#0a0d12", weight: 0.6, fillColor: couleur(D[code].actuel), fillOpacity: code === selection || !selection ? 0.95 : 0.55 };
}

const couche = L.geoJSON(pays, {
  style,
  onEachFeature(f, calque) {
    const code = isoVersCode[f.id];
    if (!code) {
      calque.bindTooltip(`${f.properties.name} · non couvert`, { className: "info-pays", sticky: true });
      return;
    }
    (calques[code] ??= []).push(calque);
    const p = PAYS[code];
    const nom = code === "XM" ? `${f.properties.name} · zone euro` : p.nom;
    calque.bindTooltip(`<b>${echapper(nom)}</b><br>${p.banque} : ${afficheTaux(code, D[code].actuel)}`,
      { className: "info-pays", sticky: true });
    calque.on({
      mouseover: () => calques[code].forEach((c) => c.setStyle({ weight: 1.6, color: "#f5a524" })),
      mouseout: () => calques[code].forEach((c) => c.setStyle({ weight: 0.6, color: "#0a0d12" })),
      click: () => ouvrirFiche(code, true),
    });
  },
}).addTo(carte);

// Légende
document.getElementById("legende").innerHTML = `<div class="titre">Taux directeur</div><div class="echelle">` +
  COULEURS.map((c, i) => `<div class="case"><i style="background:${c}"></i>${i === 0 ? "<1" : i === COULEURS.length - 1 ? "15+" : PALIERS[i - 1]}</div>`).join("") +
  `</div>`;

function centrerSur(code) {
  const groupe = L.featureGroup(code === "XM" ? calques.XM.filter((c) => ["276", "380", "724", "528", "040"].includes(c.feature.id)) : calques[code]);
  const ecranEtroit = window.innerWidth < 820;
  carte.flyToBounds(groupe.getBounds(), { paddingTopLeft: [20, 20], paddingBottomRight: [ecranEtroit ? 20 : 480, 20], maxZoom: 3.25, duration: 0.8 });
}

// ---------- Fiche pays ----------
const fiche = document.getElementById("fiche");
const contenuFiche = document.getElementById("contenu-fiche");
let graphiques = [];
document.getElementById("fermer").addEventListener("click", fermerFiche);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") fermerFiche(); });

function fermerFiche() {
  fiche.hidden = true;
  selection = null;
  couche.setStyle(style);
  document.querySelectorAll(".tic.actif").forEach((b) => b.classList.remove("actif"));
}

// Les 3 lignes de récap, calculées à partir des chiffres.
function recap(code) {
  const d = D[code], p = PAYS[code], e = E[code];
  const lignes = [];
  if (d.depuis && d.dernierMouvement) {
    lignes.push(`${p.banque} : ${afficheTaux(code, d.actuel)}. Dernier mouvement le ${dateFr(d.depuis)} ` +
      `(${d.dernierMouvement > 0 ? "hausse" : "baisse"} de ${Math.abs(Math.round(d.dernierMouvement * 100))} pb).`);
  } else {
    lignes.push(`${p.banque} : ${afficheTaux(code, d.actuel)}, sans changement depuis au moins 2016.`);
  }
  const h = d.historique.slice(-120);
  const max = h.reduce((a, b) => (b[1] > a[1] ? b : a), h[0]);
  const v = d.variation12m;
  lignes.push((v == null ? "" : Math.abs(v) < 0.005 ? "Inchangé sur un an" : `Sur un an : ${v > 0 ? "hausse" : "baisse"} de ${Math.abs(Math.round(v * 100))} pb`) +
    `. Plus haut sur 10 ans : ${afficheTaux(code, max[1])} (${dateFr(max[0])}).`);
  if (e?.courbe?.["2A"] != null && e.courbe["10A"] != null) {
    const pente = e.courbe["10A"] - e.courbe["2A"];
    let l = `Pente 2–10 ans : ${pb(pente)} (courbe ${pente < -0.05 ? "inversée" : pente < 0.25 ? "plate" : "pentue"})`;
    if (code === "XM" && e.dixAnsParPays?.FR && e.dixAnsParPays?.DE) {
      l += `. Écart OAT–Bund à 10 ans : ${pb(e.dixAnsParPays.FR.valeur - e.dixAnsParPays.DE.valeur)}`;
    }
    lignes.push(l + ".");
  } else if (e?.courbe?.["10A"] != null) {
    lignes.push(`Emprunt d'État à 10 ans : ${pct(e.courbe["10A"])} (${dateFr(e.date)}), soit ${pb(e.courbe["10A"] - d.actuel)} au-dessus du taux directeur.`);
  } else {
    lignes.push("Pas de taux d'État gratuit et fiable pour ce pays dans cette version.");
  }
  return lignes;
}

function ouvrirFiche(code, centrer = false) {
  const d = D[code], p = PAYS[code], e = E[code];
  selection = code;
  couche.setStyle(style);
  document.querySelectorAll(".tic").forEach((b) => b.classList.toggle("actif", b.dataset.code === code));
  if (centrer) centrerSur(code);
  basculer("carte");

  const courbeOk = e && MATURITES.filter((m) => e.courbe?.[m] != null).length >= 2;
  const annonces = actus.articles.filter((a) => a.pays === code).slice(0, 3);

  let html = `
    <div class="surtitre">${code === "XM" ? "Zone euro · 21 pays" : "Banque centrale"} · ${echapper(p.banque)}</div>
    <h2>${echapper(p.nom)}</h2>
    <div class="chiffre">
      <span class="gros">${afficheTaux(code, d.actuel)}</span>
      <span class="detail">taux directeur au ${dateFr(d.date)}<br>
        <span class="${sens(d.variation12m)}">${pb(d.variation12m)}</span> sur 12 mois</span>
    </div>
    <section class="bloc"><h3>En bref</h3><ul class="recap">${recap(code).map((l) => `<li>${echapper(l)}</li>`).join("")}</ul></section>
    <section class="bloc">
      <div class="titre-bloc"><h3>Taux directeur${e?.dixAns ? " et taux à 10 ans" : ""}</h3>
        <div class="periodes" id="periodes">${["1A", "3A", "5A", "10A"].map((x) => `<button data-p="${x}" class="${x === "10A" ? "actif" : ""}">${x.replace("A", " an")}${x === "1A" ? "" : "s"}</button>`).join("")}</div></div>
      <div class="graph"><canvas id="g-historique"></canvas></div>
    </section>`;

  if (courbeOk) {
    const prec = e.courbeMoisPrecedent;
    html += `
    <section class="bloc">
      <h3>Courbe des taux d'État · ${dateFr(e.date)}</h3>
      <div class="graph"><canvas id="g-courbe"></canvas></div>
      <table class="tab"><thead><tr><th>Maturité</th><th>Taux</th><th>Il y a 1 mois</th><th>Variation</th></tr></thead><tbody>
      ${MATURITES.filter((m) => e.courbe[m] != null).map((m) => {
        const avant = prec?.valeurs?.[m];
        const dv = avant != null ? e.courbe[m] - avant : null;
        return `<tr><td>${LIB_MAT[m]}</td><td>${pct(e.courbe[m])}</td><td>${pct(avant)}</td><td class="${sens(dv)}">${pb(dv)}</td></tr>`;
      }).join("")}</tbody></table>
      <p class="note">${echapper(e.nom)} · source : ${echapper(e.source)}.</p>
    </section>`;
  } else if (e?.courbe?.["10A"] != null) {
    html += `
    <section class="bloc"><h3>Taux d'État</h3>
      <table class="tab"><tbody><tr><td>10 ans</td><td>${pct(e.courbe["10A"])}</td><td>${dateFr(e.date)}</td></tr></tbody></table>
      <p class="note">Seul le 10 ans est disponible gratuitement (moyenne mensuelle, ${echapper(e.source)}).</p>
    </section>`;
  }

  if (code === "XM" && e?.dixAnsParPays) {
    const bund = e.dixAnsParPays.DE?.valeur;
    html += `
    <section class="bloc"><h3>Taux à 10 ans par pays · ${dateFr(e.dixAnsParPays.FR?.date)}</h3>
      <table class="tab"><thead><tr><th>Pays</th><th>10 ans</th><th>Écart vs Bund</th></tr></thead><tbody>
      ${["FR", "DE", "IT", "ES"].filter((x) => e.dixAnsParPays[x]).map((x) => `<tr class="${x === "FR" ? "fort" : ""}"><td>${NOMS_10A[x]}</td>
        <td>${pct(e.dixAnsParPays[x].valeur)}</td><td>${x === "DE" ? "–" : pb(e.dixAnsParPays[x].valeur - bund)}</td></tr>`).join("")}
      </tbody></table>
      <p class="note">Moyennes mensuelles (BCE, taux à long terme de convergence).</p>
    </section>`;
  }

  if (annonces.length) {
    html += `<section class="bloc"><h3>Dernières annonces</h3><ul class="mini-news">${annonces.map((a) =>
      `<li><a href="${echapper(a.lien)}" target="_blank" rel="noopener">${echapper(a.titre)}</a><span>${ilYa(a.date)}</span></li>`).join("")}</ul></section>`;
  }
  html += `<p class="note">Taux directeur : BRI (Banque des règlements internationaux)${code === "XM" ? ", qui retient pour la BCE le taux des opérations principales de refinancement" : ""}.</p>`;

  contenuFiche.innerHTML = html;
  fiche.hidden = false;
  fiche.scrollTop = 0;
  dessinerGraphiques(code, "10A");
  document.getElementById("periodes").addEventListener("click", (ev) => {
    const b = ev.target.closest("button"); if (!b) return;
    document.querySelectorAll("#periodes button").forEach((x) => x.classList.toggle("actif", x === b));
    dessinerGraphiques(code, b.dataset.p);
  });
}

// ---------- Graphiques ----------
Chart.defaults.color = "#8a97a8";
Chart.defaults.font.family = "IBM Plex Mono, monospace";
Chart.defaults.font.size = 11;
Chart.defaults.borderColor = "#232c3a";

function dessinerGraphiques(code, periode) {
  graphiques.forEach((g) => g.destroy());
  graphiques = [];
  const d = D[code], e = E[code];
  const mois = { "1A": 12, "3A": 36, "5A": 60, "10A": 120 }[periode];
  const h = d.historique.slice(-mois);
  const etiquettes = h.map((x) => x[0]);
  const dix = e?.dixAns ? new Map(e.dixAns.map(([dt, v]) => [dt.slice(0, 7), v])) : null;
  const series = [{ label: `Taux directeur (${PAYS[code].banque})`, data: h.map((x) => x[1]), borderColor: "#f5a524", backgroundColor: "rgba(245,165,36,.08)", stepped: true, fill: true, borderWidth: 2, pointRadius: 0 }];
  if (dix) series.push({ label: e.nomDixAns || "État 10 ans", data: etiquettes.map((m) => dix.get(m) ?? null), borderColor: "#5aa9e6", borderWidth: 1.5, pointRadius: 0, spanGaps: true });

  graphiques.push(new Chart(document.getElementById("g-historique"), {
    type: "line",
    data: { labels: etiquettes.map((m) => dateFr(m)), datasets: series },
    options: optionsGraph({ legende: !!dix }),
  }));

  const toile = document.getElementById("g-courbe");
  if (toile) {
    const mats = MATURITES.filter((m) => e.courbe[m] != null);
    const jeux = [{ label: dateFr(e.date), data: mats.map((m) => e.courbe[m]), borderColor: "#f5a524", backgroundColor: "#f5a524", borderWidth: 2, pointRadius: 3, tension: 0.3 }];
    if (e.courbeMoisPrecedent?.date) jeux.push({ label: dateFr(e.courbeMoisPrecedent.date), data: mats.map((m) => e.courbeMoisPrecedent.valeurs[m]), borderColor: "#5d6a7c", backgroundColor: "#5d6a7c", borderDash: [4, 4], borderWidth: 1.5, pointRadius: 2, tension: 0.3 });
    graphiques.push(new Chart(toile, { type: "line", data: { labels: mats.map((m) => LIB_MAT[m]), datasets: jeux }, options: optionsGraph({ legende: true }) }));
  }
}

function optionsGraph({ legende }) {
  return {
    responsive: true, maintainAspectRatio: false, animation: false,
    interaction: { mode: "index", intersect: false },
    plugins: {
      legend: { display: legende, labels: { boxWidth: 10, boxHeight: 2 } },
      tooltip: { callbacks: { label: (c) => `${c.dataset.label} : ${pct(c.parsed.y)}` } },
    },
    scales: {
      x: { grid: { display: false }, ticks: { maxTicksLimit: window.innerWidth < 820 ? 4 : 6, maxRotation: 0, autoSkipPadding: 12 } },
      y: { ticks: { callback: (v) => v.toLocaleString("fr-FR") + " %" } },
    },
  };
}

// ---------- Actualités ----------
const listeNews = document.getElementById("news");
const filtres = { source: "Toutes", region: "Monde", texte: "" };
const sources = ["Toutes", ...new Set(actus.articles.map((a) => a.source))];

function boutons(id, valeurs, cle) {
  const zone = document.getElementById(id);
  zone.innerHTML = valeurs.map((v) => `<button class="filtre ${v === filtres[cle] ? "actif" : ""}" data-v="${echapper(v)}">${echapper(v)}</button>`).join("");
  zone.addEventListener("click", (e) => {
    const b = e.target.closest(".filtre"); if (!b) return;
    filtres[cle] = b.dataset.v;
    zone.querySelectorAll(".filtre").forEach((x) => x.classList.toggle("actif", x === b));
    afficherNews();
  });
}
boutons("filtres-region", ["Monde", ...Object.keys(REGIONS)], "region");
boutons("filtres", sources, "source");
document.getElementById("recherche").addEventListener("input", (e) => { filtres.texte = e.target.value.trim().toLowerCase(); afficherNews(); });

function afficherNews() {
  const liste = actus.articles.filter((a) =>
    (filtres.source === "Toutes" || a.source === filtres.source) &&
    (filtres.region === "Monde" || REGIONS[filtres.region].includes(a.pays)) &&
    (!filtres.texte || a.titre.toLowerCase().includes(filtres.texte)));
  document.getElementById("compteur").textContent = `${liste.length} annonce${liste.length > 1 ? "s" : ""}`;
  listeNews.innerHTML = liste.map((a) => `
    <li class="news">
      <div class="meta"><span class="src">${echapper(a.source)}</span><span>${ilYa(a.date)}</span></div>
      <a class="titre" href="${echapper(a.lien)}" target="_blank" rel="noopener">${echapper(a.titre)}</a>
      ${a.pays && D[a.pays] ? `<button class="voir" data-code="${a.pays}">◎ Voir ${echapper(PAYS[a.pays].nom)} sur la carte</button>` : ""}
    </li>`).join("") || `<li class="vide">Aucune annonce pour ce filtre.</li>`;
}
listeNews.addEventListener("click", (e) => { const b = e.target.closest(".voir"); if (b) ouvrirFiche(b.dataset.code, true); });
afficherNews();

// ---------- Récap du jour ----------
function construireRecap() {
  const tous = CODES.map((c) => ({ c, ...D[c] }));
  const baisses = tous.filter((x) => x.variation12m < -0.005).length;
  const hausses = tous.filter((x) => x.variation12m > 0.005).length;
  const stables = tous.length - baisses - hausses;
  const us = E.US, xm = E.XM;
  const dus = us?.courbeMoisPrecedent?.valeurs?.["10A"] != null ? us.courbe["10A"] - us.courbeMoisPrecedent.valeurs["10A"] : null;
  const spread = xm?.dixAnsParPays?.FR && xm?.dixAnsParPays?.DE ? xm.dixAnsParPays.FR.valeur - xm.dixAnsParPays.DE.valeur : null;

  const synthese = `Le taux directeur de la BCE est à ${pct(D.XM.actuel)} et la fourchette de la Fed à ${afficheTaux("US", D.US.actuel)}. ` +
    `Sur un an, ${baisses} des ${tous.length} banques centrales suivies ont baissé leur taux, ${hausses} l'ont relevé et ${stables} n'ont pas bougé. ` +
    (us ? `Le Treasury 10 ans américain cote ${pct(us.courbe["10A"])} (${pb(dus)} sur un mois). ` : "") +
    (xm ? `En zone euro, la courbe AAA 2–10 ans affiche une pente de ${pb(xm.courbe["10A"] - xm.courbe["2A"])}` : "") +
    (spread != null ? ` et l'OAT 10 ans se traite ${pb(spread)} au-dessus du Bund.` : ".");

  // Trois signaux : la dernière décision, le plus gros mouvement sur un an, le mouvement de courbe du mois.
  const derniere = tous.filter((x) => x.depuis && x.dernierMouvement).sort((a, b) => b.depuis.localeCompare(a.depuis))[0];
  const plusGros = [...tous].filter((x) => x.variation12m != null).sort((a, b) => Math.abs(b.variation12m) - Math.abs(a.variation12m))[0];
  const signaux = [
    derniere && { code: derniere.c, etiquette: "Dernière décision",
      titre: `${PAYS[derniere.c].banque} : ${derniere.dernierMouvement > 0 ? "hausse" : "baisse"} de ${Math.abs(Math.round(derniere.dernierMouvement * 100))} pb`,
      texte: `Le ${dateFr(derniere.depuis)}, le taux directeur (${PAYS[derniere.c].nom}) passe à ${afficheTaux(derniere.c, derniere.actuel)}.` },
    plusGros && { code: plusGros.c, etiquette: "Plus fort mouvement sur un an",
      titre: `${PAYS[plusGros.c].nom} : ${pb(plusGros.variation12m)} en 12 mois`,
      texte: `${PAYS[plusGros.c].banque} est aujourd'hui à ${afficheTaux(plusGros.c, plusGros.actuel)}.` },
    us && { code: "US", etiquette: "Courbe américaine",
      titre: `Treasury 10 ans : ${pct(us.courbe["10A"])}, ${pb(dus)} sur un mois`,
      texte: `Pente 2–10 ans : ${pb(us.courbe["10A"] - us.courbe["2A"])}. Le 2 ans est à ${pct(us.courbe["2A"])}.` },
  ].filter(Boolean);

  const lignes = [...tous].sort((a, b) => b.actuel - a.actuel).map((x) => `
    <tr data-code="${x.c}">
      <td>${echapper(PAYS[x.c].nom)}</td><td class="cache-mobile">${echapper(PAYS[x.c].banque)}</td>
      <td><i class="puce" style="background:${couleur(x.actuel)}"></i>${afficheTaux(x.c, x.actuel)}</td>
      <td class="${sens(x.variation12m)}">${pb(x.variation12m)}</td>
      <td class="cache-mobile">${x.depuis ? dateFr(x.depuis) : "–"}</td>
      <td>${E[x.c]?.courbe?.["10A"] != null ? pct(E[x.c].courbe["10A"]) : "–"}</td>
    </tr>`).join("");

  document.getElementById("vue-recap").innerHTML = `
    <div class="recap-contenu">
      <div class="recap-tete">
        <div><div class="surtitre">Récap du jour</div><h2>Les taux dans le monde</h2></div>
        <div class="recap-date">${new Date(taux.miseAJour).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</div>
      </div>
      <section class="carte-synthese"><div class="etiquette">Vue d'ensemble</div><p>${echapper(synthese)}</p>
        <div class="chiffres-cles"><span><b>${tous.length}</b> banques centrales</span><span><b>${actus.articles.length}</b> annonces suivies</span></div></section>
      <h3 class="intertitre">Trois signaux à retenir</h3>
      <div class="signaux">${signaux.map((s) => `
        <button class="signal" data-code="${s.code}"><span class="etiquette">${s.etiquette}</span>
          <strong>${echapper(s.titre)}</strong><span>${echapper(s.texte)}</span><em>Ouvrir la fiche →</em></button>`).join("")}</div>
      <h3 class="intertitre">Tous les taux directeurs</h3>
      <div class="tableau-defilant"><table class="tab grand">
        <thead><tr><th>Pays</th><th class="cache-mobile">Banque centrale</th><th>Taux</th><th>12 mois</th><th class="cache-mobile">Dernier mouvement</th><th>État 10 ans</th></tr></thead>
        <tbody>${lignes}</tbody></table></div>
      <h3 class="intertitre">Dernières annonces</h3>
      <ul class="mini-news">${actus.articles.slice(0, 6).map((a) => `<li><a href="${echapper(a.lien)}" target="_blank" rel="noopener">${echapper(a.titre)}</a><span>${echapper(a.source)} · ${ilYa(a.date)}</span></li>`).join("")}</ul>
    </div>`;
}
construireRecap();
document.getElementById("vue-recap").addEventListener("click", (e) => {
  const cible = e.target.closest("[data-code]");
  if (cible) ouvrirFiche(cible.dataset.code, true);
});

// ---------- Onglets ----------
function basculer(vue) {
  document.getElementById("vue-carte").hidden = vue !== "carte";
  document.getElementById("vue-recap").hidden = vue !== "recap";
  document.querySelectorAll(".onglet").forEach((b) => b.classList.toggle("actif", b.dataset.vue === vue));
  if (vue === "carte") setTimeout(() => carte.invalidateSize(), 0);
}
document.querySelectorAll(".onglet").forEach((b) => b.addEventListener("click", () => basculer(b.dataset.vue)));
