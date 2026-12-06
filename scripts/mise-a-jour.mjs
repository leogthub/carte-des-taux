// Script de mise à jour des données.
// Il télécharge les chiffres depuis des sources publiques gratuites (BRI, BCE, FRED)
// et les flux RSS des banques centrales, puis les enregistre dans le dossier data/.
// Lancement : npm run maj   (ou : node scripts/mise-a-jour.mjs)

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PAYS, FLUX_RSS } from "../js/pays.js";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DOSSIER_DATA = path.join(RACINE, "data");
const UA = "Mozilla/5.0 (compatible; carte-des-taux/1.0)";

// ---------- Outils ----------

async function telecharger(url, essais = 2) {
  for (let i = 0; i <= essais; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.text();
    } catch (e) {
      if (i === essais) throw new Error(`${url} -> ${e.message}`);
      await new Promise((ok) => setTimeout(ok, 1500));
    }
  }
}

// Lecteur CSV simple qui gère les guillemets.
function lireCsv(texte) {
  const lignes = [];
  let champ = "", ligne = [], guillemets = false;
  for (let i = 0; i < texte.length; i++) {
    const c = texte[i];
    if (guillemets) {
      if (c === '"' && texte[i + 1] === '"') { champ += '"'; i++; }
      else if (c === '"') guillemets = false;
      else champ += c;
    } else if (c === '"') guillemets = true;
    else if (c === ",") { ligne.push(champ); champ = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texte[i + 1] === "\n") i++;
      ligne.push(champ); champ = "";
      if (ligne.length > 1 || ligne[0] !== "") lignes.push(ligne);
      ligne = [];
    } else champ += c;
  }
  if (champ !== "" || ligne.length) { ligne.push(champ); lignes.push(ligne); }
  const [entete, ...reste] = lignes;
  return reste.map((l) => Object.fromEntries(entete.map((h, i) => [h.replace(/^﻿/, ""), l[i]])));
}

const arrondi = (x, n = 3) => Math.round(x * 10 ** n) / 10 ** n;
const ilYa = (jours) => new Date(Date.now() - jours * 864e5).toISOString().slice(0, 10);

// ---------- 1. Taux directeurs (BRI) ----------

async function tauxDirecteurs() {
  // Historique mensuel depuis 2016 + données quotidiennes récentes pour le chiffre du jour.
  const mensuel = lireCsv(await telecharger(
    "https://stats.bis.org/api/v1/data/WS_CBPOL/M./all?startPeriod=2016-01&format=csv"));
  const quotidien = lireCsv(await telecharger(
    `https://stats.bis.org/api/v1/data/WS_CBPOL/D./all?startPeriod=${ilYa(400)}&format=csv`));

  const resultat = {};
  for (const r of mensuel) {
    if (r.OBS_VALUE === "" || r.OBS_VALUE === "NaN") continue;
    (resultat[r.REF_AREA] ??= { historique: [], quotidien: [] }).historique.push([r.TIME_PERIOD, arrondi(+r.OBS_VALUE)]);
  }
  for (const r of quotidien) {
    if (r.OBS_VALUE === "" || r.OBS_VALUE === "NaN") continue;
    (resultat[r.REF_AREA] ??= { historique: [], quotidien: [] }).quotidien.push([r.TIME_PERIOD, arrondi(+r.OBS_VALUE)]);
  }
  for (const [code, s] of Object.entries(resultat)) {
    s.historique.sort((a, b) => a[0].localeCompare(b[0]));
    s.quotidien.sort((a, b) => a[0].localeCompare(b[0]));
    const dernier = s.quotidien.at(-1) ?? s.historique.at(-1);
    s.actuel = dernier[1];
    s.date = dernier[0];
    // Date du dernier changement de taux (sur les données quotidiennes, sinon mensuelles).
    const dernierChangement = (serie) => {
      for (let i = serie.length - 1; i > 0; i--) {
        if (serie[i][1] !== serie[i - 1][1]) return { date: serie[i][0], ecart: arrondi(serie[i][1] - serie[i - 1][1]) };
      }
      return null;
    };
    const mouvement = dernierChangement(s.quotidien) ?? dernierChangement(s.historique);
    s.depuis = mouvement?.date ?? null;
    s.dernierMouvement = mouvement?.ecart ?? null;
    // Variation sur un an : valeur à la même date l'an dernier.
    const dateUnAn = new Date(new Date(s.date).getTime() - 365 * 864e5).toISOString().slice(0, 10);
    const pointUnAn = s.quotidien.filter((p) => p[0] <= dateUnAn).at(-1);
    const ilYaUnAn = pointUnAn ? pointUnAn[1] : s.historique.at(-13)?.[1];
    s.variation12m = ilYaUnAn != null ? arrondi(s.actuel - ilYaUnAn) : null;
    delete s.quotidien; // on n'envoie au site que l'historique mensuel
    if (s.date < ilYa(183)) { // série arrêtée : on ne l'affiche pas
      console.warn(`  ! ${code} écarté : dernière donnée le ${s.date}`);
      delete resultat[code];
      continue;
    }
    resultat[code] = s;
  }
  return resultat;
}

// ---------- 2. Taux d'État ----------

// FRED : fichier CSV public, sans clé.
async function serieFred(id) {
  const lignes = lireCsv(await telecharger(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${id}`));
  return lignes
    .filter((l) => l[id] !== "" && l[id] !== "." && !isNaN(+l[id]))
    .map((l) => [l.observation_date, arrondi(+l[id])]);
}

// BCE : ECB Data Portal, sans clé.
async function serieBce(cle, debut) {
  const [flux, ...reste] = cle.split(".");
  const lignes = lireCsv(await telecharger(
    `https://data-api.ecb.europa.eu/service/data/${flux}/${reste.join(".")}?startPeriod=${debut}&format=csvdata`));
  return lignes.map((l) => [l.TIME_PERIOD, arrondi(+l.OBS_VALUE), l.KEY]);
}

// Garde la dernière valeur de chaque mois (pour les séries quotidiennes).
function versMensuel(serie, debut = "2016-01") {
  const parMois = new Map();
  for (const [d, v] of serie) if (d.slice(0, 7) >= debut) parMois.set(d.slice(0, 7), v);
  return [...parMois.entries()];
}

// Valeur environ un mois avant la dernière date.
function unMoisAvant(serie) {
  if (!serie.length) return null;
  const cible = new Date(new Date(serie.at(-1)[0]).getTime() - 30 * 864e5).toISOString().slice(0, 10);
  let res = null;
  for (const p of serie) if (p[0] <= cible) res = p;
  return res;
}

async function tauxEtat() {
  const res = {};

  // États-Unis : courbe complète quotidienne (Trésor US via FRED).
  const us = {};
  for (const [mat, id] of [["3M", "DGS3MO"], ["2A", "DGS2"], ["5A", "DGS5"], ["10A", "DGS10"], ["30A", "DGS30"]]) {
    us[mat] = (await serieFred(id)).filter((p) => p[0] >= "2015-12-01");
  }
  res.US = {
    nom: "Treasuries américains",
    source: "FRED (Réserve fédérale de Saint-Louis)",
    date: us["10A"].at(-1)[0],
    courbe: Object.fromEntries(Object.entries(us).map(([m, s]) => [m, s.at(-1)[1]])),
    courbeMoisPrecedent: {
      date: unMoisAvant(us["10A"])?.[0],
      valeurs: Object.fromEntries(Object.entries(us).map(([m, s]) => [m, unMoisAvant(s)?.[1]])),
    },
    dixAns: versMensuel(us["10A"]),
  };

  // Zone euro : courbe des États notés AAA (BCE) + 10 ans par pays (OAT, Bund, BTP, Bonos).
  const mats = [["3M", "SR_3M"], ["2A", "SR_2Y"], ["5A", "SR_5Y"], ["10A", "SR_10Y"], ["30A", "SR_30Y"]];
  const yc = await serieBce(`YC.B.U2.EUR.4F.G_N_A.SV_C_YM.${mats.map((m) => m[1]).join("+")}`, ilYa(60));
  const parMat = {};
  for (const [d, v, cle] of yc) {
    const mat = mats.find((m) => cle.endsWith("." + m[1]))[0];
    (parMat[mat] ??= []).push([d, v]);
  }
  for (const s of Object.values(parMat)) s.sort((a, b) => a[0].localeCompare(b[0]));
  const pays10 = await serieBce("IRS.M.FR+DE+IT+ES.L.L40.CI.0000.EUR.N.Z", "2016-01");
  const dix = {};
  for (const [d, v, cle] of pays10) (dix[cle.split(".")[2]] ??= []).push([d, v]);
  for (const s of Object.values(dix)) s.sort((a, b) => a[0].localeCompare(b[0]));
  res.XM = {
    nom: "Courbe des États de la zone euro notés AAA",
    source: "BCE (ECB Data Portal)",
    date: parMat["10A"].at(-1)[0],
    courbe: Object.fromEntries(Object.entries(parMat).map(([m, s]) => [m, s.at(-1)[1]])),
    courbeMoisPrecedent: {
      date: unMoisAvant(parMat["10A"])?.[0],
      valeurs: Object.fromEntries(Object.entries(parMat).map(([m, s]) => [m, unMoisAvant(s)?.[1]])),
    },
    dixAnsParPays: Object.fromEntries(Object.entries(dix).map(([p, s]) => [p, { date: s.at(-1)[0], valeur: s.at(-1)[1] }])),
    dixAns: dix.FR, // OAT 10 ans, pour le graphique historique
    nomDixAns: "OAT 10 ans (France)",
  };

  // Autres pays : taux à 10 ans mensuel (OCDE, publié sur FRED).
  for (const [code, p] of Object.entries(PAYS)) {
    if (!p.fred10 || res[code]) continue;
    try {
      const s = (await serieFred(p.fred10)).filter((x) => x[0] >= "2016-01-01").map(([d, v]) => [d.slice(0, 7), v]);
      if (!s.length || s.at(-1)[0] < ilYa(183).slice(0, 7)) {
        console.warn(`  ! 10 ans écarté pour ${code} : série arrêtée`);
        continue;
      }
      res[code] = {
        nom: "Emprunt d'État à 10 ans",
        source: "OCDE via FRED",
        date: s.at(-1)[0],
        courbe: { "10A": s.at(-1)[1] },
        dixAns: s,
      };
    } catch (e) {
      console.warn("  ! 10 ans indisponible pour", code, "-", e.message);
    }
  }
  return res;
}

// ---------- 3. Actualités (flux RSS) ----------

function decoder(t = "") {
  return t
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();
}

function balise(bloc, nom) {
  const m = bloc.match(new RegExp(`<${nom}(?:\\s[^>]*)?>([\\s\\S]*?)</${nom}>`, "i"));
  return m ? m[1] : "";
}

function lireFlux(xml, source) {
  const items = [];
  const blocs = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) ?? [];
  for (const b of blocs) {
    const titre = decoder(balise(b, "title"));
    let lien = decoder(balise(b, "link"));
    if (!lien) lien = (b.match(/<link[^>]*href="([^"]+)"/i) ?? [])[1] ?? "";
    const dateBrute = decoder(balise(b, "pubDate") || balise(b, "dc:date") || balise(b, "updated") || balise(b, "published"));
    const date = new Date(dateBrute);
    if (!titre || !lien || isNaN(date)) continue;
    items.push({ titre, lien: lien.replace("bcb.gov.br//", "bcb.gov.br/"), date: date.toISOString(), source: source.nom, pays: source.pays });
  }
  return items;
}

async function actualites() {
  const tout = [];
  for (const f of FLUX_RSS) {
    try {
      const items = lireFlux(await telecharger(f.url, 1), f);
      console.log(`  ${f.nom} : ${items.length} articles`);
      tout.push(...items.filter((a) => !f.exclure?.test(a.titre)).slice(0, f.max ?? 15));
    } catch (e) {
      console.warn(`  ! ${f.nom} indisponible -`, e.message);
    }
  }
  tout.sort((a, b) => b.date.localeCompare(a.date));
  return tout.slice(0, 80);
}

// ---------- Programme principal ----------

async function lirePrecedent(fichier) {
  try { return JSON.parse(await readFile(path.join(DOSSIER_DATA, fichier), "utf8")); } catch { return null; }
}

async function etape(nom, fn, secours) {
  console.log(`→ ${nom}…`);
  try { return await fn(); } catch (e) {
    console.warn(`  ! Échec (${e.message}). On garde les données précédentes.`);
    return secours;
  }
}

await mkdir(DOSSIER_DATA, { recursive: true });
const avant = await lirePrecedent("taux.json");
const newsAvant = await lirePrecedent("actualites.json");

const directeurs = await etape("Taux directeurs (BRI)", tauxDirecteurs, avant?.directeurs);
const etat = await etape("Taux d'État (BCE, FRED)", tauxEtat, avant?.etat);
const news = await etape("Actualités des banques centrales", actualites, newsAvant?.articles);

const maintenant = new Date().toISOString();
await writeFile(path.join(DOSSIER_DATA, "taux.json"), JSON.stringify({ miseAJour: maintenant, directeurs, etat }));
await writeFile(path.join(DOSSIER_DATA, "actualites.json"), JSON.stringify({ miseAJour: maintenant, articles: news ?? [] }));
console.log(`✓ Données enregistrées dans data/ (${Object.keys(directeurs ?? {}).length} banques centrales, ${news?.length ?? 0} articles).`);
