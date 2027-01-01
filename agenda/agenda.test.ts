// Fait tourner agenda/Code.gs dans Node, avec un faux agenda Google et un
// faux Stripe. Le script ne se teste pas autrement : il ne vit que chez
// Google, et une erreur de prix ne se verrait que sur un vrai paiement.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  OPTIONS,
  PRESTATIONS,
  TAUX_ACOMPTE,
  acompteCents,
  composerPanier,
} from "../app/reserver/catalogue";

const SOURCE = readFileSync(join(__dirname, "Code.gs"), "utf8");
const CATALOGUE = JSON.stringify({
  prestations: PRESTATIONS,
  options: OPTIONS,
  tauxAcompte: TAUX_ACOMPTE,
});

type Evt = {
  id: string;
  titre: string;
  debut: Date;
  fin: Date;
  description: string;
  tags: Record<string, string>;
  cree: Date;
  supprime: boolean;
  couleur?: string;
};

let heureForcee: string | null = null;

function formatDate(d: Date, _fuseau: string, motif: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Paris",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  if (motif === "yyyy-MM-dd") return `${p.year}-${p.month}-${p.day}`;
  if (motif === "HH") return heureForcee ?? p.hour;
  return `${p.day}/${p.month}/${p.year} à ${p.hour}h${p.minute}`;
}

function monter() {
  const evenements: Evt[] = [];
  const mails: { to: string; subject: string; body?: string }[] = [];
  const appelsStripe: { methode: string; chemin: string; champs?: Record<string, string> }[] = [];
  const sessions = new Map<string, Record<string, unknown>>();
  let stripeEnPanne = false;
  const cache = new Map<string, string>();
  const proprietes = new Map<string, string>([["STRIPE_SECRET", "sk_test_faux"]]);
  const recherches: string[] = [];
  const envoisGa4: { url: string; corps: { client_id: string; events: { name: string; params: Record<string, unknown> }[] } }[] = [];
  let ga4EnPanne = false;
  const envoisFidelite: { cle: string; rdv: { email: string; date: string }[] }[] = [];
  let n = 0;

  const versEvenement = (e: Evt) => ({
    getId: () => e.id,
    getTitle: () => e.titre,
    setTitle: (t: string) => (e.titre = t),
    getDescription: () => e.description,
    setDescription: (t: string) => (e.description = t),
    getStartTime: () => e.debut,
    getEndTime: () => e.fin,
    getTag: (k: string) => e.tags[k] ?? null,
    setTag: (k: string, v: string) => (e.tags[k] = v),
    getDateCreated: () => e.cree,
    getMyStatus: () => "OWNER",
    deleteEvent: () => (e.supprime = true),
    getColor: () => e.couleur ?? "",
    setColor: (c: string) => (e.couleur = c),
  });

  const perso: Evt[] = [];
  const agendaPerso = {
    getId: () => "manon@exemple.fr",
    getEvents: (debut: Date, fin: Date) =>
      perso.filter((e) => e.debut < fin && debut < e.fin).map(versEvenement),
  };
  const agenda = {
    getId: () => "rdv-presta@group.calendar.google.com",
    getEvents: (debut: Date, fin: Date, o?: { search?: string }) => {
      if (o) recherches.push(o.search ?? "");
      return evenements
        .filter((e) => !e.supprime && e.debut < fin && debut < e.fin)
        .filter((e) => !o?.search || e.titre.includes(o.search))
        .map(versEvenement);
    },
    getEventById: (id: string) => {
      const e = evenements.find((x) => x.id === id && !x.supprime);
      return e ? versEvenement(e) : null;
    },
    createEvent: (titre: string, debut: Date, fin: Date, o: { description: string }) => {
      const e: Evt = {
        id: `evt${++n}`,
        titre,
        debut,
        fin,
        description: o.description,
        tags: {},
        cree: new Date(),
        supprime: false,
      };
      evenements.push(e);
      return versEvenement(e);
    },
  };

  const reponse = (code: number, corps: unknown) => ({
    getResponseCode: () => code,
    getContentText: () => JSON.stringify(corps),
  });

  const contexte: Record<string, unknown> = {
    console,
    CalendarApp: {
      getDefaultCalendar: () => agendaPerso,
      getCalendarById: (id: string) =>
        id === "rdv-presta@group.calendar.google.com" ? agenda : null,
      GuestStatus: { NO: "NO" },
    },
    ContentService: {
      MimeType: { JSON: "json" },
      createTextOutput: (t: string) => ({ setMimeType: () => ({ texte: t }) }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => (cache.has(k) ? cache.get(k)! : null),
        put: (k: string, v: string) => cache.set(k, v),
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => (proprietes.has(k) ? proprietes.get(k)! : null),
        setProperty: (k: string, v: string) => proprietes.set(k, v),
        deleteProperty: (k: string) => proprietes.delete(k),
        getProperties: () => Object.fromEntries(proprietes),
      }),
    },
    Utilities: { formatDate, getUuid: () => `0000000${++n}-aaaa-4bbb-8ccc-dddddddddddd` },
    MailApp: { sendEmail: (m: { to: string; subject: string; body?: string }) => mails.push(m) },
    UrlFetchApp: {
      fetch: (url: string, o?: { method: string; payload?: Record<string, string> }) => {
        if (url.endsWith("/reserver/catalogue.json")) {
          return { getContentText: () => CATALOGUE };
        }
        if (url === "https://fidelite-manon.jeanpertm.workers.dev/agenda/rdv") {
          const f = o as unknown as { headers: { "x-cle": string }; payload: string };
          envoisFidelite.push({ cle: f.headers["x-cle"], ...JSON.parse(f.payload) });
          return reponse(200, { ok: true });
        }
        if (url.startsWith("https://www.google-analytics.com/mp/collect")) {
          if (ga4EnPanne) throw new Error("GA4 injoignable");
          envoisGa4.push({ url, corps: JSON.parse(o!.payload as unknown as string) });
          return reponse(204, {});
        }
        const chemin = url.replace("https://api.stripe.com/v1", "");
        appelsStripe.push({ methode: o?.method ?? "get", chemin, champs: o?.payload });
        if (stripeEnPanne) return reponse(500, { error: { message: "panne" } });
        if (chemin === "/checkout/sessions" && o?.method === "post") {
          const id = `cs_test_${++n}`;
          const p = o.payload!;
          const s = {
            id,
            url: `https://checkout.stripe.com/c/pay/${id}`,
            status: "open",
            payment_status: "unpaid",
            amount_total: Number(p["line_items[0][price_data][unit_amount]"]),
            metadata: {
              evenement: p["metadata[evenement]"],
              prestation: p["metadata[prestation]"],
              debut: p["metadata[debut]"],
              prenom: p["metadata[prenom]"],
              total_cents: p["metadata[total_cents]"],
              acompte_cents: p["metadata[acompte_cents]"],
              ga_client_id: p["metadata[ga_client_id]"],
              ga_session_id: p["metadata[ga_session_id]"],
            },
          };
          sessions.set(id, s);
          return reponse(200, s);
        }
        const expire = chemin.match(/^\/checkout\/sessions\/(.+)\/expire$/);
        if (expire) {
          sessions.get(expire[1])!.status = "expired";
          return reponse(200, sessions.get(expire[1]));
        }
        const lu = chemin.match(/^\/checkout\/sessions\/(.+)$/);
        if (lu) return reponse(200, sessions.get(lu[1]));
        return reponse(404, { error: { message: "inconnu" } });
      },
    },
  };
  vm.createContext(contexte);
  vm.runInContext(
    // Quel que soit l'agenda configure dans le script, le test le remplace
    // par le faux agenda « Rdv Presta ».
    SOURCE.replace(/^var AGENDA_ID = '[^']*';$/m, "var AGENDA_ID = 'rdv-presta@group.calendar.google.com';"),
    contexte
  );

  const appeler = (nom: string, ...args: unknown[]) => {
    const r = (contexte[nom] as (...a: unknown[]) => { texte?: string })(...args);
    return r && r.texte ? JSON.parse(r.texte) : r;
  };

  return {
    envoisFidelite,
    envoisGa4,
    ga4Panne: () => (ga4EnPanne = true),
    cache,
    proprietes,
    recherches,
    contexte,
    evenements,
    perso,
    mails,
    appelsStripe,
    sessions,
    panne: () => (stripeEnPanne = true),
    panier: (id: string, opts: string[], date: string | null) =>
      appeler("panier_", JSON.parse(CATALOGUE), id, opts, date),
    reserver: (corps: Record<string, unknown>) =>
      appeler("doPost", { postData: { contents: JSON.stringify(corps) } }),
    get: (parametres: Record<string, string>) => appeler("doGet", { parameter: parametres }),
    menage: () => appeler("menage"),
    acompte: (catalogue: unknown, total: number) => appeler("acompte_", catalogue, total),
    relances: () =>
      [...proprietes.entries()]
        .filter(([k]) => k.startsWith("relance_"))
        .map(([, v]) => JSON.parse(v)),
    vieillirRelances: (minutes: number) => {
      for (const [k, v] of proprietes) {
        if (!k.startsWith("relance_")) continue;
        const r = JSON.parse(v);
        r.maj -= minutes * 60000;
        r.cree -= minutes * 60000;
        proprietes.set(k, JSON.stringify(r));
      }
    },
  };
}

// Un lundi suffisamment lointain pour etre toujours dans le futur, et dans
// l'horizon de reservation.
function lundiProchain(heure: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7 || 7) + 7);
  d.setUTCHours(heure, 0, 0, 0);
  return d.toISOString();
}

const CLIENTE = {
  prenom: "Léa",
  nom: "Test",
  telephone: "0600000000",
  email: "lea@exemple.fr",
};

describe("le prix du script est celui du site", () => {
  it("panier_ rend exactement composerPanier, pour toute prestation et toute combinaison d'options", () => {
    const s = monter();
    const ids = OPTIONS.map((o) => o.id);
    const combinaisons = Array.from({ length: 1 << ids.length }, (_, m) =>
      ids.filter((_, i) => m & (1 << i))
    );
    for (const p of PRESTATIONS) {
      for (const opts of combinaisons) {
        for (const date of ["2026-11-30", "2026-12-01", null]) {
          const attendu = composerPanier(p.id, opts, date)!;
          const obtenu = s.panier(p.id, opts, date);
          expect(obtenu.totalCents, `${p.id} ${opts} ${date}`).toBe(attendu.totalCents);
          expect(obtenu.dureeMin).toBe(attendu.dureeMin);
          expect(obtenu.options.map((o: { id: string }) => o.id)).toEqual(
            attendu.options.map((o) => o.id)
          );
        }
      }
    }
  });
});

describe("reserver", () => {
  let s: ReturnType<typeof monter>;
  beforeEach(() => {
    s = monter();
  });

  it("encaisse le prix du catalogue, jamais celui envoye par le navigateur", () => {
    const r = s.reserver({
      ...CLIENTE,
      prestationId: "semi-permanent",
      optionIds: ["french", "inventee"],
      debut: lundiProchain(9),
      // Champs qu'un navigateur trafique pourrait envoyer : ignores.
      total: "1 €",
      fin: lundiProchain(9.25),
    });
    expect(r.ok).toBe(true);
    const creation = s.appelsStripe.find((a) => a.chemin === "/checkout/sessions")!;
    // Acompte de 50 % de 85 euros, calcule sur le catalogue : 42,50 euros.
    expect(creation.champs!["line_items[0][price_data][unit_amount]"]).toBe("4250");
    expect(creation.champs!["metadata[total_cents]"]).toBe("8500");
    expect(r).toMatchObject({ montantCents: 4250, totalCents: 8500, version: 4 });
    // Et la duree bloquee dans l'agenda est celle du catalogue : 1h30 + 20 min.
    const e = s.evenements[0];
    expect((e.fin.getTime() - e.debut.getTime()) / 60000).toBe(110);
    expect(e.titre.startsWith("En attente de paiement")).toBe(true);
  });

  it("refuse un creneau deja occupe, sans ouvrir de paiement", () => {
    const corps = { ...CLIENTE, prestationId: "semi-permanent", debut: lundiProchain(9) };
    expect(s.reserver(corps).ok).toBe(true);
    const appels = s.appelsStripe.length;
    expect(s.reserver(corps)).toEqual({ ok: false, raison: "pris" });
    expect(s.appelsStripe.length).toBe(appels);
  });

  it("libere le creneau si Stripe ne repond pas", () => {
    s.panne();
    const r = s.reserver({ ...CLIENTE, prestationId: "semi-permanent", debut: lundiProchain(9) });
    expect(r).toEqual({ ok: false, erreur: "paiement indisponible" });
    expect(s.evenements.every((e) => e.supprime)).toBe(true);
  });

  it("refuse une prestation inconnue", () => {
    const r = s.reserver({ ...CLIENTE, prestationId: "gratuite", debut: lundiProchain(9) });
    expect(r.erreur).toBe("prestation inconnue");
  });
});

describe("apres le paiement", () => {
  let s: ReturnType<typeof monter>;
  let session: string;
  beforeEach(() => {
    s = monter();
    s.reserver({ ...CLIENTE, prestationId: "gel-naturel", debut: lundiProchain(9) });
    session = [...s.sessions.keys()][0];
  });

  it("ne confirme rien tant que Stripe ne dit pas paye", () => {
    expect(s.get({ action: "confirmer", session }).statut).toBe("non_paye");
    expect(s.mails).toHaveLength(0);
  });

  it("confirme un paiement une seule fois, meme si la page et le menage y arrivent tous les deux", () => {
    s.sessions.get(session)!.payment_status = "paid";
    const r = s.get({ action: "confirmer", session });
    expect(r).toMatchObject({ ok: true, statut: "paye", montantCents: 4750, totalCents: 9500 });
    s.get({ action: "confirmer", session });
    s.menage();
    expect(s.mails).toHaveLength(1);
    // Sans Session : le mail part a l'adresse de l'agenda principal.
    expect(s.mails[0].to).toBe("manon@exemple.fr");
    const e = s.evenements[0];
    expect(e.titre.startsWith("À recopier sur Planity")).toBe(true);
    expect(e.description).toContain("Total : 95 €");
    expect(e.description).toContain("acompte de 47,50 € payé en ligne");
    expect(e.description).toContain("reste 47,50 € à régler au studio");
  });

  it("annuler libere le creneau et ferme la session", () => {
    expect(s.get({ action: "annuler", session }).statut).toBe("annule");
    expect(s.evenements[0].supprime).toBe(true);
    expect(s.sessions.get(session)!.status).toBe("expired");
  });

  it("annuler ne touche jamais un rendez-vous paye", () => {
    s.sessions.get(session)!.payment_status = "paid";
    expect(s.get({ action: "annuler", session }).statut).toBe("paye");
    expect(s.evenements[0].supprime).toBe(false);
  });

  it("le menage libere un paiement expire et garde un paiement en cours", () => {
    s.menage();
    expect(s.evenements[0].supprime).toBe(false);
    s.sessions.get(session)!.status = "expired";
    s.menage();
    expect(s.evenements[0].supprime).toBe(true);
  });

  it("le menage confirme une cliente qui a paye puis ferme l'onglet", () => {
    s.sessions.get(session)!.payment_status = "paid";
    s.menage();
    expect(s.mails).toHaveLength(1);
    expect(s.evenements[0].tags.statut).toBe("paye");
  });

  it("refuse un identifiant de session fantaisiste", () => {
    expect(s.get({ action: "confirmer", session: "../../charges" }).erreur).toBe(
      "session invalide"
    );
  });
});

describe("deux agendas", () => {
  it("un rendez-vous personnel bloque le creneau, et la reservation s'ecrit dans Rdv Presta", () => {
    const s = monter();
    const debut = new Date(lundiProchain(9));
    s.perso.push({
      id: "perso1",
      titre: "Dentiste",
      debut,
      fin: new Date(debut.getTime() + 3600000),
      description: "",
      tags: {},
      cree: new Date(),
      supprime: false,
    });
    expect(
      s.reserver({ ...CLIENTE, prestationId: "semi-permanent", debut: debut.toISOString() })
    ).toEqual({ ok: false, raison: "pris" });

    const r = s.reserver({ ...CLIENTE, prestationId: "semi-permanent", debut: lundiProchain(11) });
    expect(r.ok).toBe(true);
    // Ecrit dans Rdv Presta, jamais dans l'agenda personnel.
    expect(s.evenements).toHaveLength(1);
    expect(s.perso).toHaveLength(1);
  });

  it("le mail part toujours a l'adresse du compte, pas a l'identifiant de Rdv Presta", () => {
    const s = monter();
    s.reserver({ ...CLIENTE, prestationId: "semi-permanent", debut: lundiProchain(9) });
    const session = [...s.sessions.keys()][0];
    s.sessions.get(session)!.payment_status = "paid";
    s.get({ action: "confirmer", session });
    expect(s.mails[0].to).toBe("manon@exemple.fr");
  });
});

describe("free/busy", () => {
  it("l'affichage passe par free/busy quand le service est active, la reservation reste exacte", () => {
    const s = monter();
    const appels: unknown[] = [];
    s.contexte.Calendar = {
      Freebusy: {
        query: (q: unknown) => {
          appels.push(q);
          return {
            calendars: {
              primary: { busy: [{ start: "2026-12-07T09:00:00Z", end: "2026-12-07T10:00:00Z" }] },
            },
          };
        },
      },
    };
    const r = s.get({ action: "occupations", debut: "2026-12-07T00:00:00Z", fin: "2026-12-08T00:00:00Z" });
    expect(r.occupations).toEqual([
      { debut: "2026-12-07T09:00:00.000Z", fin: "2026-12-07T10:00:00.000Z" },
    ]);
    // Une seule requete, pour les deux agendas.
    expect(appels).toHaveLength(1);
    expect((appels[0] as { items: { id: string }[] }).items.map((i) => i.id)).toEqual([
      "rdv-presta@group.calendar.google.com",
      "primary",
    ]);

    // La verification au moment de reserver ne passe pas par free/busy.
    s.reserver({ ...CLIENTE, prestationId: "semi-permanent", debut: lundiProchain(9) });
    expect(appels).toHaveLength(1);
  });

  it("un agenda illisible fait echouer l'affichage plutot que de le montrer vide", () => {
    const s = monter();
    s.contexte.Calendar = {
      Freebusy: {
        query: () => ({ calendars: { primary: { errors: [{ reason: "notFound" }] } } }),
      },
    };
    expect(() =>
      s.get({ action: "occupations", debut: "2026-12-07T00:00:00Z", fin: "2026-12-08T00:00:00Z" })
    ).toThrow(/free\/busy/);
  });
});

describe("memoire des disponibilites", () => {
  const periode = () => ({
    action: "occupations",
    debut: new Date().toISOString(),
    fin: new Date(Date.now() + 61 * 86400000).toISOString(),
  });

  it("la premiere lecture calcule, la suivante lit la memoire sans relire l'agenda", () => {
    const s = monter();
    let lectures = 0;
    s.contexte.Calendar = {
      Freebusy: { query: () => (lectures++, { calendars: { primary: { busy: [] } } }) },
    };
    expect(s.get(periode())).toMatchObject({ ok: true, memoire: false, source: "freebusy" });
    expect(s.get(periode())).toMatchObject({ ok: true, memoire: true });
    expect(lectures).toBe(1);
  });

  it("un creneau bloque puis libere se voit tout de suite, sans attendre le menage", () => {
    const s = monter();
    s.get(periode());
    s.reserver({ ...CLIENTE, prestationId: "semi-permanent", debut: lundiProchain(9) });
    expect(s.get(periode()).occupations).toHaveLength(1);
    const session = [...s.sessions.keys()][0];
    s.get({ action: "annuler", session });
    const r = s.get(periode());
    expect(r.memoire).toBe(true);
    expect(r.occupations).toHaveLength(0);
  });

  it("la reservation relit l'agenda en direct, meme si la memoire le croit libre", () => {
    const s = monter();
    s.get(periode());
    // Manon bloque un creneau a la main : la memoire ne le sait pas encore.
    const debut = new Date(lundiProchain(9));
    s.perso.push({
      id: "planity1",
      titre: "Rdv Planity",
      debut,
      fin: new Date(debut.getTime() + 3600000),
      description: "",
      tags: {},
      cree: new Date(),
      supprime: false,
    });
    expect(s.get(periode()).occupations).toHaveLength(0);
    expect(
      s.reserver({ ...CLIENTE, prestationId: "semi-permanent", debut: debut.toISOString() })
    ).toEqual({ ok: false, raison: "pris" });
  });

  it("le menage recalcule la memoire", () => {
    const s = monter();
    s.get(periode());
    const avant = JSON.parse(s.cache.get("occupations")!).calculeLe;
    s.cache.set(
      "occupations",
      JSON.stringify({ ...JSON.parse(s.cache.get("occupations")!), calculeLe: "ancien" })
    );
    s.menage();
    expect(JSON.parse(s.cache.get("occupations")!).calculeLe).not.toBe("ancien");
    expect(avant).toBeTruthy();
  });
});

describe("menage allege et surveille", () => {
  it("ne demande a Google que les creneaux en attente, et ignore les autres rendez-vous", () => {
    const s = monter();
    s.reserver({ ...CLIENTE, prestationId: "semi-permanent", debut: lundiProchain(9) });
    const session = [...s.sessions.keys()][0];
    s.sessions.get(session)!.status = "expired";
    heureForcee = "12";
    try {
      s.menage();
    } finally {
      heureForcee = null;
    }
    expect(s.recherches).toEqual(["En attente de paiement"]);
    expect(s.evenements[0].supprime).toBe(true);
  });

  it("entre 4h et 5h, le menage relit tout l'agenda, sans recherche", () => {
    const s = monter();
    heureForcee = "04";
    try {
      s.menage();
    } finally {
      heureForcee = null;
    }
    expect(s.recherches).toEqual([]);
  });

  it("un menage lent envoie une alerte a ALERTE_MAIL, une seule fois par jour", () => {
    const s = monter();
    s.proprietes.set("ALERTE_MAIL", "anthony@exemple.fr");
    s.contexte.SEUIL_JOUR_MS = -1;
    s.contexte.PASSAGES_MIN = 1;
    s.menage();
    s.menage();
    expect(s.mails).toHaveLength(1);
    expect(s.mails[0].to).toBe("anthony@exemple.fr");
    expect(s.mails[0].subject).toContain("lent");
  });

  it("un seul passage long ne suffit pas : la projection attend la moyenne du jour", () => {
    const s = monter();
    s.contexte.SEUIL_JOUR_MS = -1;
    for (let i = 0; i < 11; i++) s.menage();
    expect(s.mails).toHaveLength(0);
    s.menage();
    expect(s.mails).toHaveLength(1);
    expect(s.mails[0].body).toContain("12 passages");
  });

  it("la projection se fait sur la moyenne, pas sur le dernier passage", () => {
    const s = monter();
    // 11 passages de 2 s et un de 26 s : 4 s de moyenne, soit 10 min par jour.
    const jour = formatDate(new Date(), "Europe/Paris", "yyyy-MM-dd");
    s.proprietes.set("MENAGE_CUMUL", `${jour}|22000|11`);
    (s.contexte.surveillerDuree_ as (ms: number) => void)(26000);
    expect(s.mails).toHaveLength(0);
    expect(s.proprietes.get("MENAGE_CUMUL")).toBe(`${jour}|48000|12`);
  });

  it("le cumul repart a zero chaque jour", () => {
    const s = monter();
    s.proprietes.set("MENAGE_CUMUL", "2000-01-01|99999999|500");
    (s.contexte.surveillerDuree_ as (ms: number) => void)(1000);
    expect(s.proprietes.get("MENAGE_CUMUL")).toMatch(/\|1000\|1$/);
    expect(s.mails).toHaveLength(0);
  });

  it("un menage rapide n'envoie rien, mais note sa duree", () => {
    const s = monter();
    s.menage();
    expect(s.mails).toHaveLength(0);
    expect(s.proprietes.has("MENAGE_DUREE_MS")).toBe(true);
  });
});

describe("occupations", () => {
  it("ne rend que les heures, jamais le titre ni la description", () => {
    const s = monter();
    s.reserver({ ...CLIENTE, prestationId: "semi-permanent", debut: lundiProchain(9) });
    const debut = new Date(Date.now()).toISOString();
    const fin = new Date(Date.now() + 30 * 86400000).toISOString();
    const r = s.get({ action: "occupations", debut, fin });
    expect(r.occupations).toHaveLength(1);
    expect(Object.keys(r.occupations[0]).sort()).toEqual(["debut", "fin"]);
  });
});

describe("acompte", () => {
  it("acompte_ rend exactement acompteCents du site, pour toute prestation et toute option", () => {
    const s = monter();
    const ids = OPTIONS.map((o) => o.id);
    for (const p of PRESTATIONS) {
      for (let m = 0; m < 1 << ids.length; m++) {
        const opts = ids.filter((_, i) => m & (1 << i));
        const total = composerPanier(p.id, opts, null)!.totalCents;
        expect(s.acompte(JSON.parse(CATALOGUE), total), `${p.id} ${opts}`).toBe(acompteCents(total));
      }
    }
  });

  it("sans taux dans le catalogue, encaisse le prix complet plutot que moins", () => {
    const s = monter();
    expect(s.acompte({ prestations: [], options: [] }, 7000)).toBe(7000);
    expect(s.acompte({ tauxAcompte: 0 }, 7000)).toBe(7000);
    expect(s.acompte({ tauxAcompte: 2 }, 7000)).toBe(7000);
  });

  it("accepte une cliente qui n'a donne qu'un prenom", () => {
    const s = monter();
    const r = s.reserver({ ...CLIENTE, nom: "", prenom: "Léa", prestationId: "semi-permanent", debut: lundiProchain(9) });
    expect(r.ok).toBe(true);
    expect(s.evenements[0].titre.endsWith("· Léa")).toBe(true);
  });
});

describe("GA4 cote serveur (Measurement Protocol)", () => {
  const GA = { ga_client_id: "123456789.1700000000", ga_session_id: "1700000123" };

  function reserverPayer(s: ReturnType<typeof monter>, extra: Record<string, unknown>) {
    const r = s.reserver({ ...CLIENTE, prestationId: "gel-naturel", debut: lundiProchain(9), ...extra });
    const session = [...s.sessions.keys()][0];
    s.sessions.get(session)!.payment_status = "paid";
    return { r, session };
  }

  it("envoie begin_checkout puis booking_confirmed et purchase, une seule fois, avec la valeur totale", () => {
    const s = monter();
    s.proprietes.set("GA4_API_SECRET", "secret-test");
    const { r, session } = reserverPayer(s, GA);
    expect(r.ga_serveur).toBe(true);
    expect(s.envoisGa4).toHaveLength(1);
    const debut = s.envoisGa4[0].corps;
    expect(debut.client_id).toBe(GA.ga_client_id);
    expect(debut.events[0]).toMatchObject({
      name: "begin_checkout",
      params: { value: 95, currency: "EUR", acompte: 47.5, session_id: GA.ga_session_id },
    });
    expect(s.envoisGa4[0].url).toContain("measurement_id=G-N032H9NZ3E");

    expect(s.get({ action: "confirmer", session }).ga_serveur).toBe(true);
    s.get({ action: "confirmer", session });
    s.menage();
    expect(s.envoisGa4).toHaveLength(2);
    const fin = s.envoisGa4[1].corps.events;
    expect(fin.map((e) => e.name)).toEqual(["booking_confirmed", "purchase"]);
    expect(fin[0].params).toMatchObject({
      value: 95,
      acompte: 47.5,
      transaction_id: session,
      session_id: GA.ga_session_id,
    });
  });

  it("une cliente qui ferme l'onglet est quand meme comptee, par le menage", () => {
    const s = monter();
    s.proprietes.set("GA4_API_SECRET", "secret-test");
    reserverPayer(s, GA);
    s.menage();
    expect(s.envoisGa4.map((e) => e.corps.events[0].name)).toEqual(["begin_checkout", "booking_confirmed"]);
  });

  it("n'envoie rien sans les identifiants GA4, donc sans consentement", () => {
    const s = monter();
    s.proprietes.set("GA4_API_SECRET", "secret-test");
    const { r, session } = reserverPayer(s, {});
    expect(r.ga_serveur).toBe(false);
    expect(s.get({ action: "confirmer", session }).ga_serveur).toBe(false);
    expect(s.envoisGa4).toHaveLength(0);
  });

  it("ignore des identifiants mal formes", () => {
    const s = monter();
    s.proprietes.set("GA4_API_SECRET", "secret-test");
    const { r } = reserverPayer(s, { ga_client_id: "<script>", ga_session_id: "x" });
    expect(r.ga_serveur).toBe(false);
    expect(s.envoisGa4).toHaveLength(0);
  });

  it("n'envoie rien sans cle secrete : le site garde alors ses envois", () => {
    const s = monter();
    const { r, session } = reserverPayer(s, GA);
    expect(r.ga_serveur).toBe(false);
    expect(s.get({ action: "confirmer", session }).ga_serveur).toBe(false);
    expect(s.envoisGa4).toHaveLength(0);
  });

  it("une panne de GA4 ne fait jamais echouer la reservation", () => {
    const s = monter();
    s.proprietes.set("GA4_API_SECRET", "secret-test");
    s.ga4Panne();
    const { r, session } = reserverPayer(s, GA);
    expect(r.ok).toBe(true);
    expect(r.ga_serveur).toBe(false);
    expect(s.get({ action: "confirmer", session }).statut).toBe("paye");
  });
});

describe("relances des reservations non finalisees", () => {
  const ID = "a1b2c3d4-e5f6-4789-9abc-def012345678";
  const partiel = (extra: Record<string, unknown> = {}) => ({
    action: "relance",
    relanceId: ID,
    prenom: "Léa",
    nom: "Martin",
    telephone: "06 00 00 00 00",
    email: "",
    prestationId: "semi-permanent",
    optionIds: ["french"],
    debut: lundiProchain(9),
    ...extra,
  });

  it("une saisie partielle n'ouvre jamais de paiement ni ne bloque de creneau", () => {
    const s = monter();
    const r = s.reserver(partiel());
    expect(r).toMatchObject({ ok: true, enregistre: true, version: 4 });
    expect(s.appelsStripe).toHaveLength(0);
    expect(s.evenements).toHaveLength(0);
    expect(s.relances()[0]).toMatchObject({
      etape: "coordonnees",
      telephone: "06 00 00 00 00",
      prestation: "Semi-permanent + French",
      totalCents: 8500,
    });
  });

  it("exige un telephone ou un email valide", () => {
    const s = monter();
    expect(s.reserver(partiel({ telephone: "06", email: "pas-un-mail" })).enregistre).toBe(false);
    expect(s.reserver(partiel({ relanceId: "x" })).enregistre).toBe(false);
    expect(s.relances()).toHaveLength(0);
  });

  it("complete la meme entree au lieu d'en creer une seconde", () => {
    const s = monter();
    s.reserver(partiel());
    s.reserver(partiel({ email: "lea@exemple.fr" }));
    expect(s.relances()).toHaveLength(1);
    expect(s.relances()[0]).toMatchObject({ telephone: "06 00 00 00 00", email: "lea@exemple.fr" });
  });

  it("un seul mail 30 minutes apres la derniere saisie, a Manon et aux adresses de RELANCE_MAILS", () => {
    const s = monter();
    s.proprietes.set("RELANCE_MAILS", "anthony@exemple.fr");
    s.reserver(partiel());
    s.vieillirRelances(29);
    s.menage();
    expect(s.mails).toHaveLength(0);
    s.vieillirRelances(2);
    s.menage();
    s.menage();
    expect(s.mails).toHaveLength(1);
    expect(s.mails[0].to).toBe("manon@exemple.fr,anthony@exemple.fr");
    expect(s.mails[0].subject).toContain("Réservation non finalisée : Léa Martin");
    expect(s.mails[0].body).toContain("06 00 00 00 00");
    expect(s.mails[0].body).toContain("Semi-permanent + French");
    expect(s.mails[0].body).toContain("coordonnées saisies");
  });

  it("le clic sur payer note l'acompte, et une page Stripe ouverte attend son expiration", () => {
    const s = monter();
    s.reserver(partiel());
    const r = s.reserver({ ...CLIENTE, relanceId: ID, prestationId: "semi-permanent", optionIds: ["french"], debut: lundiProchain(9) });
    expect(r.ok).toBe(true);
    expect(s.relances()[0]).toMatchObject({ etape: "stripe", acompteCents: 4250 });
    const session = [...s.sessions.keys()][0];
    s.vieillirRelances(40);
    s.menage();
    expect(s.mails).toHaveLength(0); // session encore ouverte
    s.sessions.get(session)!.status = "expired";
    s.menage();
    const relance = s.mails.filter((m) => m.subject.startsWith("Réservation non finalisée"));
    expect(relance).toHaveLength(1);
    expect(relance[0].body).toContain("acompte 42,50 €");
    expect(relance[0].body).toContain("page de paiement Stripe ouverte");
  });

  it("aucune relance si la reservation est confirmee, et la demande est effacee", () => {
    const s = monter();
    s.reserver(partiel());
    s.reserver({ ...CLIENTE, relanceId: ID, prestationId: "semi-permanent", debut: lundiProchain(9) });
    const session = [...s.sessions.keys()][0];
    s.sessions.get(session)!.payment_status = "paid";
    s.get({ action: "confirmer", session });
    s.vieillirRelances(60);
    s.menage();
    expect(s.mails.filter((m) => m.subject.startsWith("Réservation non finalisée"))).toHaveLength(0);
    expect(s.relances()).toHaveLength(0);
  });

  it("un creneau pris au clic sur payer est quand meme signale", () => {
    const s = monter();
    s.reserver({ ...CLIENTE, prestationId: "semi-permanent", debut: lundiProchain(9) });
    const r = s.reserver({ ...CLIENTE, relanceId: ID, prestationId: "semi-permanent", debut: lundiProchain(9) });
    expect(r.raison).toBe("pris");
    expect(s.relances()[0].etape).toBe("paiement");
  });

  it("supprime toute demande au bout de 30 jours, signalee ou non", () => {
    const s = monter();
    s.reserver(partiel());
    s.vieillirRelances(31);
    s.menage();
    expect(s.relances()).toHaveLength(1); // signalee, gardee
    s.vieillirRelances(30 * 24 * 60);
    s.menage();
    expect(s.relances()).toHaveLength(0);
  });

  it("n'envoie aucune donnee de la demande a GA4", () => {
    const s = monter();
    s.proprietes.set("GA4_API_SECRET", "secret-test");
    s.reserver(partiel({ email: "lea@exemple.fr" }));
    s.reserver({
      ...CLIENTE,
      relanceId: ID,
      prestationId: "semi-permanent",
      debut: lundiProchain(9),
      ga_client_id: "123.456",
      ga_session_id: "789",
    });
    const tout = JSON.stringify(s.envoisGa4);
    expect(tout).not.toMatch(/lea@exemple|0600000000|06 00 00|Léa|Martin|Test/);
  });
});

describe("reservation sans acompte (version 4)", () => {
  const GA = { ga_client_id: "123456789.1700000000", ga_session_id: "1700000123" };
  const sansAcompte = (extra: Record<string, unknown> = {}) => ({
    ...CLIENTE,
    prestationId: "gel-naturel",
    debut: lundiProchain(9),
    sansAcompte: true,
    ...extra,
  });

  it("confirme le rendez-vous tout de suite, sans jamais appeler Stripe", () => {
    const s = monter();
    const r = s.reserver(sansAcompte({ total: "1 €" }));
    expect(r).toMatchObject({ ok: true, version: 4, statut: "confirme", totalCents: 9500, prenom: "Léa" });
    expect(r.id).toMatch(/^rdv_[A-Za-z0-9]+$/);
    expect(r.url).toBeUndefined();
    expect(s.appelsStripe).toHaveLength(0);
    expect(s.evenements).toHaveLength(1);
    const e = s.evenements[0];
    expect(e.titre.startsWith("À recopier sur Planity · ")).toBe(true);
    expect(e.tags.statut).toBe("paye");
    expect(e.description).toContain("Paiement : au studio");
    expect(e.description).not.toMatch(/acompte/i);
  });

  it("previent Manon et envoie une confirmation a la cliente, sans parler d'acompte", () => {
    const s = monter();
    s.reserver(sansAcompte());
    expect(s.mails.map((m) => m.to)).toEqual(["manon@exemple.fr", "lea@exemple.fr"]);
    expect(s.mails[0].subject).toMatch(/^Nouveau rendez-vous : /);
    expect(s.mails[0].body).toContain("Planity");
    const cliente = s.mails[1];
    expect(cliente.subject).toContain("est confirmé");
    expect(cliente.body).toContain("95 €, à régler au studio");
    expect(cliente.body).toContain("06 81 80 59 56");
    for (const m of s.mails) expect(`${m.subject} ${m.body}`).not.toMatch(/acompte|stripe/i);
  });

  it("le menage ne libere jamais un rendez-vous sans acompte", () => {
    const s = monter();
    s.reserver(sansAcompte());
    s.evenements[0].cree = new Date(Date.now() - 3600000);
    s.menage();
    expect(s.evenements[0].supprime).toBe(false);
  });

  it("refuse un creneau deja pris", () => {
    const s = monter();
    s.reserver(sansAcompte());
    expect(s.reserver(sansAcompte()).raison).toBe("pris");
    expect(s.evenements.filter((e) => !e.supprime)).toHaveLength(1);
  });

  it("envoie booking_confirmed et purchase a GA4, valeur totale, sans acompte", () => {
    const s = monter();
    s.proprietes.set("GA4_API_SECRET", "secret-test");
    const r = s.reserver(sansAcompte(GA));
    expect(r.ga_serveur).toBe(true);
    expect(s.envoisGa4).toHaveLength(1);
    const ev = s.envoisGa4[0].corps.events;
    expect(ev.map((e: { name: string }) => e.name)).toEqual(["booking_confirmed", "purchase"]);
    expect(ev[1].params).toMatchObject({ value: 95, currency: "EUR", transaction_id: r.id });
    expect(ev[1].params.acompte).toBeUndefined();
  });

  it("efface la demande de relance : un rendez-vous confirme n'est jamais relance", () => {
    const s = monter();
    const ID = "a1b2c3d4-e5f6-4789-9abc-def012345678";
    s.reserver({ action: "relance", relanceId: ID, prenom: "Léa", telephone: "06 00 00 00 00", prestationId: "gel-naturel", debut: lundiProchain(9) });
    expect(s.relances()).toHaveLength(1);
    s.reserver(sansAcompte({ relanceId: ID }));
    expect(s.relances()).toHaveLength(0);
    s.vieillirRelances(60);
    s.menage();
    expect(s.mails.filter((m) => m.subject.startsWith("Réservation non finalisée"))).toHaveLength(0);
  });
});

describe("carte de fidelite", () => {
  const rdv = () => ({ ...CLIENTE, email: "Lea@Exemple.fr", prestationId: "gel-naturel", debut: lundiProchain(9), sansAcompte: true });

  it("n'envoie rien tant que la cle n'est pas posee", () => {
    const s = monter();
    s.reserver(rdv());
    s.menage();
    expect(s.envoisFidelite).toHaveLength(0);
  });

  it("previent la carte des la reservation, avec l'email et le jour du rendez-vous", () => {
    const s = monter();
    s.proprietes.set("FIDELITE_CLE", "cle-test");
    s.reserver(rdv());
    expect(s.envoisFidelite).toHaveLength(1);
    expect(s.envoisFidelite[0].cle).toBe("cle-test");
    expect(s.envoisFidelite[0].rdv).toEqual([{ email: "lea@exemple.fr", date: lundiProchain(9).slice(0, 10) }]);
  });

  it("un rendez-vous supprime de l'agenda disparait de la liste suivante", () => {
    const s = monter();
    s.proprietes.set("FIDELITE_CLE", "cle-test");
    s.reserver(rdv());
    s.evenements[0].supprime = true;
    s.menage();
    expect(s.envoisFidelite.at(-1)!.rdv).toEqual([]);
  });

  it("le menage n'envoie qu'une fois par heure", () => {
    const s = monter();
    s.proprietes.set("FIDELITE_CLE", "cle-test");
    s.menage();
    s.menage();
    expect(s.envoisFidelite).toHaveLength(1);
  });

  it("ignore un creneau encore en attente de paiement et un evenement sans email", () => {
    const s = monter();
    s.proprietes.set("FIDELITE_CLE", "cle-test");
    const debut = new Date(lundiProchain(14));
    s.evenements.push(
      { id: "a", titre: "En attente de paiement · x", debut, fin: debut, description: "Email : x@y.fr", tags: { statut: "attente" }, cree: new Date(), supprime: false },
      { id: "b", titre: "Rdv tel", debut, fin: debut, description: "Cliente au telephone", tags: {}, cree: new Date(), supprime: false },
    );
    (s.contexte.envoyerRdvFidelite_ as (d: Date) => number)(new Date());
    expect(s.envoisFidelite.at(-1)!.rdv).toEqual([]);
  });
});

describe("couleurs de l'agenda", () => {
  const couleur = (s: ReturnType<typeof monter>, titre: string) =>
    (s.contexte.couleurPour_ as (t: string) => string | null)(titre);

  it("lit la prestation dans les titres reels de Manon", () => {
    const s = monter();
    const attendu: [string, string | null][] = [
      ["Tonia remplissage", "7"],
      ["Elise semi-permanent", "4"],
      ["Coline semi", "4"],
      ["Noelle semi-permanent épilation teinture", "4"],
      ["Sophie semi-permanent + sourcils épil et teinture", "4"],
      ["Anita fille Sophie gel rallongement + Nail art", "3"],
      ["À recopier sur Planity · Gel sur ongles naturels + Baby boomer · Julie Pierre", "3"],
      ["Remplissage gel · Léa", "7"],
      ["Dépose gel & soin japonais · Léa", "6"],
      ["Semi-permanent pieds · Léa", "2"],
      ["Soin signature pieds + semi-permanent", "2"],
      ["Épilation sourcils", "1"],
      ["Teinture cils ou sourcils", "1"],
      ["Repas", "8"],
      ["Perso dentiste", "8"],
      ["Marie", null],
      ["Diagnostic ongulaire", null],
    ];
    for (const [titre, c] of attendu) expect([titre, couleur(s, titre)]).toEqual([titre, c]);
  });

  it("un rendez-vous pris sur le site est colore des sa creation", () => {
    const s = monter();
    s.reserver({ ...CLIENTE, prestationId: "gel-naturel", debut: lundiProchain(9), sansAcompte: true });
    expect(s.evenements[0].couleur).toBe("3");
  });

  it("le menage colore les rendez-vous ecrits a la main, des deux agendas", () => {
    const s = monter();
    const debut = new Date(lundiProchain(11));
    const fin = new Date(debut.getTime() + 3600000);
    const evt = (id: string, titre: string, extra = {}) => ({ id, titre, debut, fin, description: "", tags: {}, cree: new Date(), supprime: false, ...extra });
    s.evenements.push(evt("a", "Tonia remplissage"), evt("b", "Marie"));
    s.perso.push(evt("c", "Repas"));
    s.menage();
    expect(s.evenements.find((e) => e.id === "a")!.couleur).toBe("7");
    expect(s.evenements.find((e) => e.id === "b")!.couleur).toBeUndefined();
    expect(s.perso[0].couleur).toBe("8");
  });

  it("n'ecrase jamais une couleur choisie a la main", () => {
    const s = monter();
    const debut = new Date(lundiProchain(11));
    s.evenements.push({ id: "a", titre: "Tonia remplissage", debut, fin: debut, description: "", tags: {}, cree: new Date(), supprime: false, couleur: "11" });
    (s.contexte.colorerAgendas_ as (d: Date) => number)(new Date());
    expect(s.evenements[0].couleur).toBe("11");
  });

  it("suit un titre modifie tant que la couleur est celle qu'il a posee", () => {
    const s = monter();
    const debut = new Date(lundiProchain(11));
    s.evenements.push({ id: "a", titre: "Tonia semi", debut, fin: debut, description: "", tags: {}, cree: new Date(), supprime: false });
    const colorer = () => (s.contexte.colorerAgendas_ as (d: Date) => number)(new Date());
    colorer();
    expect(s.evenements[0].couleur).toBe("4");
    s.evenements[0].titre = "Tonia remplissage";
    colorer();
    expect(s.evenements[0].couleur).toBe("7");
    // Manon choisit le rouge : on n'y touche plus, meme si le titre change.
    s.evenements[0].couleur = "11";
    s.evenements[0].titre = "Tonia gel";
    colorer();
    expect(s.evenements[0].couleur).toBe("11");
  });

  it("un evenement qui refuse la couleur n'empeche pas les autres", () => {
    const s = monter();
    const e = { getTitle: () => "Tonia remplissage", getColor: () => "", getTag: () => null, setColor: () => { throw new Error("invitee"); }, setTag: () => {} };
    expect((s.contexte.colorer_ as (e: unknown) => boolean)(e)).toBe(false);
  });
});
