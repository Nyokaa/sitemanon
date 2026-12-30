import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { calculer, FORMULES, OPTIONS } from "./offre";

describe("simulateur d'abonnement", () => {
  it("formule seule", () => {
    expect(calculer("semi", []).total).toBe(63);
    expect(calculer("remplissage", []).total).toBe(91);
  });

  it("additionne les options, dans l'ordre du catalogue", () => {
    const r = calculer("remplissage", ["menton", "teinture"]);
    expect(r.total).toBe(91 + 18 + 11);
    expect(r.lignes.map((l) => l.nom)).toEqual(["Remplissage gel", "Teinture sourcils ou cils", "Épilation menton"]);
  });

  it("lèvre et menton sont deux options à 11 € chacune", () => {
    expect(calculer("semi", ["levre", "menton"]).total).toBe(63 + 22);
  });

  it("une option inconnue n'est jamais comptée", () => {
    expect(calculer("semi", ["narines", "rehaussement"]).total).toBe(63);
  });

  it("une formule inconnue retombe sur la première", () => {
    expect(calculer("pose", []).total).toBe(FORMULES[0].prixMois);
  });

  it("les identifiants sont uniques", () => {
    const ids = [...FORMULES, ...OPTIONS].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("la page n'affiche jamais un prix à la séance", () => {
    const page = readFileSync(new URL("./Simulateur.tsx", import.meta.url), "utf8")
      + readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
    expect(page).not.toMatch(/€ la séance|105 €|75 €/);
  });

  it("aucun tiret cadratin ni « pédicure » dans les textes", () => {
    const tout = ["./offre.ts", "./Simulateur.tsx", "./page.tsx"]
      .map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("");
    expect(tout).not.toMatch(/—|pédicure/i);
  });
});
