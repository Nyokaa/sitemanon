/**
 * Agenda et paiement de manonjeanpert.com
 *
 * Script Google Apps Script, deploye depuis le compte Google de Manon en
 * « application Web » (executer en tant que : moi, acces : tout le monde).
 * Le site est statique et ne detient aucun secret : la cle Stripe et
 * l'acces a l'agenda vivent ici seulement.
 *
 * Portes :
 *   GET  ?action=occupations&debut=ISO&fin=ISO
 *        les plages occupees, SANS titre ni contenu.
 *   POST (corps text/plain, JSON) avec sansAcompte: true
 *        reserve le creneau tout de suite, sans aucun paiement en ligne : la
 *        cliente regle au studio. C'est le seul chemin du site depuis la
 *        version 4.
 *   POST (corps text/plain, JSON) sans sansAcompte
 *        ancien chemin : bloque le creneau et ouvre un paiement Stripe ; rend
 *        son adresse. Garde pour une page restee ouverte dans un onglet
 *        avant la mise a jour du site.
 *   GET  ?action=confirmer&session=ID
 *        relit le paiement chez Stripe et confirme le rendez-vous s'il est paye.
 *   GET  ?action=annuler&session=ID
 *        la cliente a quitte le paiement : on libere le creneau.
 *
 * Et un declencheur horaire, menage(), qui libere les creneaux dont le
 * paiement n'a jamais abouti, et confirme ceux payes par une cliente qui a
 * ferme l'onglet avant de revenir sur le site.
 *
 * Pas de webhook Stripe : une application Web Google ne donne pas acces aux
 * en-tetes, donc pas a la signature. On ne croit donc jamais ce qu'on nous
 * dit d'un paiement : on le relit chez Stripe avec la cle secrete.
 *
 * Le corps arrive en text/plain : un application/json declencherait un
 * preflight CORS que les applications Web Google ne savent pas servir.
 *
 * Planity n'a pas d'API : rien ici ne lit ni n'ecrit Planity.
 */

// L'agenda ou s'ecrivent les rendez-vous pris en ligne (« Rdv Presta »).
// « primary » = l'agenda principal du compte.
var AGENDA_ID = 'c3e69f35faf05add3df4273aa5f2c875474fd215041fe869f43939814447aee4@group.calendar.google.com';

// Les agendas dont les evenements bloquent AUSSI un creneau, en plus de
// AGENDA_ID : un rendez-vous personnel de Manon ne doit pas pouvoir etre
// vendu. Un evenement « journee entiere » (des conges) bloque toute la
// journee. Les rendez-vous ne s'ecrivent jamais ici.
var AGENDAS_QUI_BLOQUENT = ['primary'];

// Adresse qui recoit un mail a chaque rendez-vous paye. Vide = celle du
// compte, lue dans l'identifiant de son agenda principal : c'est son adresse.
// On evite ainsi Session.getEffectiveUser(), dont l'autorisation (lire
// l'email du compte) est soupconnee de faire echouer le consentement (500).
var MAIL_MANON = '';

var SITE_URL = 'https://manonjeanpert.com';
var FUSEAU = 'Europe/Paris';
var HORIZON_JOURS = 62;

// Duree pendant laquelle un creneau reste bloque en attendant le paiement.
// Stripe impose au moins 30 minutes a une session de paiement.
var ATTENTE_PAIEMENT_MIN = 30;

// Annoncee au site dans chaque reponse. Le site n'affiche l'acompte que si le
// script en ligne sait l'encaisser (version 2 et plus) : tant que l'ancien
// script tourne, la page garde l'affichage du paiement complet, et le montant
// annonce reste toujours celui reellement encaisse.
//   2 : acompte. 3 : relances des reservations non finalisees. Le site
//   n'envoie de saisie partielle qu'a un script en version 3 : une version
//   plus ancienne la prendrait pour une vraie reservation.
//   4 : plus d'acompte. La reservation est confirmee des le clic, le
//   paiement se fait au studio. Le site n'envoie sansAcompte qu'a partir de
//   cette version.
var VERSION_SCRIPT = 4;

// GA4 : envoi serveur (Measurement Protocol) de begin_checkout et de
// booking_confirmed. La cle secrete vit dans la propriete GA4_API_SECRET.
var GA4_ID = 'G-N032H9NZ3E';

var TAG_SESSION = 'stripe_session';
var TAG_STATUT = 'statut';
var PREFIXE_ATTENTE = 'En attente de paiement · ';
var PREFIXE_PAYE = 'À recopier sur Planity · ';

// Carte de fidelite : la liste des rendez-vous a venir lui est envoyee pour
// qu'elle ne rappelle pas de reserver a une cliente qui a deja reserve. La cle
// partagee vit dans la propriete FIDELITE_CLE ; absente, rien n'est envoye.
var FIDELITE_URL = 'https://fidelite-manon.jeanpertm.workers.dev/agenda/rdv';
var FIDELITE_HORIZON_JOURS = 120;

// ---------------------------------------------------------------- outils

function agendaParId_(id) {
  var a = id === 'primary' ? CalendarApp.getDefaultCalendar() : CalendarApp.getCalendarById(id);
  if (!a) throw new Error('agenda introuvable : ' + id);
  return a;
}

function agenda_() {
  return agendaParId_(AGENDA_ID);
}

function json_(objet) {
  return ContentService.createTextOutput(JSON.stringify(objet)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function date_(valeur) {
  var d = new Date(valeur);
  return isNaN(d.getTime()) ? null : d;
}

function texte_(valeur, max) {
  return String(valeur == null ? '' : valeur).trim().slice(0, max);
}

function prix_(cents) {
  var euros = cents / 100;
  return (euros % 1 === 0 ? String(euros) : euros.toFixed(2).replace('.', ',')) + ' €';
}

// ------------------------------------------------------------- catalogue

/** Le catalogue publie par le site, garde dix minutes en cache. */
function catalogue_() {
  var cache = CacheService.getScriptCache();
  var garde = cache.get('catalogue');
  if (garde) return JSON.parse(garde);
  var r = UrlFetchApp.fetch(SITE_URL + '/reserver/catalogue.json');
  var texte = r.getContentText();
  cache.put('catalogue', texte, 600);
  return JSON.parse(texte);
}

/**
 * Meme regle que composerPanier dans app/reserver/catalogue.ts, et un test
 * verifie qu'elles rendent la meme chose : le prix encaisse ne doit jamais
 * differer du prix affiche. Une option non proposee pour la prestation, ou
 * dont l'offre est passee a la date du rendez-vous, est ecartee.
 */
function panier_(catalogue, prestationId, optionIds, dateRdv) {
  var prestation = null;
  for (var i = 0; i < catalogue.prestations.length; i++) {
    if (catalogue.prestations[i].id === prestationId) prestation = catalogue.prestations[i];
  }
  if (!prestation) return null;
  var options = catalogue.options.filter(function (o) {
    return (
      prestation.options.indexOf(o.id) !== -1 &&
      (optionIds || []).indexOf(o.id) !== -1 &&
      (!o.jusquau || dateRdv === null || dateRdv <= o.jusquau)
    );
  });
  // L'ordre suit celui de la prestation, comme dans catalogue.ts.
  options.sort(function (a, b) {
    return prestation.options.indexOf(a.id) - prestation.options.indexOf(b.id);
  });
  var duree = prestation.dureeMin;
  var total = prestation.prixCents;
  options.forEach(function (o) {
    duree += o.dureeMin;
    total += o.prixCents;
  });
  return { prestation: prestation, options: options, dureeMin: duree, totalCents: total };
}

/**
 * L'acompte encaisse en ligne, en centimes : le taux vient du catalogue
 * publie par le site (tauxAcompte), jamais du navigateur. Meme regle que
 * acompteCents dans app/reserver/catalogue.ts, un test verifie qu'elles
 * concordent. Un taux absent ou invalide vaut 1 : on n'encaisse jamais moins
 * que ce que le site annonce par erreur, et le site n'annonce l'acompte
 * qu'avec ce script.
 */
function acompte_(catalogue, totalCents) {
  var t = Number(catalogue && catalogue.tauxAcompte);
  if (!(t > 0 && t <= 1)) t = 1;
  return Math.round(totalCents * t);
}

// ------------------------------------------------------------------ GA4

/** Identifiants GA4 transmis par le site, ou null s'ils sont absents ou mal formes. */
function idsGa4_(clientId, sessionId) {
  var c = texte_(clientId, 60);
  var s = texte_(sessionId, 30);
  if (!/^\d+\.\d+$/.test(c) || !/^\d+$/.test(s)) return null;
  return { clientId: c, sessionId: s };
}

function secretGa4_() {
  return PropertiesService.getScriptProperties().getProperty('GA4_API_SECRET') || '';
}

/**
 * Envoie des evenements a GA4 depuis le serveur (Measurement Protocol),
 * rattaches a la session de la visiteuse par son client_id et son
 * session_id. Le site ne transmet ces identifiants que si elle a accepte
 * les cookies : sans eux, rien ne part. Ne fait jamais echouer une
 * reservation : une erreur est journalisee et rend false.
 */
function envoyerGa4_(ids, evenements) {
  var secret = secretGa4_();
  if (!ids || !secret) return false;
  try {
    var r = UrlFetchApp.fetch(
      'https://www.google-analytics.com/mp/collect?measurement_id=' + GA4_ID +
        '&api_secret=' + encodeURIComponent(secret),
      {
        method: 'post',
        contentType: 'application/json',
        muteHttpExceptions: true,
        payload: JSON.stringify({
          client_id: ids.clientId,
          consent: { ad_user_data: 'GRANTED', ad_personalization: 'GRANTED' },
          events: evenements.map(function (ev) {
            var params = { session_id: ids.sessionId, engagement_time_msec: 1 };
            for (var k in ev.params) params[k] = ev.params[k];
            return { name: ev.name, params: params };
          }),
        }),
      }
    );
    return r.getResponseCode() < 300;
  } catch (err) {
    console.error(err);
    return false;
  }
}

/** Vrai si GA4 recoit (ou a recu) les conversions de cette session par le serveur. */
function ga4Serveur_(session) {
  var m = (session && session.metadata) || {};
  return Boolean(secretGa4_() && idsGa4_(m.ga_client_id, m.ga_session_id));
}

// ---------------------------------------------------------------- Stripe

function stripe_(methode, chemin, champs) {
  var cle = PropertiesService.getScriptProperties().getProperty('STRIPE_SECRET');
  if (!cle) throw new Error('STRIPE_SECRET absent des proprietes du script');
  var options = {
    method: methode,
    headers: { Authorization: 'Bearer ' + cle },
    muteHttpExceptions: true,
  };
  if (champs) options.payload = champs;
  var r = UrlFetchApp.fetch('https://api.stripe.com/v1' + chemin, options);
  var corps = JSON.parse(r.getContentText());
  if (r.getResponseCode() >= 300) {
    throw new Error('Stripe ' + r.getResponseCode() + ' : ' + (corps.error && corps.error.message));
  }
  return corps;
}

// --------------------------------------------------------------- agenda

/** Les plages occupees entre debut et fin, sans rien reveler d'autre. */
function agendasLus_() {
  var ids = [AGENDA_ID];
  AGENDAS_QUI_BLOQUENT.forEach(function (id) {
    if (ids.indexOf(id) === -1) ids.push(id);
  });
  return ids;
}

/**
 * Les plages occupees pour l'affichage, en UNE requete free/busy.
 *
 * Lire les evenements un par un coutait un aller-retour chez Google par
 * evenement : 24 secondes pour les 62 jours de la page, mesure le
 * 11 novembre 2026. Free/busy rend tout d'un coup.
 *
 * Il faut le service avance « Google Calendar API » (Services, +). Absent,
 * on retombe sur la lecture exacte, lente mais juste.
 *
 * Free/busy suit la disponibilite de chaque evenement : un evenement marque
 * « Disponible » ne bloque pas, et une journee entiere est « Disponible »
 * par defaut dans Google Agenda. Des conges se posent donc en « Occupe ».
 */
function occupationsAffichees_(debut, fin) {
  if (typeof Calendar === 'undefined' || !Calendar.Freebusy) {
    return { plages: occupations_(debut, fin), source: 'evenements' };
  }
  var reponse = Calendar.Freebusy.query({
    timeMin: debut.toISOString(),
    timeMax: fin.toISOString(),
    items: agendasLus_().map(function (id) { return { id: id }; }),
  });
  var plages = [];
  Object.keys(reponse.calendars || {}).forEach(function (id) {
    var agenda = reponse.calendars[id];
    // Un agenda illisible ne doit pas passer pour un agenda vide : ce serait
    // proposer des creneaux qui ne sont pas libres.
    if (agenda.errors && agenda.errors.length) {
      throw new Error('free/busy ' + id + ' : ' + JSON.stringify(agenda.errors));
    }
    (agenda.busy || []).forEach(function (b) {
      plages.push({ debut: new Date(b.start).toISOString(), fin: new Date(b.end).toISOString() });
    });
  });
  return { plages: plages, source: 'freebusy' };
}

// ---------------------------------------------------------------- memoire
//
// Meme en une requete, interroger Google prend des secondes, et la page
// attendait jusqu'a 30 secondes (mesure le 12 novembre 2026). Le menage,
// qui tourne toutes les dix minutes, recalcule donc les disponibilites et
// les garde en memoire : une visiteuse lit la memoire, sans attendre Google.
//
// La memoire ne decide jamais d'une reservation : doPost relit l'agenda en
// direct, sous verrou. Au pire, un creneau que Manon vient de bloquer a la
// main reste affiche dix minutes, et sa reservation est refusee.

var CLE_MEMOIRE = 'occupations';
var MEMOIRE_SECONDES = 20 * 60;

function memoriser_() {
  var maintenant = new Date();
  var debut = new Date(maintenant.getTime() - 3600000);
  var fin = new Date(maintenant.getTime() + HORIZON_JOURS * 86400000);
  var lu = occupationsAffichees_(debut, fin);
  var memoire = {
    debut: debut.toISOString(),
    fin: fin.toISOString(),
    source: lu.source,
    calculeLe: maintenant.toISOString(),
    plages: lu.plages,
  };
  CacheService.getScriptCache().put(CLE_MEMOIRE, JSON.stringify(memoire), MEMOIRE_SECONDES);
  return memoire;
}

function memoire_() {
  var texte = CacheService.getScriptCache().get(CLE_MEMOIRE);
  return texte ? JSON.parse(texte) : null;
}

/** Ajoute ou retire une plage de la memoire, sans attendre le prochain calcul. */
function retoucherMemoire_(debut, fin, ajouter) {
  var memoire = memoire_();
  if (!memoire) return;
  var d = debut.toISOString();
  var f = fin.toISOString();
  if (ajouter) {
    memoire.plages.push({ debut: d, fin: f });
  } else {
    memoire.plages = memoire.plages.filter(function (p) {
      return !(p.debut === d && p.fin === f);
    });
  }
  CacheService.getScriptCache().put(CLE_MEMOIRE, JSON.stringify(memoire), MEMOIRE_SECONDES);
}

/**
 * Les plages occupees, lues evenement par evenement. Lent sur une longue
 * periode, mais exact a la seconde : c'est la lecture qui decide, sous
 * verrou, si un creneau est encore libre au moment de reserver. Free/busy
 * peut tarder de quelques secondes sur un evenement tout juste cree.
 */
function occupations_(debut, fin) {
  var ids = agendasLus_();
  var evenements = [];
  ids.forEach(function (id) {
    evenements = evenements.concat(agendaParId_(id).getEvents(debut, fin));
  });
  return evenements
    .filter(function (e) {
      // Un evenement auquel Manon a repondu « non » ne bloque pas sa journee.
      var statut = e.getMyStatus && e.getMyStatus();
      return statut !== CalendarApp.GuestStatus.NO;
    })
    .map(function (e) {
      return { debut: e.getStartTime().toISOString(), fin: e.getEndTime().toISOString() };
    });
}

/** L'evenement qui porte cette session Stripe, ou null. */
function evenementDeSession_(session) {
  if (!session.metadata || !session.metadata.evenement) return null;
  var e = agenda_().getEventById(session.metadata.evenement);
  if (!e || e.getTag(TAG_SESSION) !== session.id) return null;
  return e;
}

/**
 * Passe un rendez-vous en paye. Idempotent : la page de remerciement et le
 * menage peuvent y arriver tous les deux, un seul mail part.
 */
function marquerPaye_(e, session) {
  // Reservation confirmee : jamais de relance, et plus aucune raison de
  // garder la demande non finalisee.
  supprimerRelance_(idRelance_(session.metadata && session.metadata.relance));
  if (e.getTag(TAG_STATUT) === 'paye') return;
  e.setTag(TAG_STATUT, 'paye');
  e.setTitle(PREFIXE_PAYE + e.getTitle().replace(PREFIXE_ATTENTE, ''));
  var m = session.metadata || {};
  var totalCents = Number(m.total_cents) || session.amount_total;
  var reste = totalCents - session.amount_total;
  var paye =
    (reste > 0 ? 'acompte de ' : '') + prix_(session.amount_total) +
    ' payé en ligne (Stripe ' + session.id + ')' +
    (reste > 0 ? ', reste ' + prix_(reste) + ' à régler au studio' : '');
  e.setDescription(e.getDescription().replace('Paiement : en attente', 'Paiement : ' + paye));

  // Conversion envoyee par le serveur, une seule fois (on ne repasse jamais
  // ici pour un rendez-vous deja paye), meme si la cliente a ferme l'onglet :
  // c'est alors le menage qui arrive ici.
  var ids = idsGa4_(m.ga_client_id, m.ga_session_id);
  var params = {
    value: totalCents / 100,
    currency: 'EUR',
    transaction_id: session.id,
    acompte: session.amount_total / 100,
  };
  var avecService = { service: m.prestation || '' };
  for (var k in params) avecService[k] = params[k];
  envoyerGa4_(ids, [
    { name: 'booking_confirmed', params: avecService },
    { name: 'purchase', params: params },
  ]);

  var quand = Utilities.formatDate(e.getStartTime(), FUSEAU, "dd/MM/yyyy 'à' HH'h'mm");
  MailApp.sendEmail({
    to: MAIL_MANON || CalendarApp.getDefaultCalendar().getId(),
    subject: 'Nouveau rendez-vous (acompte payé) : ' + quand,
    body:
      e.getDescription() +
      '\n\nPense à bloquer ce créneau sur Planity, puis à retirer « À recopier sur Planity » du titre dans ton agenda.',
  });
}

/** Libere un creneau jamais paye. Ne touche jamais un rendez-vous paye. */
function liberer_(e) {
  if (e.getTag(TAG_STATUT) === 'paye') return false;
  var debut = e.getStartTime();
  var fin = e.getEndTime();
  e.deleteEvent();
  retoucherMemoire_(debut, fin, false);
  return true;
}

// -------------------------------------------------------------- relances
//
// Reservations non finalisees. Le site envoie ce que la visiteuse a rempli a
// l'etape 3 des qu'un telephone ou un email valide est saisi, puis a chaque
// complement, et au clic sur « Confirmer le rendez-vous ». Si aucune
// reservation n'est confirmee 30 minutes apres la derniere saisie (ou a
// l'expiration d'une ancienne session Stripe), UN seul mail part a Manon et aux adresses de la propriete
// RELANCE_MAILS. Rien si la reservation est confirmee : l'entree est alors
// supprimee. Tout est supprime au bout de 30 jours.
//
// Stockage : les proprietes du script, une entree par demande
// (relance_<id>). Ces donnees ne partent jamais vers GA4 ni Meta.

var PREFIXE_RELANCE = 'relance_';
var RELANCE_ATTENTE_MIN = 30;
var RELANCE_CONSERVATION_JOURS = 30;
var ETAPES_RELANCE = {
  coordonnees: { rang: 1, texte: "coordonnées saisies à l'étape 3, sans cliquer sur « Confirmer le rendez-vous »" },
  paiement: { rang: 2, texte: "clic sur « Confirmer le rendez-vous », mais la réservation n'a pas abouti (créneau pris entre-temps ou erreur)" },
  stripe: { rang: 3, texte: 'page de paiement Stripe ouverte, paiement jamais finalisé' },
};

function idRelance_(v) {
  var id = texte_(v, 60);
  return /^[A-Za-z0-9-]{8,60}$/.test(id) ? id : null;
}

function telephoneValide_(t) {
  return /^[+\d\s.\-()]+$/.test(t) && t.replace(/\D/g, '').length >= 9;
}

function emailValide_(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

function lireRelance_(id) {
  var t = PropertiesService.getScriptProperties().getProperty(PREFIXE_RELANCE + id);
  if (!t) return null;
  try {
    return JSON.parse(t);
  } catch (err) {
    return null;
  }
}

function ecrireRelance_(r) {
  PropertiesService.getScriptProperties().setProperty(PREFIXE_RELANCE + r.id, JSON.stringify(r));
}

function supprimerRelance_(id) {
  if (id) PropertiesService.getScriptProperties().deleteProperty(PREFIXE_RELANCE + id);
}

/**
 * Enregistre ou complete une demande non finalisee. Exige un telephone ou un
 * email valide. Une demande deja signalee n'est plus modifiee : le mail est
 * parti, un second ne partirait pas. Rend true si l'entree est ecrite.
 */
function noterRelance_(corps, etape, extra) {
  var id = idRelance_(corps.relanceId);
  if (!id || !ETAPES_RELANCE[etape]) return false;
  var tel = texte_(corps.telephone, 40);
  var email = texte_(corps.email, 160);
  var telOk = telephoneValide_(tel);
  var emailOk = emailValide_(email);
  var r = lireRelance_(id) || { id: id, cree: Date.now() };
  if (r.notifie) return false;
  if (!telOk && !emailOk && !r.telephone && !r.email) return false;

  r.maj = Date.now();
  var prenom = texte_(corps.prenom, 80);
  if (prenom) {
    r.prenom = prenom;
    r.nom = texte_(corps.nom, 80);
  }
  if (telOk) r.telephone = tel;
  if (emailOk) r.email = email;
  var debut = date_(corps.debut);
  if (debut) r.debut = debut.toISOString();
  if (!r.etape || ETAPES_RELANCE[etape].rang >= ETAPES_RELANCE[r.etape].rang) r.etape = etape;

  extra = extra || {};
  var panier = extra.panier;
  if (!panier && corps.prestationId) {
    try {
      panier = panier_(
        catalogue_(),
        texte_(corps.prestationId, 80),
        corps.optionIds,
        debut ? Utilities.formatDate(debut, FUSEAU, 'yyyy-MM-dd') : null
      );
    } catch (err) {
      console.error(err);
    }
  }
  if (panier) {
    r.prestation =
      panier.prestation.nom +
      (panier.options.length ? ' + ' + panier.options.map(function (o) { return o.nom; }).join(', ') : '');
    r.totalCents = panier.totalCents;
  }
  if (extra.acompteCents) r.acompteCents = extra.acompteCents;
  if (extra.session) r.session = extra.session;
  ecrireRelance_(r);
  return true;
}

function destinatairesRelance_() {
  var liste = [MAIL_MANON || CalendarApp.getDefaultCalendar().getId()];
  var autres = PropertiesService.getScriptProperties().getProperty('RELANCE_MAILS') || '';
  autres.split(',').forEach(function (a) {
    a = a.trim();
    if (emailValide_(a) && liste.indexOf(a) === -1) liste.push(a);
  });
  return liste;
}

function envoyerRelance_(r) {
  var nom = [r.prenom, r.nom].filter(Boolean).join(' ') || '(nom non saisi)';
  var quand = r.debut ? Utilities.formatDate(new Date(r.debut), FUSEAU, "dd/MM/yyyy 'à' HH'h'mm") : '';
  var lignes = [
    'Une réservation a été commencée sur manonjeanpert.com sans être finalisée.',
    '',
    'Étape atteinte : ' + ETAPES_RELANCE[r.etape].texte,
    'Prénom et nom : ' + nom,
    'Téléphone : ' + (r.telephone || '(non saisi)'),
    'Email : ' + (r.email || '(non saisi)'),
    'Prestation : ' + (r.prestation || '(inconnue)'),
    'Créneau choisi : ' + (quand ? quand + ' (non bloqué dans l\'agenda)' : '(inconnu)'),
  ];
  if (r.totalCents) {
    lignes.push('Prix : ' + prix_(r.totalCents) + (r.acompteCents ? ' · acompte ' + prix_(r.acompteCents) : ''));
  }
  lignes.push(
    'Dernière saisie : ' + Utilities.formatDate(new Date(r.maj), FUSEAU, "dd/MM/yyyy 'à' HH'h'mm"),
    '',
    'Ces informations servent uniquement à recontacter cette personne au sujet de sa demande.',
    'Elles seront supprimées automatiquement le ' +
      Utilities.formatDate(new Date(r.cree + RELANCE_CONSERVATION_JOURS * 86400000), FUSEAU, 'dd/MM/yyyy') + '.'
  );
  MailApp.sendEmail({
    to: destinatairesRelance_().join(','),
    subject: 'Réservation non finalisée : ' + nom + (quand ? ', ' + quand : ''),
    body: lignes.join('\n'),
  });
}

/**
 * Appele par le menage : supprime ce qui a plus de 30 jours, et signale une
 * seule fois chaque demande sans paiement 30 minutes apres la derniere
 * saisie, ou a l'expiration de sa session Stripe.
 */
function traiterRelances_(maintenant) {
  var toutes = PropertiesService.getScriptProperties().getProperties();
  Object.keys(toutes).forEach(function (cle) {
    if (cle.indexOf(PREFIXE_RELANCE) !== 0) return;
    var id = cle.slice(PREFIXE_RELANCE.length);
    var r;
    try {
      r = JSON.parse(toutes[cle]);
    } catch (err) {
      supprimerRelance_(id);
      return;
    }
    if (maintenant.getTime() - r.cree > RELANCE_CONSERVATION_JOURS * 86400000) {
      supprimerRelance_(id);
      return;
    }
    if (r.notifie) return;
    var echu = maintenant.getTime() - r.maj >= RELANCE_ATTENTE_MIN * 60000;
    if (r.session) {
      try {
        var session = stripe_('get', '/checkout/sessions/' + r.session);
        if (session.payment_status === 'paid') {
          supprimerRelance_(id);
          return;
        }
        // Tant que la page de paiement est ouverte, on attend son expiration.
        echu = session.status === 'expired';
      } catch (err) {
        console.error(err);
        return;
      }
    }
    if (!echu) return;
    try {
      envoyerRelance_(r);
      r.notifie = Date.now();
      ecrireRelance_(r);
    } catch (err) {
      console.error(err);
    }
  });
}

// ---------------------------------------------------------------- portes

function doGet(e) {
  var p = (e && e.parameter) || {};

  if (p.action === 'occupations') {
    var debut = date_(p.debut);
    var fin = date_(p.fin);
    if (!debut || !fin || fin <= debut) return json_({ ok: false, erreur: 'periode invalide' });
    if (fin - debut > HORIZON_JOURS * 86400000) {
      return json_({ ok: false, erreur: 'periode trop longue' });
    }
    var memoire = memoire_();
    var depuisMemoire = Boolean(memoire);
    if (!memoire || debut < new Date(memoire.debut) || fin > new Date(memoire.fin)) {
      memoire = memoriser_();
      depuisMemoire = false;
    }
    var plages = memoire.plages.filter(function (p) {
      return new Date(p.debut) < fin && debut < new Date(p.fin);
    });
    return json_({
      ok: true,
      occupations: plages,
      source: memoire.source,
      memoire: depuisMemoire,
      calculeLe: memoire.calculeLe,
      version: VERSION_SCRIPT,
    });
  }

  if (p.action === 'confirmer' || p.action === 'annuler') {
    var id = texte_(p.session, 200);
    if (!/^cs_[A-Za-z0-9_]+$/.test(id)) return json_({ ok: false, erreur: 'session invalide' });
    var session = stripe_('get', '/checkout/sessions/' + id);
    var verrou = LockService.getScriptLock();
    if (!verrou.tryLock(15000)) return json_({ ok: false, erreur: 'agenda occupe, reessayez' });
    try {
      var evenement = evenementDeSession_(session);
      if (p.action === 'confirmer') {
        if (session.payment_status !== 'paid') return json_({ ok: true, statut: 'non_paye' });
        if (evenement) marquerPaye_(evenement, session);
        return json_({
          ok: true,
          statut: 'paye',
          version: VERSION_SCRIPT,
          // montantCents : ce qui a ete encaisse (l'acompte) ; totalCents : le
          // prix de la prestation, que GA4 et Meta recoivent comme valeur.
          montantCents: session.amount_total,
          totalCents: Number(session.metadata.total_cents) || session.amount_total,
          ga_serveur: ga4Serveur_(session),
          prestation: session.metadata.prestation,
          debut: session.metadata.debut,
          prenom: session.metadata.prenom,
        });
      }
      // annuler : on n'annule jamais un paiement abouti.
      if (session.payment_status === 'paid') return json_({ ok: true, statut: 'paye' });
      if (session.status === 'open') stripe_('post', '/checkout/sessions/' + id + '/expire');
      if (evenement) liberer_(evenement);
      return json_({ ok: true, statut: 'annule' });
    } finally {
      verrou.releaseLock();
    }
  }

  return json_({ ok: false, erreur: 'action inconnue' });
}

function doPost(e) {
  var corps;
  try {
    corps = JSON.parse((e && e.postData && e.postData.contents) || '');
  } catch (err) {
    return json_({ ok: false, erreur: 'corps illisible' });
  }

  // Saisie partielle a l'etape 3 : on la garde, rien d'autre. Jamais de
  // creneau bloque, jamais de paiement ouvert.
  if (corps.action === 'relance') {
    return json_({ ok: true, version: VERSION_SCRIPT, enregistre: noterRelance_(corps, 'coordonnees') });
  }

  var debut = date_(corps.debut);
  var prenom = texte_(corps.prenom, 80);
  var nom = texte_(corps.nom, 80);
  var email = texte_(corps.email, 160);
  var telephone = texte_(corps.telephone, 40);
  var message = texte_(corps.message, 1000);

  if (!debut) return json_({ ok: false, erreur: 'creneau invalide' });
  if (debut.getTime() < Date.now()) return json_({ ok: false, erreur: 'creneau passe' });
  if (debut.getTime() > Date.now() + HORIZON_JOURS * 86400000) {
    return json_({ ok: false, erreur: 'creneau trop lointain' });
  }
  // Le site n'a plus qu'un champ « Prenom et nom » : le nom peut manquer.
  if (!prenom || !telephone) return json_({ ok: false, erreur: 'champ manquant' });
  var cliente = prenom + (nom ? ' ' + nom : '');
  var ga = idsGa4_(corps.ga_client_id, corps.ga_session_id);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json_({ ok: false, erreur: 'email invalide' });
  }

  // Le prix et la duree se recalculent ici, depuis le catalogue publie :
  // le navigateur ne dit que ce qui a ete choisi, jamais ce que ca coute.
  var dateRdv = Utilities.formatDate(debut, FUSEAU, 'yyyy-MM-dd');
  var catalogue = catalogue_();
  var panier = panier_(catalogue, texte_(corps.prestationId, 80), corps.optionIds, dateRdv);
  if (!panier) return json_({ ok: false, erreur: 'prestation inconnue' });
  var fin = new Date(debut.getTime() + panier.dureeMin * 60000);
  var libelle =
    panier.prestation.nom +
    (panier.options.length
      ? ' + ' + panier.options.map(function (o) { return o.nom; }).join(', ')
      : '');

  if (corps.sansAcompte === true) {
    return reserverSansAcompte_({
      corps: corps,
      debut: debut,
      fin: fin,
      panier: panier,
      libelle: libelle,
      prenom: prenom,
      cliente: cliente,
      email: email,
      telephone: telephone,
      message: message,
      ga: ga,
    });
  }

  // Ancien chemin, avec acompte Stripe. Calcule ici, jamais depuis le
  // navigateur.
  var acompteCents = acompte_(catalogue, panier.totalCents);
  var resteCents = panier.totalCents - acompteCents;
  // Clic sur « Payer l'acompte » : la demande est notee avant de tenter la
  // reservation, pour qu'un creneau pris ou une erreur soit aussi signale.
  noterRelance_(corps, 'paiement', { panier: panier, acompteCents: acompteCents });

  // Deux clientes sur le meme creneau a la meme seconde : le verrou fait
  // passer la premiere, la seconde retrouve la plage occupee.
  var verrou = LockService.getScriptLock();
  if (!verrou.tryLock(15000)) return json_({ ok: false, erreur: 'agenda occupe, reessayez' });

  try {
    if (occupations_(debut, fin).length > 0) return json_({ ok: false, raison: 'pris' });

    var description = [
      'Réservé en ligne sur manonjeanpert.com',
      '',
      'Prestation : ' + libelle,
      'Total : ' + prix_(panier.totalCents),
      resteCents > 0 ? 'Acompte : ' + prix_(acompteCents) : '',
      resteCents > 0 ? 'Reste à régler au studio : ' + prix_(resteCents) : '',
      'Paiement : en attente',
      '',
      'Cliente : ' + cliente,
      'Téléphone : ' + telephone,
      'Email : ' + email,
      message ? '\nMessage :\n' + message : '',
    ]
      .filter(function (l) { return l !== ''; })
      .join('\n');

    // Le creneau est bloque AVANT le paiement : une seconde cliente ne peut
    // pas payer la meme place pendant que la premiere tape sa carte.
    var evenement = agenda_().createEvent(
      PREFIXE_ATTENTE + libelle + ' · ' + cliente,
      debut,
      fin,
      { description: description }
    );
    evenement.setTag(TAG_STATUT, 'attente');
    colorer_(evenement);
    retoucherMemoire_(debut, fin, true);

    var session;
    try {
      session = stripe_('post', '/checkout/sessions', {
        mode: 'payment',
        locale: 'fr',
        customer_email: email,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'eur',
        'line_items[0][price_data][unit_amount]': String(acompteCents),
        'line_items[0][price_data][product_data][name]':
          (resteCents > 0 ? 'Acompte · ' : '') + libelle,
        'line_items[0][price_data][product_data][description]':
          'Rendez-vous le ' + Utilities.formatDate(debut, FUSEAU, "dd/MM/yyyy 'à' HH'h'mm") +
          (resteCents > 0 ? ' · reste ' + prix_(resteCents) + ' à régler au studio' : ''),
        expires_at: String(Math.floor(Date.now() / 1000) + (ATTENTE_PAIEMENT_MIN + 1) * 60),
        success_url: SITE_URL + '/reserver/merci/?session={CHECKOUT_SESSION_ID}',
        cancel_url: SITE_URL + '/reserver/?annule={CHECKOUT_SESSION_ID}',
        'metadata[evenement]': evenement.getId(),
        'metadata[prestation]': libelle,
        'metadata[debut]': debut.toISOString(),
        'metadata[prenom]': prenom,
        'metadata[total_cents]': String(panier.totalCents),
        'metadata[acompte_cents]': String(acompteCents),
        'metadata[ga_client_id]': ga ? ga.clientId : '',
        'metadata[ga_session_id]': ga ? ga.sessionId : '',
        'metadata[relance]': idRelance_(corps.relanceId) || '',
      });
    } catch (err) {
      // Sans paiement ouvert, le creneau ne doit pas rester bloque.
      evenement.deleteEvent();
      retoucherMemoire_(debut, fin, false);
      console.error(err);
      return json_({ ok: false, erreur: 'paiement indisponible' });
    }

    evenement.setTag(TAG_SESSION, session.id);
    noterRelance_(corps, 'stripe', { session: session.id, panier: panier, acompteCents: acompteCents });
  } finally {
    verrou.releaseLock();
  }

  // Hors du verrou : l'envoi a GA4 ne doit pas retarder une autre cliente.
  var gaServeur = envoyerGa4_(ga, [
    {
      name: 'begin_checkout',
      params: {
        value: panier.totalCents / 100,
        currency: 'EUR',
        acompte: acompteCents / 100,
        prestation: panier.prestation.id,
      },
    },
  ]);
  return json_({
    ok: true,
    version: VERSION_SCRIPT,
    url: session.url,
    montantCents: acompteCents,
    totalCents: panier.totalCents,
    ga_serveur: gaServeur,
  });
}

/**
 * Reservation sans acompte : le creneau est pris tout de suite et le
 * rendez-vous est confirme. Le titre porte directement « A recopier sur
 * Planity » et le statut « paye », de sorte que le menage et liberer_ ne
 * le touchent jamais : il n'y a aucun paiement a attendre.
 */
function reserverSansAcompte_(r) {
  // Clic sur « Confirmer le rendez-vous » : la demande est notee avant de
  // tenter la reservation, pour qu'un creneau pris ou une erreur soit aussi
  // signale.
  noterRelance_(r.corps, 'paiement', { panier: r.panier });

  var verrou = LockService.getScriptLock();
  if (!verrou.tryLock(15000)) return json_({ ok: false, erreur: 'agenda occupe, reessayez' });

  var id = 'rdv_' + Utilities.getUuid().replace(/-/g, '').slice(0, 20);
  var evenement;
  try {
    if (occupations_(r.debut, r.fin).length > 0) return json_({ ok: false, raison: 'pris' });

    var description = [
      'Réservé en ligne sur manonjeanpert.com',
      '',
      'Prestation : ' + r.libelle,
      'Total : ' + prix_(r.panier.totalCents),
      'Paiement : au studio',
      '',
      'Cliente : ' + r.cliente,
      'Téléphone : ' + r.telephone,
      'Email : ' + r.email,
      r.message ? '\nMessage :\n' + r.message : '',
      'Référence : ' + id,
    ]
      .filter(function (l) { return l !== ''; })
      .join('\n');

    evenement = agenda_().createEvent(
      PREFIXE_PAYE + r.libelle + ' · ' + r.cliente,
      r.debut,
      r.fin,
      { description: description }
    );
    evenement.setTag(TAG_STATUT, 'paye');
    colorer_(evenement);
    retoucherMemoire_(r.debut, r.fin, true);
  } finally {
    verrou.releaseLock();
  }

  // Rendez-vous confirme : jamais de relance.
  supprimerRelance_(idRelance_(r.corps.relanceId));
  // Et la carte de fidelite le sait tout de suite, sans attendre le menage.
  envoyerRdvFidelite_(new Date());

  var quand = Utilities.formatDate(r.debut, FUSEAU, "dd/MM/yyyy 'à' HH'h'mm");
  // Les mails et GA4 passent hors du verrou, et un echec ne defait jamais
  // un rendez-vous deja ecrit dans l'agenda.
  try {
    MailApp.sendEmail({
      to: MAIL_MANON || CalendarApp.getDefaultCalendar().getId(),
      subject: 'Nouveau rendez-vous : ' + quand,
      body:
        evenement.getDescription() +
        '\n\nPense à bloquer ce créneau sur Planity, puis à retirer « À recopier sur Planity » du titre dans ton agenda.',
    });
  } catch (err) {
    console.error(err);
  }
  try {
    MailApp.sendEmail({
      to: r.email,
      name: 'Manon Jeanpert',
      subject: 'Votre rendez-vous du ' + quand + ' est confirmé',
      body: [
        'Bonjour ' + r.prenom + ',',
        '',
        'Votre rendez-vous est bien enregistré.',
        '',
        'Date : ' + quand,
        'Prestation : ' + r.libelle,
        'Prix : ' + prix_(r.panier.totalCents) + ', à régler au studio',
        'Adresse : 12 avenue de Grande-Bretagne, 69006 Lyon',
        '',
        'Un empêchement ? Prévenez-moi au moins 48 h avant, par téléphone ou',
        'WhatsApp au 06 81 80 59 56, et nous trouverons un autre créneau.',
        '',
        'À très vite,',
        'Manon',
      ].join('\n'),
    });
  } catch (err) {
    console.error(err);
  }

  var params = {
    value: r.panier.totalCents / 100,
    currency: 'EUR',
    transaction_id: id,
  };
  var avecService = { service: r.libelle };
  for (var k in params) avecService[k] = params[k];
  var gaServeur = envoyerGa4_(r.ga, [
    { name: 'booking_confirmed', params: avecService },
    { name: 'purchase', params: params },
  ]);

  return json_({
    ok: true,
    version: VERSION_SCRIPT,
    statut: 'confirme',
    id: id,
    totalCents: r.panier.totalCents,
    prestation: r.libelle,
    debut: r.debut.toISOString(),
    prenom: r.prenom,
    ga_serveur: gaServeur,
  });
}

// ---------------------------------------------------------------- menage

/**
 * A lancer par un declencheur horaire, toutes les 10 minutes. Pour chaque
 * creneau encore en attente, relit sa session chez Stripe :
 *   - payee : on confirme (la cliente a ferme l'onglet avant de revenir) ;
 *   - expiree : on libere le creneau.
 * Une session encore ouverte est laissee tranquille.
 */
function menage() {
  var maintenant = new Date();
  // On ne demande a Google que les creneaux en attente de paiement : relire
  // chaque rendez-vous de l'agenda, un aller-retour chacun, rendait le
  // passage d'autant plus long que Manon y recopie ses rendez-vous Planity.
  // Filet : entre 4h et 5h, relecture complete. Si la recherche de Google
  // ratait un jour un creneau en attente, il resterait bloque pour toujours
  // sans que rien ne le dise ; ainsi il est libere au plus tard la nuit.
  var complet = Utilities.formatDate(maintenant, FUSEAU, 'HH') === '04';
  var evenements = agenda_().getEvents(
    new Date(maintenant.getTime() - 86400000),
    new Date(maintenant.getTime() + HORIZON_JOURS * 86400000),
    complet ? undefined : { search: PREFIXE_ATTENTE.replace(' · ', '') }
  );
  evenements.forEach(function (e) {
    if (e.getTag(TAG_STATUT) !== 'attente') return;
    var id = e.getTag(TAG_SESSION);
    if (!id) {
      // Bloque sans session : le paiement n'a jamais ete ouvert.
      if (maintenant - e.getDateCreated() > 5 * 60000) e.deleteEvent();
      return;
    }
    try {
      var session = stripe_('get', '/checkout/sessions/' + id);
      if (session.payment_status === 'paid') marquerPaye_(e, session);
      else if (session.status === 'expired') liberer_(e);
    } catch (err) {
      // Un paiement illisible ne doit ni bloquer les autres, ni empecher la
      // memoire de se recalculer.
      console.error(err);
    }
  });
  // Recalculee a chaque passage : une visiteuse ne paie jamais le temps de
  // lecture de l'agenda.
  memoriser_();
  traiterRelances_(maintenant);
  // Une fois par heure suffit : la carte n'envoie ses rappels qu'en journee.
  var heure = Utilities.formatDate(maintenant, FUSEAU, 'yyyy-MM-dd HH');
  var proprietes = PropertiesService.getScriptProperties();
  if (proprietes.getProperty('FIDELITE_ENVOI_HEURE') !== heure) {
    proprietes.setProperty('FIDELITE_ENVOI_HEURE', heure);
    envoyerRdvFidelite_(maintenant);
    // Les rendez-vous ecrits a la main prennent leur couleur dans l'heure.
    try {
      colorerAgendas_(maintenant);
    } catch (err) {
      console.error(err);
    }
  }
  surveillerDuree_(new Date() - maintenant);
}

// ------------------------------------------------------------- couleurs
//
// Chaque rendez-vous prend la couleur de sa prestation, lue dans le titre :
// « Tonia remplissage », « Coline semi », « Repas ». Les rendez-vous du site
// sont colores des leur creation, ceux que Manon ecrit elle-meme au passage
// horaire du menage.
//
// Une couleur choisie a la main n'est JAMAIS ecrasee. Le script retient
// dans l'etiquette TAG_COULEUR la couleur qu'il a posee : tant que
// l'evenement la porte encore, il peut la corriger (titre modifie) ; si
// elle a change, c'est Manon qui l'a choisie, et on n'y touche plus.
//
// L'ordre compte : la premiere regle qui correspond gagne. « Depose gel »
// est une depose, « semi-permanent pieds » est un soin des pieds,
// « remplissage gel » est un remplissage.
// Couleurs Google : 1 Lavande, 2 Sauge, 3 Raisin, 4 Flamant, 5 Banane,
// 6 Mandarine, 7 Paon, 8 Graphite, 9 Myrtille, 10 Basilic, 11 Tomate.
// Pas de Banane : c'est deja la couleur de l'agenda, elle ne se verrait pas.

var TAG_COULEUR = 'couleur_auto';
var COULEURS = [
  { nom: 'depose et soin japonais', couleur: '6', motif: /\bdepose|japonais|cocooning/ },
  { nom: 'pieds', couleur: '2', motif: /\bpieds?\b|\bpedi/ },
  { nom: 'remplissage', couleur: '7', motif: /remplissage/ },
  { nom: 'gel', couleur: '3', motif: /\bgel\b|rallongement|pose complete/ },
  { nom: 'semi-permanent', couleur: '4', motif: /\bsemi\b/ },
  { nom: 'epilation et regard', couleur: '1', motif: /epil|sourcil|\bcils\b|teinture|rehaussement|\blevres?\b|menton|visage|narine/ },
  { nom: 'perso', couleur: '8', motif: /\b(perso|repas|pause|dejeuner|medecin|conges?|vacances)\b/ },
];

/** Numero de couleur Google pour un titre, ou null si rien ne correspond. */
function couleurPour_(titre) {
  var t = String(titre || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  for (var i = 0; i < COULEURS.length; i++) {
    if (COULEURS[i].motif.test(t)) return COULEURS[i].couleur;
  }
  return null;
}

/** Pose la couleur de la prestation, sans jamais ecraser un choix de Manon. */
function colorer_(e) {
  try {
    var voulue = couleurPour_(e.getTitle());
    if (!voulue) return false;
    var actuelle = e.getColor() || '';
    var posee = e.getTag(TAG_COULEUR);
    var libre = actuelle === '' || (posee && actuelle === posee);
    if (!libre || actuelle === voulue) return false;
    e.setColor(voulue);
    e.setTag(TAG_COULEUR, voulue);
    return true;
  } catch (err) {
    // Un evenement dont Manon n'est qu'invitee ne se colore pas : tant pis,
    // il ne doit pas empecher les autres.
    console.error(err);
    return false;
  }
}

/** Colore les rendez-vous de la semaine passee aux deux prochains mois. */
function colorerAgendas_(maintenant) {
  var debut = new Date(maintenant.getTime() - 7 * 86400000);
  var fin = new Date(maintenant.getTime() + HORIZON_JOURS * 86400000);
  var n = 0;
  agendasLus_().forEach(function (id) {
    agendaParId_(id).getEvents(debut, fin).forEach(function (e) {
      if (colorer_(e)) n++;
    });
  });
  return n;
}

/** A lancer a la main depuis l'editeur pour colorer tout de suite. */
function colorerMaintenant() {
  console.log('Rendez-vous colores : ' + colorerAgendas_(new Date()));
}

// ------------------------------------------------------------- surveillance
//
// Google plafonne le temps quotidien des taches automatiques d'un compte
// gratuit (environ 90 minutes). Si le plafond etait atteint, Google
// suspendrait le menage jusqu'au lendemain : la memoire ne serait plus
// rafraichie et les creneaux non payes ne seraient plus liberes, sans que
// rien ne le signale. D'ou un mail, un par jour au plus, a l'adresse de la
// propriete ALERTE_MAIL (celle du compte a defaut).
//
// La projection se fait sur la MOYENNE des passages du jour, jamais sur un
// seul : la relecture complete de 4h et l'envoi horaire a la carte de
// fidelite rendent certains passages longs par construction, et multiplier
// l'un d'eux par 144 annoncait une heure par jour qui n'existait pas.

var PASSAGES_PAR_JOUR = 144;
var SEUIL_JOUR_MS = 45 * 60000;
var PASSAGES_MIN = 12;

function surveillerDuree_(dureeMs) {
  var proprietes = PropertiesService.getScriptProperties();
  proprietes.setProperty('MENAGE_DUREE_MS', String(dureeMs));

  var jour = Utilities.formatDate(new Date(), FUSEAU, 'yyyy-MM-dd');
  var cumul = (proprietes.getProperty('MENAGE_CUMUL') || '').split('|');
  var total = cumul[0] === jour ? Number(cumul[1]) || 0 : 0;
  var passages = cumul[0] === jour ? Number(cumul[2]) || 0 : 0;
  total += dureeMs;
  passages += 1;
  proprietes.setProperty('MENAGE_CUMUL', [jour, total, passages].join('|'));

  if (passages < PASSAGES_MIN) return;
  var projection = (total / passages) * PASSAGES_PAR_JOUR;
  if (projection <= SEUIL_JOUR_MS) return;
  if (proprietes.getProperty('ALERTE_ENVOYEE_LE') === jour) return;

  MailApp.sendEmail({
    to: proprietes.getProperty('ALERTE_MAIL') || CalendarApp.getDefaultCalendar().getId(),
    subject: 'Réservation Manon : le ménage du script devient lent',
    body: [
      "Aujourd'hui, le ménage a pris " + Math.round(total / 60000) + ' minutes en ' + passages + ' passages,',
      'soit ' + Math.round(total / passages / 1000) + ' secondes en moyenne.',
      'À ce rythme, environ ' + Math.round(projection / 60000) + ' minutes par jour, pour un plafond Google d\'environ 90 minutes.',
      '',
      'Si le plafond est atteint, Google suspend le ménage jusqu\'au lendemain : les',
      'disponibilités affichées ne sont plus rafraîchies et les créneaux non payés',
      'ne sont plus libérés. Les réservations, elles, restent justes.',
      '',
      'À faire : passer le ménage à 15 ou 30 minutes dans installer(), ou réduire',
      'la période lue. Ce mail part une fois par jour au plus.',
    ].join('\n'),
  });
  proprietes.setProperty('ALERTE_ENVOYEE_LE', jour);
}

/** A lancer une fois a la main : installe le declencheur du menage. */
function installer() {
  memoriser_();
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'menage') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('menage').timeBased().everyMinutes(10).create();
}

// ------------------------------------------------------- autorisations
//
// Le compte de Manon fait echouer l'ecran de consentement de Google (erreur
// 500) quand toutes les autorisations sont demandees d'un coup, alors que
// chacune passe seule. Ces fonctions servent a les accorder une par une,
// en ajoutant les portees au manifeste (appsscript.json) au fur et a mesure.

function autoriserAgenda() {
  Logger.log(agenda_().getName());
}

function autoriserInternet() {
  Logger.log(UrlFetchApp.fetch(SITE_URL + '/reserver/catalogue.json').getResponseCode());
}

function autoriserMail() {
  Logger.log(MailApp.getRemainingDailyQuota());
}

// ------------------------------------------------------- carte de fidelite

/**
 * Les rendez-vous a venir qui portent un email (ceux pris sur le site), sous
 * la forme { email, date AAAA-MM-JJ }. Un creneau encore en attente de
 * paiement n'est pas un rendez-vous.
 */
function rdvAVenir_(maintenant) {
  var debut = new Date(maintenant.getTime());
  debut.setHours(0, 0, 0, 0);
  var fin = new Date(maintenant.getTime() + FIDELITE_HORIZON_JOURS * 86400000);
  var liste = [];
  agenda_().getEvents(debut, fin).forEach(function (e) {
    if (e.getTag(TAG_STATUT) === 'attente') return;
    var m = /Email\s*:\s*([^\s]+@[^\s]+)/.exec(e.getDescription() || '');
    if (!m) return;
    liste.push({ email: m[1].toLowerCase(), date: Utilities.formatDate(e.getStartTime(), FUSEAU, 'yyyy-MM-dd') });
  });
  return liste;
}

/**
 * Envoie la liste complete : un rendez-vous annule ou deplace dans l'agenda
 * est ainsi pris en compte au passage suivant. Un echec ne bloque jamais
 * rien d'autre, la carte retombera simplement sur ses rappels habituels.
 */
function envoyerRdvFidelite_(maintenant) {
  var cle = PropertiesService.getScriptProperties().getProperty('FIDELITE_CLE');
  if (!cle) return null;
  try {
    var r = UrlFetchApp.fetch(FIDELITE_URL, {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-cle': cle },
      payload: JSON.stringify({ rdv: rdvAVenir_(maintenant) }),
      muteHttpExceptions: true,
    });
    return r.getResponseCode();
  } catch (err) {
    console.error(err);
    return null;
  }
}

/** A lancer a la main depuis l'editeur, pour verifier la liaison : le journal affiche 200. */
function testerFidelite() {
  console.log('Carte de fidelite : ' + envoyerRdvFidelite_(new Date()));
}
