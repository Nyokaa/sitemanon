import { describe, expect, it } from "vitest";
import { plageDeJours, texteLlms } from "./llms";
import { FAQ, SERVICES, SITE } from "./site";

describe("llms.txt", () => {
  const t = texteLlms();

  it("reprend chaque prestation avec le prix affiche sur le site", () => {
    for (const s of SERVICES) expect(t).toContain(`**${s.name}** : ${s.price}`);
  });

  it("reprend les horaires du site", () => {
    for (const h of SITE.hours) expect(t).toContain(h.time.replace(" — ", " à "));
  });

  it("envoie reserver sur le site, Planity restant une option", () => {
    expect(t).toContain("https://manonjeanpert.com/reserver/");
    expect(t.indexOf("/reserver/")).toBeLessThan(t.indexOf("planity.com"));
  });

  it("reprend toute la FAQ", () => {
    for (const f of FAQ) expect(t).toContain(f.q);
  });
});

describe("plages de jours", () => {
  it("ecrit au pour une plage et et pour deux jours qui se suivent", () => {
    expect(plageDeJours("Lundi — Jeudi")).toBe("Lundi au jeudi");
    expect(plageDeJours("Vendredi — Samedi")).toBe("Vendredi et samedi");
    expect(plageDeJours("Dimanche")).toBe("Dimanche");
  });
});
