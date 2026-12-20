// Le fichier llms.txt, ecrit pour les IA, fabrique a partir des memes donnees
// que la page. Il etait recopie a la main dans public/ et s'etait decale :
// prix, horaires et mode de reservation faux, sans que rien ne le signale.

import { FAQ, SERVICES, SITE } from "./site";

const URL_SITE = "https://manonjeanpert.com";

function plat(t: string): string {
  return t.replace(/\s+/g, " ").trim();
}

const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];

/** « Lundi — Jeudi » devient « Lundi au jeudi », « Vendredi — Samedi » devient « Vendredi et samedi ». */
export function plageDeJours(jours: string): string {
  const [debut, fin] = jours.split("—").map((j) => j.trim());
  if (!fin) return debut;
  const suite = JOURS.indexOf(fin) - JOURS.indexOf(debut) === 1;
  return `${debut} ${suite ? "et" : "au"} ${fin.toLowerCase()}`;
}

export function texteLlms(): string {
  const a = SITE.address;
  const lignes: string[] = [
    `# ${SITE.name}, prothésiste ongulaire à Lyon 6`,
    "",
    `> Studio privé à Lyon 6 (${a.street}, ${a.postalCode} ${a.city}, à deux pas du Parc de la Tête d'Or). Pose semi-permanente, gel sur ongles naturels, rallongement gel, rituel japonais et manucure russe. Chaque rendez-vous commence par un diagnostic de l'ongle. Réservation en ligne 24h/24 sur le site, sans rien payer en ligne, ou par téléphone au ${SITE.phone}.`,
    "",
    "## Contact",
    "",
    `- **Adresse** : ${a.street}, ${a.postalCode} ${a.city}, France`,
    `- **Téléphone et WhatsApp** : ${SITE.phone}`,
    `- **Réserver en ligne** : ${URL_SITE}/reserver/`,
    `- **Aussi sur Planity** : ${SITE.planityUrl}`,
    `- **Instagram** : ${SITE.instagramUrl}`,
    `- **Avis Google** : ${SITE.googleRating} sur 5 (${SITE.googleReviewCount} avis)`,
    "",
    "## Horaires",
    "",
    ...SITE.hours.map((h) => `- ${plageDeJours(h.day)} : ${h.time.replace(" — ", " à ")}`),
    "",
    "## Prestations et tarifs",
    "",
    ...SERVICES.map((s) => `- **${s.name}** : ${s.price} (${s.duration}). ${plat(s.description)}`),
    "",
    "Tout se règle au studio, en espèces ou par carte bancaire.",
    "",
    "## Pages",
    "",
    `- [Accueil](${URL_SITE}/) : prestations, tarifs, méthode, galerie, avis, studio, FAQ`,
    `- [Prendre rendez-vous](${URL_SITE}/reserver/)`,
    `- [Mentions légales](${URL_SITE}/mentions-legales/)`,
    "",
    "## Questions fréquentes",
    "",
    ...FAQ.map((f) => `- **${f.q}** ${plat(f.a)}`),
    "",
  ];
  return lignes.join("\n");
}
