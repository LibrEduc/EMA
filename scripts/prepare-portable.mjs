/**
 * Notice pour la copie autonome (double-clic index.html).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");

if (!fs.existsSync(path.join(dist, "index.html"))) {
  console.error("dist/index.html manquant — lancez d'abord npm run build");
  process.exit(1);
}

const readme = `EMA — version autonome
=======================

1. Copier TOUT le dossier dist/ (index.html + assets/ + media/)
2. Double-cliquer index.html

Pas besoin de serveur ni de Node.
Garder la structure du dossier (ne pas séparer index.html des dossiers assets et media).

Polices web : optionnelles (CDN) si Internet est disponible.
`;

for (const name of ["demarrer.bat", "demarrer.ps1"]) {
  const p = path.join(dist, name);
  if (fs.existsSync(p)) {
    fs.unlinkSync(p);
  }
}

fs.writeFileSync(path.join(dist, "LIREMOI.txt"), readme, "utf8");
console.log("Portable : dist/ prêt — double-clic index.html");
