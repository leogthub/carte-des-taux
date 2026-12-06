// Petit serveur local pour voir le site sur http://localhost:8080
// Lancement : npm start
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = process.env.PORT || 8080;
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript",
  ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };

createServer(async (req, res) => {
  let chemin = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (chemin.endsWith("/")) chemin += "index.html";
  const fichier = path.join(RACINE, path.normalize(chemin));
  if (!fichier.startsWith(RACINE)) { res.writeHead(403); return res.end(); }
  try {
    const contenu = await readFile(fichier);
    res.writeHead(200, { "Content-Type": TYPES[path.extname(fichier)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(contenu);
  } catch {
    res.writeHead(404); res.end("Introuvable");
  }
}).listen(PORT, () => console.log(`Site disponible sur http://localhost:${PORT}`));
