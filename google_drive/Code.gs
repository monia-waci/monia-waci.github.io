/**
 * MONIA - réception des enregistrements dans Google Drive (web app Google Apps Script).
 *
 * Ce script ne contient aucun secret. Il reçoit les envois automatiques de l'application de collecte
 * et les range dans le Drive du compte qui l'a déployé :
 *   - dossier  MONIA_enregistrements/<code>_<appareil court>/<uid>.wav
 *   - feuille  MONIA_suivi  (onglets « locuteurs » et « prises »)
 * RIEN n'est jamais supprimé dans Drive.
 */

// Doit être IDENTIQUE à cle_projet dans config.js de l'application (simple filtre anti-spam).
var CLE_PROJET = 'monia-waci-2026';

var NOM_DOSSIER = 'MONIA_enregistrements';
var NOM_FEUILLE = 'MONIA_suivi';
var MAX_OCTETS_WAV = 20 * 1024 * 1024; // sécurité : 20 Mo maximum par prise

var COL_LOCUTEURS = ['code', 'appareil', 'surnom', 'sexe', 'tranche_age', 'region', 'consentement', 'date', 'dossier', 'version_app'];
var COL_PRISES = ['uid', 'code', 'appareil', 'id_phrase', 'variante', 'piste', 'statut', 'motif', 'duree_s', 'date',
                  'fichier_drive_id', 'nom_fichier', 'version_app'];

/** Test dans un navigateur : l'adresse /exec doit afficher {"ok":true,"service":"MONIA"}. */
function doGet(e) {
  return reponse_({ ok: true, service: 'MONIA' });
}

/** Réception d'un envoi : JSON envoyé en text/plain (évite la requête préalable CORS). */
function doPost(e) {
  var verrou = LockService.getScriptLock();
  try {
    var d = JSON.parse(e.postData.contents);
    if (!d || d.cle_projet !== CLE_PROJET) return reponse_({ ok: false, erreur: 'clé de projet incorrecte' });
    verrou.waitLock(30000); // une seule écriture à la fois
    var rep;
    if (d.type === 'locuteur') rep = traiterLocuteur_(d);
    else if (d.type === 'prise') rep = traiterPrise_(d);
    else if (d.type === 'statut') rep = traiterStatut_(d);
    else throw new Error('type inconnu');
    SpreadsheetApp.flush();
    return reponse_(rep);
  } catch (err) {
    return reponse_({ ok: false, erreur: String(err && err.message || err) });
  } finally {
    try { verrou.releaseLock(); } catch (x) {}
  }
}

function reponse_(objet) {
  return ContentService.createTextOutput(JSON.stringify(objet)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------- Vérifications ---------- */
function motSur_(v, nom) {
  v = String(v === undefined || v === null ? '' : v);
  if (!/^[A-Za-z0-9_\-]{1,100}$/.test(v)) throw new Error('valeur invalide : ' + nom);
  return v;
}
// Évite qu'un texte commençant par = + - @ soit pris pour une formule dans la feuille.
function texte_(v) {
  v = String(v === undefined || v === null ? '' : v).slice(0, 500);
  return /^[=+\-@]/.test(v) ? "'" + v : v;
}
// Un dossier par personne ET par téléphone : deux personnes avec le même code ne se mélangent pas.
function nomDossierLocuteur_(code, appareil) {
  return code + '_' + appareil.slice(0, 4);
}

/* ---------- Dossier et feuille (créés automatiquement si absents) ---------- */
function dossierRacine_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('ID_DOSSIER');
  if (id) { try { return DriveApp.getFolderById(id); } catch (x) {} }
  var it = DriveApp.getRootFolder().getFoldersByName(NOM_DOSSIER);
  var dossier = it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(NOM_DOSSIER);
  props.setProperty('ID_DOSSIER', dossier.getId());
  return dossier;
}
function sousDossier_(parent, nom) {
  var it = parent.getFoldersByName(nom);
  return it.hasNext() ? it.next() : parent.createFolder(nom);
}
function classeur_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('ID_FEUILLE');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (x) {} }
  var it = DriveApp.getFilesByName(NOM_FEUILLE);
  var c = null;
  while (it.hasNext()) {
    var f = it.next();
    if (f.getMimeType() === MimeType.GOOGLE_SHEETS) { c = SpreadsheetApp.openById(f.getId()); break; }
  }
  if (!c) c = SpreadsheetApp.create(NOM_FEUILLE);
  props.setProperty('ID_FEUILLE', c.getId());
  return c;
}
function onglet_(nom, colonnes) {
  var c = classeur_();
  var f = c.getSheetByName(nom);
  if (!f) {
    // Le classeur neuf contient un onglet vide « Feuille 1 » : on le réutilise pour le premier onglet.
    var feuilles = c.getSheets();
    if (feuilles.length === 1 && feuilles[0].getLastRow() === 0 && !c.getSheetByName('locuteurs') && !c.getSheetByName('prises')) {
      f = feuilles[0]; f.setName(nom);
    } else {
      f = c.insertSheet(nom);
    }
  }
  if (f.getLastRow() === 0) {
    f.getRange(1, 1, 1, colonnes.length).setValues([colonnes]);
    f.setFrozenRows(1);
  }
  return f;
}
// Numéro de ligne (à partir de 1) où la colonne 1..n contient la valeur, ou 0.
function chercherLigne_(feuille, valeurs) {
  var n = feuille.getLastRow();
  if (n < 2) return 0;
  var tab = feuille.getRange(2, 1, n - 1, valeurs.length).getValues();
  for (var i = 0; i < tab.length; i++) {
    var ok = true;
    for (var j = 0; j < valeurs.length; j++) if (String(tab[i][j]) !== valeurs[j]) { ok = false; break; }
    if (ok) return i + 2;
  }
  return 0;
}

/* ---------- Les trois types d'envoi ---------- */
function traiterLocuteur_(d) {
  var code = motSur_(d.code, 'code'), appareil = motSur_(d.appareil, 'appareil');
  var f = onglet_('locuteurs', COL_LOCUTEURS);
  var ligne = [code, appareil, texte_(d.surnom), texte_(d.sexe), texte_(d.tranche_age), texte_(d.region),
               texte_(d.consentement), texte_(d.date), nomDossierLocuteur_(code, appareil), texte_(d.version_app)];
  var n = chercherLigne_(f, [code, appareil]);
  if (n) f.getRange(n, 1, 1, ligne.length).setValues([ligne]); // fiche déjà connue : on l'actualise
  else f.appendRow(ligne);
  return { ok: true };
}

function traiterPrise_(d) {
  var uid = motSur_(d.uid, 'uid'), code = motSur_(d.code, 'code'), appareil = motSur_(d.appareil, 'appareil');
  var f = onglet_('prises', COL_PRISES);
  // Idempotent : si cette prise est déjà enregistrée, on ne recrée rien.
  if (chercherLigne_(f, [uid])) return { ok: true, deja: true };

  var octets = Utilities.base64Decode(String(d.wav_base64 || ''));
  if (!octets.length) throw new Error('audio vide');
  if (octets.length > MAX_OCTETS_WAV) throw new Error('audio trop gros');

  var dossier = sousDossier_(dossierRacine_(), nomDossierLocuteur_(code, appareil));
  var nom = uid + '.wav';
  // Si un envoi précédent a créé le fichier sans écrire la ligne (coupure), on le retrouve au lieu de le doubler.
  var existants = dossier.getFilesByName(nom);
  var fichier = existants.hasNext() ? existants.next()
    : dossier.createFile(Utilities.newBlob(octets, 'audio/wav', nom));

  f.appendRow([uid, code, appareil, texte_(d.id_phrase), Number(d.variante) || 1, texte_(d.piste), texte_(d.statut),
               texte_(d.motif), d.duree_s === '' ? '' : Number(d.duree_s), texte_(d.date), fichier.getId(), nom,
               texte_(d.version_app)]);
  return { ok: true };
}

function traiterStatut_(d) {
  var uid = motSur_(d.uid, 'uid');
  var statut = String(d.statut);
  if (statut !== 'active' && statut !== 'rejetee') throw new Error('statut invalide');
  var f = onglet_('prises', COL_PRISES);
  var n = chercherLigne_(f, [uid]);
  if (!n) throw new Error('prise inconnue : ' + uid); // pas encore reçue : l'application réessaiera
  var iStatut = COL_PRISES.indexOf('statut') + 1;
  f.getRange(n, iStatut, 1, 2).setValues([[statut, texte_(d.motif)]]); // le fichier n'est ni déplacé ni supprimé
  return { ok: true };
}
