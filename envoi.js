/* MONIA - envoi automatique des enregistrements vers Google Drive (web app Apps Script).
   Fonctions pures + file d'envoi. Marche dans le navigateur ET sous Node (tests).
   Règle d'or : on ne supprime JAMAIS rien en local ; on ajoute seulement des marques (envoye...). */
(function (racine) {
  'use strict';
  var O = (typeof module !== 'undefined' && module.exports) ? require('./outils.js') : racine.Outils;

  // Ne garde que des caractères sûrs pour un nom de fichier / une clé.
  function sur(s) { return String(s).replace(/[^A-Za-z0-9_\-]/g, '-'); }

  // Identifiant unique et STABLE d'une prise : <id>_v<variante>[_fr]_<appareil>_<cle>
  // (les anciennes prises sans variante comptent comme variante 1).
  function uidPrise(prise, appareil) {
    return sur(prise.id_phrase) + '_v' + O.varianteDe(prise) + (prise.piste === 'fr' ? '_fr' : '') +
           '_' + sur(appareil) + '_' + prise.cle;
  }

  // Octets -> texte base64 (par petits blocs pour ne pas saturer la mémoire).
  function versBase64(octets) {
    if (typeof Buffer !== 'undefined') return Buffer.from(octets.buffer, octets.byteOffset, octets.byteLength).toString('base64');
    var s = '';
    for (var i = 0; i < octets.length; i += 0x8000) s += String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /* ---------- Construction des requêtes (le surnom ne part que dans la requête « locuteur ») ---------- */
  function requeteLocuteur(cfg, l, appareil, version) {
    return { cle_projet: cfg.cle_projet, type: 'locuteur', code: l.code, appareil: appareil, surnom: l.surnom || '',
             sexe: l.sexe || '', tranche_age: l.tranche_age || '', region: l.region || '',
             consentement: l.consentement || '', date: l.date || '', version_app: version };
  }
  function requetePrise(cfg, p, appareil, wavBase64, version) {
    return { cle_projet: cfg.cle_projet, type: 'prise', uid: uidPrise(p, appareil), code: p.code, appareil: appareil,
             id_phrase: p.id_phrase, variante: O.varianteDe(p), piste: p.piste === 'fr' ? 'fr' : (p.piste === 'accord' ? 'accord' : 'waci'),
             statut: p.statut, motif: p.motif || '', duree_s: typeof p.duree === 'number' ? Math.round(p.duree * 100) / 100 : '',
             date: p.date || '', version_app: version, wav_base64: wavBase64 };
  }
  function requeteStatut(cfg, p, appareil) {
    return { cle_projet: cfg.cle_projet, type: 'statut', uid: uidPrise(p, appareil), code: p.code, appareil: appareil,
             statut: p.statut, motif: p.motif || '' };
  }

  // Liste des choses à envoyer : fiches, nouvelles prises, puis changements de statut.
  function taches(locs, prises) {
    var t = [];
    locs.forEach(function (l) { if (!l.envoye) t.push({ type: 'locuteur', cle: 'L:' + l.code, l: l }); });
    prises.forEach(function (p) { if (!p.envoye) t.push({ type: 'prise', cle: 'P:' + p.cle, p: p }); });
    prises.forEach(function (p) {
      if (p.envoye && (p.statut_envoye !== p.statut || (p.motif_envoye || '') !== (p.motif || ''))) t.push({ type: 'statut', cle: 'S:' + p.cle, p: p });
    });
    return t;
  }

  /* ---------- File d'envoi ---------- */
  // deps : config, appareil(), lireLocuteurs(), lirePrises(), lireAudio(cle), marquerLocuteur(code, champs),
  //        marquerPrise(cle, champs), version, fetch, surEtat({restant, enCours}), delai (ms, 60000 par défaut)
  function creer(deps) {
    var enCours = null, relance = false, minuteur = null;
    var cfg = deps.config || {};
    var delai = deps.delai || 60000;
    function actif() { return !!(cfg.url_envoi && String(cfg.url_envoi).trim()); }
    function erreur(msg, reseau) { var e = new Error(msg); e.reseau = reseau; return e; }

    function poster(corps) {
      var opts = { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(corps) };
      var ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var tmo = null;
      if (ctl) { opts.signal = ctl.signal; tmo = setTimeout(function () { ctl.abort(); }, 180000); }
      return deps.fetch(cfg.url_envoi, opts).then(function (r) {
        if (tmo) clearTimeout(tmo);
        if (!r.ok) throw erreur('HTTP ' + r.status, true);
        return r.json().catch(function () { throw erreur('réponse illisible', true); });
      }, function (e) { if (tmo) clearTimeout(tmo); throw erreur('réseau : ' + (e && e.message || e), true); })
        .then(function (rep) { if (!rep || rep.ok !== true) throw erreur((rep && rep.erreur) || 'refusé', false); return rep; });
    }

    function envoyer(t, appareil) {
      if (t.type === 'locuteur') {
        return poster(requeteLocuteur(cfg, t.l, appareil, deps.version)).then(function () { return deps.marquerLocuteur(t.l.code, { envoye: true }); });
      }
      if (t.type === 'statut') {
        return poster(requeteStatut(cfg, t.p, appareil)).then(function () {
          return deps.marquerPrise(t.p.cle, { statut_envoye: t.p.statut, motif_envoye: t.p.motif || '' });
        });
      }
      return deps.lireAudio(t.p.cle).then(function (ab) {
        if (!ab) throw erreur('audio introuvable', false);
        return poster(requetePrise(cfg, t.p, appareil, versBase64(new Uint8Array(ab)), deps.version));
      }).then(function () {
        return deps.marquerPrise(t.p.cle, { envoye: true, statut_envoye: t.p.statut, motif_envoye: t.p.motif || '' });
      });
    }

    function etat(restant, occupe) { if (deps.surEtat) deps.surEtat({ restant: restant, enCours: occupe }); }

    // Compte ce qui reste à envoyer (sans rien envoyer).
    function compter() {
      return Promise.all([deps.lireLocuteurs(), deps.lirePrises()]).then(function (r) { return taches(r[0], r[1]).length; });
    }

    function boucle() {
      var echecs = {}, appareil = null;
      function suivant() {
        return Promise.all([deps.lireLocuteurs(), deps.lirePrises()]).then(function (r) {
          var toutes = taches(r[0], r[1]);
          etat(toutes.length, true);
          var a = toutes.filter(function (t) { return !echecs[t.cle]; });
          if (!a.length) return toutes.length;
          return envoyer(a[0], appareil).then(suivant, function (e) {
            if (e.reseau) return toutes.length;      // pas de réseau : on s'arrête, on reprendra plus tard
            echecs[a[0].cle] = true;                 // refus du serveur : on passe à la suite
            return suivant();
          });
        });
      }
      return deps.appareil().then(function (id) { appareil = id; return suivant(); });
    }

    function declencher() {
      if (!actif()) return Promise.resolve();
      if (enCours) { relance = true; return enCours; }
      if (minuteur) { clearTimeout(minuteur); minuteur = null; }
      enCours = boucle().catch(function () { return 1; }).then(function (restant) {
        enCours = null;
        etat(restant, false);
        if (relance) { relance = false; return declencher(); }
        if (restant > 0) {       // il reste des choses : nouvel essai dans 60 s
          minuteur = setTimeout(function () { minuteur = null; declencher(); }, delai);
          if (minuteur && minuteur.unref) minuteur.unref();
        }
      });
      return enCours;
    }
    function arreter() { if (minuteur) { clearTimeout(minuteur); minuteur = null; } }
    return { declencher: declencher, compter: compter, arreter: arreter, actif: actif };
  }

  var api = { sur: sur, uidPrise: uidPrise, versBase64: versBase64, requeteLocuteur: requeteLocuteur,
              requetePrise: requetePrise, requeteStatut: requeteStatut, taches: taches, creer: creer };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else racine.Envoi = api;
})(typeof self !== 'undefined' ? self : this);
