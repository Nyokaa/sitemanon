// Catalogue des prestations reservables en ligne.
//
// Prix et textes donnes par Manon (3 decembre 2026). Planity n'ayant pas
// d'API, rien ne synchronise les deux : un prix change sur Planity doit
// etre change ici.
//
// Module PUR : aucune entree-sortie, testable sans rien monter.

export type CategorieId =
  | "mains"
  | "soins-mains"
  | "depose"
  | "pieds"
  | "epilation"
  | "regard";

export type Prestation = {
  id: string;
  categorie: CategorieId;
  nom: string;
  description: string;
  dureeMin: number;
  prixCents: number;
  /** Supplements proposes avec cette prestation. */
  options: string[];
  /**
   * Fiche detaillee, affichee quand la prestation est choisie. Textes de
   * Manon (3 decembre 2026). dureeMin reste la duree reservee dans
   * l'agenda : la plus longue de la fourchette annoncee.
   */
  detail?: Detail;
  /**
   * Absente de la liste et muette pour le pixel : on n'y arrive que par son
   * adresse (/reserver/?prestation=...). Sert aux paiements d'essai.
   */
  cachee?: boolean;
};

export type Detail = {
  /** Trois points cles, visibles d'emblee ; le reste se deplie. */
  points: string[];
  /** Ce qui est compris : une phrase, ou une liste a puces. */
  inclus: string | string[];
  /** Precisions affichees sous « Inclus ». */
  notes?: string[];
  /** Duree annoncee, parfois une fourchette (« 1 h à 1 h 30 »). */
  duree: string;
  /** « Ce que vous y gagnez ». */
  gain: string;
};

export type Option = {
  id: string;
  nom: string;
  description: string;
  dureeMin: number;
  prixCents: number;
  /** Derniere date de rendez-vous (AAAA-MM-JJ, heure de Paris) ou l'option vaut. */
  jusquau?: string;
  /**
   * Grille affichee quand le prix depend du modele. L'option vaut alors
   * 0 en ligne : elle reserve le temps, le supplement se regle au studio.
   */
  grille?: string[];
  /** Prix en une ligne, a la place de « +10 € », quand il depend du modele. */
  prixTexte?: string;
};

export const CATEGORIES: { id: CategorieId; nom: string }[] = [
  { id: "mains", nom: "Mains" },
  { id: "soins-mains", nom: "Soins japonais" },
  { id: "depose", nom: "Déposes avec soin japonais" },
  { id: "pieds", nom: "Pieds" },
  { id: "epilation", nom: "Épilation" },
  { id: "regard", nom: "Beauté du regard" },
];

export const OPTIONS: Option[] = [
  {
    id: "cocooning",
    nom: "L'Instant Cocooning",
    description:
      "Gommage exfoliant et massage relaxant des mains. Offre de novembre.",
    dureeMin: 15,
    prixCents: 1000,
    jusquau: "2026-11-30",
  },
  {
    id: "french",
    nom: "French",
    description: "Finition French sur votre pose.",
    dureeMin: 20,
    prixCents: 1000,
  },
  {
    id: "baby-boomer",
    nom: "Baby-boomer",
    description: "Dégradé baby-boomer sur votre pose.",
    dureeMin: 20,
    prixCents: 1000,
  },
  {
    // Repris de Planity : 15 minutes reservees, prix selon le modele.
    id: "nail-art",
    nom: "Nail art",
    description: "Envoyez votre inspiration dans le message, à l'étape des coordonnées.",
    dureeMin: 15,
    prixCents: 0,
    prixTexte: "dès 2 € par ongle, réglé au studio",
    grille: [
      "Petit nail art réalisé en 10 minutes : +2 € par ongle",
      "3D simple : +2 € par élément",
      "3D complexe : +5 € par élément",
      "Stickers Disney ou créations similaires : à partir de 30 €",
      "Pour un nail art complexe ou long à réaliser, contactez-moi avant votre rendez-vous pour que je prévoie le temps nécessaire.",
    ],
  },
];

// La manucure russe est desormais comprise dans chaque pose (Planity,
// 24 novembre 2026) : plus de supplement « manucure profonde ».
const POSE = ["cocooning", "french", "baby-boomer", "nail-art"];

export const PRESTATIONS: Prestation[] = [
  {
    id: "diagnostic",
    categorie: "mains",
    nom: "Diagnostic ongulaire",
    description: "Avant de poser quoi que ce soit, je prends le temps de comprendre vos ongles et ce que vous en attendez.",
    dureeMin: 30,
    prixCents: 1000,
    options: [],
    detail: {
      points: ["Vos attentes, votre historique et votre quotidien", "Observation de vos ongles, colorimétrie si vous le souhaitez", "Une recommandation claire : prestation, matière, longueur, forme"],
      inclus: ["Vos attentes : résultat souhaité, longueur, forme, inspirations, occasion particulière, priorité (naturel, résistance, longueur ou esthétique), rythme d'entretien possible.", "Votre historique : poses déjà portées, tenue habituelle, problèmes rencontrés (décollements, casse, ongles amincis, réactions).", "Votre quotidien : métier, sport, contact avec l'eau ou les produits ménagers, habitudes qui fragilisent la pose.", "Les points santé utiles : traitement, changement hormonal récent, inflammation autour d'un ongle.", "L'observation de vos ongles : état de la plaque, surface, peau, bord libre, courbure, forme, pousse.", "La colorimétrie, si vous le souhaitez : les teintes qui vous mettent en valeur."],
      notes: ["Vous pouvez le réserver seul, ou juste avant votre prestation. Dans ce cas, réservez le diagnostic et la prestation envisagée : l'acompte versé est déduit du prix de la prestation réalisée."],
      duree: "30 min",
      gain: "Une recommandation claire sur la bonne prestation, la bonne matière, la longueur et la forme adaptées à vos ongles. Vous évitez une pose qui ne tient pas ou qui les abîme.",
    },
  },
  {
    id: "semi-permanent",
    categorie: "mains",
    nom: "Semi-permanent",
    description: "Une couleur qui tient 4 semaines, sans abîmer vos ongles.",
    dureeMin: 90,
    prixCents: 7500,
    options: POSE,
    detail: {
      points: ["Manucure russe incluse", "Renforcement offert si votre ongle en a besoin", "Adaptée à la tenue de votre dernière pose"],
      inclus: "Analyse de vos ongles et de la tenue de votre dernière pose, manucure russe, renforcement si votre ongle en a besoin (fine couche de poudre acrylique et base aux fibres), pose de la couleur.",
      notes: ["Le renforcement n'est jamais facturé en supplément. Je l'ajoute seulement quand votre ongle le demande."],
      duree: "1 h à 1 h 30",
      gain: "Une pose adaptée à vos ongles, pas un protocole standard, et une couleur nette jusqu'au rendez-vous suivant.",
    },
  },
  {
    id: "gel-naturel",
    categorie: "mains",
    nom: "Gel sur ongles naturels",
    description: "La solidité du gel, sur vos propres ongles, à leur longueur.",
    dureeMin: 90,
    prixCents: 9500,
    options: POSE,
    detail: {
      points: ["Manucure russe incluse", "Technique adaptée à vos ongles et à votre quotidien", "Renforcement à la poudre acrylique si nécessaire"],
      inclus: "Analyse de la plaque de l'ongle pour adapter la technique, questions sur vos habitudes (mains dans l'eau, travail sur clavier, ongles qui cassent), manucure russe, renforcement à la poudre acrylique si nécessaire, couleur.",
      duree: "1 h à 1 h 30",
      gain: "Des ongles qui ne cassent plus, avec un rendu fin et naturel, parce que le gel est pensé pour vos ongles et votre quotidien.",
    },
  },
  {
    id: "gel-rallongement",
    categorie: "mains",
    nom: "Pose complète gel (rallongement)",
    description: "Des ongles longs, fins et élégants, construits pour durer.",
    dureeMin: 120,
    prixCents: 13000,
    options: POSE,
    detail: {
      points: ["Diagnostic de l'ongle et de vos habitudes inclus", "Manucure russe incluse", "Une longueur adaptée à vos ongles, pour durer"],
      inclus: "Diagnostic de l'ongle et de vos habitudes, choix de la matière et de la technique de rallongement, manucure russe, pose, couleur.",
      notes: ["Le diagnostic me permet de vous dire si la longueur souhaitée est adaptée à vos ongles. Si elle ne l'est pas, je vous le dis et je vous propose la bonne longueur."],
      duree: "2 h",
      gain: "Une longueur qui tient sans casser ni décoller, et des ongles naturels protégés en dessous.",
    },
  },
  {
    id: "remplissage",
    categorie: "mains",
    nom: "Remplissage gel",
    description: "L'entretien de votre pose, toutes les 3 à 4 semaines.",
    dureeMin: 120,
    prixCents: 10500,
    options: POSE,
    detail: {
      points: ["Manucure russe incluse", "Analyse de la tenue depuis la dernière pose", "Technique ajustée si besoin"],
      inclus: "Analyse de la tenue depuis la dernière pose, ajustement de la technique si besoin, manucure russe, remplissage, couleur.",
      duree: "1 h 45 à 2 h",
      gain: "Une pose qui s'améliore à chaque rendez-vous, parce que je corrige ce qui a moins bien tenu.",
    },
  },
  // Gommage et massage sont deja compris ou hors sujet : pas de Cocooning
  // en option sur les soins japonais.
  {
    id: "rituel-japonais",
    categorie: "soins-mains",
    nom: "Rituel japonais complet",
    description: "Vos ongles nus, nourris et brillants, sans vernis. Un vrai moment pour vos mains.",
    dureeMin: 75,
    prixCents: 10000,
    options: [],
    detail: {
      points: ["Manucure russe et manucure japonaise", "Gommage et massage des mains", "Base de soin à emporter"],
      inclus: "Manucure russe et manucure japonaise (une pâte nourrissante à base de cire est travaillée dans l'ongle, puis une poudre minérale est polie à la peau de chamois), gommage et massage des mains, mise en forme des ongles, épilation des doigts si vous le souhaitez.",
      notes: ["Vous repartez avec une base de soin à appliquer chez vous autant que vous voulez, qui se retire au dissolvant doux."],
      duree: "1 h 15",
      gain: "Des mains douces, des ongles lisses avec un éclat naturel, et de quoi prolonger le soin chez vous.",
    },
  },
  {
    id: "manucure-japonaise",
    categorie: "soins-mains",
    nom: "Manucure japonaise",
    description: "L'essentiel du rituel, pour des ongles nets et brillants sans vernis.",
    dureeMin: 60,
    prixCents: 7000,
    options: [],
    detail: {
      points: ["Manucure russe et manucure japonaise", "Éclat naturel, sans vernis", "Mise en forme des ongles"],
      inclus: "Manucure russe et manucure japonaise (pâte nourrissante, puis poudre minérale polie à la peau de chamois), mise en forme des ongles.",
      notes: ["Sans gommage, sans massage et sans produit à emporter : c'est la différence avec le rituel complet."],
      duree: "1 h",
      gain: "Des ongles soignés et lumineux, au naturel, entre deux poses ou à la place d'une pose.",
    },
  },
  {
    id: "depose-acrylique",
    categorie: "depose",
    nom: "Dépose porcelaine ou résine & soin japonais",
    description: "Retirer votre pose sans abîmer vos ongles, puis leur rendre de l'éclat.",
    dureeMin: 120,
    prixCents: 13500,
    options: [],
    detail: {
      points: ["Retrait en douceur", "Manucure russe et manucure japonaise", "Produit d'entretien offert (valeur 18 €)"],
      inclus: "Retrait de la matière en douceur, manucure russe complète (soin des cuticules, mise en forme), manucure japonaise.",
      notes: ["Vous repartez avec un produit d'entretien d'une valeur de 18 € pour prendre soin de vos ongles chez vous."],
      duree: "2 h",
      gain: "Des ongles nets et soignés dès la sortie du studio, même sans nouvelle pose.",
    },
  },
  {
    id: "depose-gel",
    categorie: "depose",
    nom: "Dépose gel & soin japonais",
    description: "Retirer votre pose sans abîmer vos ongles, puis leur rendre de l'éclat.",
    dureeMin: 90,
    prixCents: 11500,
    options: [],
    detail: {
      points: ["Retrait en douceur", "Manucure russe et manucure japonaise", "Produit d'entretien offert (valeur 18 €)"],
      inclus: "Retrait de la matière en douceur, manucure russe complète (soin des cuticules, mise en forme), manucure japonaise.",
      notes: ["Vous repartez avec un produit d'entretien d'une valeur de 18 € pour prendre soin de vos ongles chez vous."],
      duree: "1 h 30",
      gain: "Des ongles nets et soignés dès la sortie du studio, même sans nouvelle pose.",
    },
  },
  {
    id: "depose-semi",
    categorie: "depose",
    nom: "Dépose semi-permanent & soin japonais",
    description: "Retirer votre pose sans abîmer vos ongles, puis leur rendre de l'éclat.",
    dureeMin: 75,
    prixCents: 10500,
    options: [],
    detail: {
      points: ["Retrait en douceur", "Manucure russe et manucure japonaise", "Produit d'entretien offert (valeur 18 €)"],
      inclus: "Retrait de la matière en douceur, manucure russe complète (soin des cuticules, mise en forme), manucure japonaise.",
      notes: ["Vous repartez avec un produit d'entretien d'une valeur de 18 € pour prendre soin de vos ongles chez vous."],
      duree: "1 h 15",
      gain: "Des ongles nets et soignés dès la sortie du studio, même sans nouvelle pose.",
    },
  },
  {
    id: "pieds-semi",
    categorie: "pieds",
    nom: "Semi-permanent pieds",
    description: "Des pieds nets et une couleur qui tient.",
    dureeMin: 60,
    prixCents: 5000,
    options: [],
    detail: {
      points: ["Vérification de l'état de vos ongles", "Pédi russe incluse", "Pose de la couleur"],
      inclus: "Vérification de l'état de vos ongles, pédi russe, pose de la couleur.",
      duree: "1 h",
      gain: "Des ongles de pieds soignés jusqu'aux cuticules, pas seulement colorés.",
    },
  },
  {
    id: "pieds-signature-semi",
    categorie: "pieds",
    nom: "Soin signature pieds + semi-permanent",
    description: "Le soin signature complet, terminé par une pose de couleur.",
    dureeMin: 120,
    prixCents: 15000,
    options: [],
    detail: {
      points: ["Patchs anti-callosités et chaussons hydratants", "Râpe, gommage, pédi russe et pose de semi-permanent", "Chaussons offerts (valeur 32 €)"],
      inclus: "Tout le soin signature (patchs anti-callosités, chaussons hydratants, râpe, gommage, coupe, pédi russe, crème) et la pose de semi-permanent.",
      notes: ["Vous repartez avec vos chaussons hydratants, d'une valeur de 32 €, pour prolonger le soin chez vous."],
      duree: "2 h",
      gain: "Des pieds doux et des ongles colorés en un seul rendez-vous.",
    },
  },
  {
    id: "pieds-signature",
    categorie: "pieds",
    nom: "Soin signature pieds",
    description: "Le soin pour retrouver des pieds doux, callosités comprises.",
    dureeMin: 90,
    prixCents: 12000,
    options: [],
    detail: {
      points: ["Patchs anti-callosités et chaussons hydratants", "Râpe, gommage et pédi russe", "Chaussons offerts (valeur 32 €)"],
      inclus: "Patchs anti-callosités enveloppés d'un film, puis chaussons à la gelée hydratante pendant le temps de pose. Ensuite râpe des pieds, gommage, coupe des ongles, pédi russe et crème de finition.",
      notes: ["Vous repartez avec vos chaussons hydratants, d'une valeur de 32 €, pour prolonger le soin chez vous."],
      duree: "1 h 30",
      gain: "Des talons lisses et des pieds hydratés, avec un vrai temps pour vous.",
    },
  },
  {
    id: "pieds-depose",
    categorie: "pieds",
    nom: "Dépose pieds",
    description:
      "Retrait du semi-permanent, mise en forme, soin fortifiant et sérum nourrissant.",
    dureeMin: 20,
    prixCents: 2000,
    options: [],
  },
  {
    id: "epilation-sourcils",
    categorie: "epilation",
    nom: "Épilation sourcils",
    description: "Épilation et mise en forme des sourcils.",
    dureeMin: 15,
    prixCents: 1500,
    options: [],
  },
  {
    id: "epilation-visage",
    categorie: "epilation",
    nom: "Visage complet",
    description: "Sourcils, lèvres, menton, joues, narines et autres zones si besoin.",
    dureeMin: 60,
    prixCents: 5000,
    options: [],
  },
  {
    id: "epilation-levres",
    categorie: "epilation",
    nom: "Épilation lèvres",
    description: "Épilation de la lèvre supérieure.",
    dureeMin: 10,
    prixCents: 1200,
    options: [],
  },
  {
    id: "epilation-menton",
    categorie: "epilation",
    nom: "Épilation menton",
    description: "Épilation du menton.",
    dureeMin: 10,
    prixCents: 1200,
    options: [],
  },
  {
    id: "epilation-narines",
    categorie: "epilation",
    nom: "Épilation narines",
    description: "Épilation des narines.",
    dureeMin: 10,
    prixCents: 1000,
    options: [],
  },
  {
    id: "teinture",
    categorie: "regard",
    nom: "Teinture cils ou sourcils",
    description: "Teinture des cils ou des sourcils.",
    dureeMin: 20,
    prixCents: 2000,
    options: [],
  },
];

/**
 * Les prestations affichees : toutes sauf les cachees, a moins que la
 * cachee soit celle demandee par l'adresse.
 */
export function prestationsVisibles(choisie: string | null): Prestation[] {
  return PRESTATIONS.filter((p) => !p.cachee || p.id === choisie);
}

/**
 * Part du prix payee en ligne a la reservation ; le reste se regle au studio.
 * Publiee dans catalogue.json : le script de l'agenda la relit pour calculer
 * le montant Stripe, qui ne vient donc jamais du navigateur.
 */
export const TAUX_ACOMPTE = 0.5;

/** L'acompte en centimes, meme arrondi que acompte_ dans agenda/Code.gs. */
export function acompteCents(totalCents: number): number {
  return Math.round(totalCents * TAUX_ACOMPTE);
}

/** Les prestations montrees d'abord, dans cet ordre ; le reste est replie. */
export const PRESTATIONS_PHARES = [
  "semi-permanent",
  "gel-naturel",
  "remplissage",
  "gel-rallongement",
  "diagnostic",
];

export function trouverPrestation(id: string): Prestation | undefined {
  return PRESTATIONS.find((p) => p.id === id);
}

/** Les options proposables pour une prestation a une date de rendez-vous. */
export function optionsDisponibles(
  prestation: Prestation,
  dateRdv: string | null
): Option[] {
  return prestation.options
    .map((id) => OPTIONS.find((o) => o.id === id))
    .filter((o): o is Option => Boolean(o))
    .filter((o) => !o.jusquau || dateRdv === null || dateRdv <= o.jusquau);
}

export type Panier = {
  prestation: Prestation;
  options: Option[];
  dureeMin: number;
  totalCents: number;
};

/**
 * Compose le panier. Une option inconnue ou non proposee pour cette
 * prestation est ecartee : un prix ne doit jamais venir d'une saisie libre.
 */
export function composerPanier(
  prestationId: string,
  optionIds: string[],
  dateRdv: string | null
): Panier | null {
  const prestation = trouverPrestation(prestationId);
  if (!prestation) return null;
  const permises = optionsDisponibles(prestation, dateRdv);
  const options = permises.filter((o) => optionIds.includes(o.id));
  return {
    prestation,
    options,
    dureeMin: prestation.dureeMin + options.reduce((s, o) => s + o.dureeMin, 0),
    totalCents:
      prestation.prixCents + options.reduce((s, o) => s + o.prixCents, 0),
  };
}

export function formaterPrix(cents: number): string {
  const euros = cents / 100;
  return Number.isInteger(euros)
    ? `${euros} €`
    : `${euros.toFixed(2).replace(".", ",")} €`;
}

export function formaterDuree(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, "0")}`;
}
