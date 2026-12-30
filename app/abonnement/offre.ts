// Offre d'abonnement de Manon, telle qu'elle la signe au studio : une
// seance par mois pendant 12 mois, 12 prelevements. Les montants sont
// des supplements MENSUELS. On n'affiche jamais le prix a la seance a cote :
// il se lisait comme le prix de l'abonnement (decision du 30 decembre 2026).
// Toute modification se fait ici, et nulle part ailleurs.

export type Formule = { id: string; nom: string; prixMois: number };
export type Option = { id: string; nom: string; frequence: string; prixMois: number };

export const FORMULES: Formule[] = [
  { id: "semi", nom: "Semi-permanent", prixMois: 63 },
  { id: "remplissage", nom: "Remplissage gel", prixMois: 91 },
];

export const OPTIONS: Option[] = [
  { id: "nail-art", nom: "Nail art illimité", frequence: "À chaque séance", prixMois: 10 },
  { id: "teinture", nom: "Teinture sourcils ou cils", frequence: "1 fois par mois", prixMois: 18 },
  { id: "pieds", nom: "Soin callus et semi-permanent pieds", frequence: "3 fois par an", prixMois: 34 },
  { id: "sourcils", nom: "Épilation sourcils", frequence: "1 fois par mois", prixMois: 13 },
  { id: "levre", nom: "Épilation lèvre", frequence: "1 fois par mois", prixMois: 11 },
  { id: "menton", nom: "Épilation menton", frequence: "1 fois par mois", prixMois: 11 },
  { id: "visage", nom: "Épilation visage complet", frequence: "1 fois par mois", prixMois: 45 },
];

export const INCLUS = ["Nail art simple (moins de 5 €) inclus", "Réparation sous 3 jours incluse"];

export type Lignes = { nom: string; prixMois: number }[];

/** Total mensuel et detail. Une formule inconnue retombe sur la premiere ;
 *  une option inconnue est ignoree, jamais comptee. */
export function calculer(formuleId: string, optionIds: string[]): { total: number; lignes: Lignes } {
  const formule = FORMULES.find((f) => f.id === formuleId) ?? FORMULES[0];
  const lignes: Lignes = [{ nom: formule.nom, prixMois: formule.prixMois }];
  for (const o of OPTIONS) {
    if (optionIds.includes(o.id)) lignes.push({ nom: o.nom, prixMois: o.prixMois });
  }
  return { total: lignes.reduce((s, l) => s + l.prixMois, 0), lignes };
}
