/* MONIA - application de collecte (HTML/JS pur, tout reste sur l'appareil). */
(function () {
  'use strict';
  var O = window.Outils;
  var VERSION = '1.9.1';
  var $ = function (id) { return document.getElementById(id); };

  var etat = {
    phrases: [], locuteur: null, index: 0, piste: 'waci', variante: 1,
    prises: [],            // métadonnées des prises du locuteur courant
    temp: null,            // prise en cours, pas encore validée
    enregistre: false, confirme: false, optFrancais: false,
    accord: false,         // vrai tant que l'écran d'accord est affiché
    locuteurAccord: null,  // fiche en attente d'accord (etat.locuteur reste vide : impossible d'enregistrer des phrases)
    tempAccord: null,      // enregistrement d'accord en cours, pas encore validé
    confirmeAccord: false
  };
  var envoi = null;       // file d'envoi vers Google Drive (voir envoi.js)
  var db, flux, recorder, morceaux, minuteur, debutEnreg, ctxAudio, zipPret = null;

  /* ---------- Base de données locale (IndexedDB) ---------- */
  function ouvrirBase() {
    return new Promise(function (ok, ko) {
      var r = indexedDB.open('monia_collecte', 1);
      r.onupgradeneeded = function () {
        var d = r.result;
        d.createObjectStore('locuteurs', { keyPath: 'code' });
        d.createObjectStore('prises', { keyPath: 'cle', autoIncrement: true }).createIndex('code', 'code');
        d.createObjectStore('audios');       // clé = clé de la prise, valeur = ArrayBuffer WAV
        d.createObjectStore('reglages');
      };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { ko(r.error); };
    });
  }
  function dem(requete) {
    return new Promise(function (ok, ko) { requete.onsuccess = function () { ok(requete.result); }; requete.onerror = function () { ko(requete.error); }; });
  }
  function fini(t) {
    return new Promise(function (ok, ko) { t.oncomplete = ok; t.onerror = function () { ko(t.error); }; t.onabort = function () { ko(t.error); }; });
  }
  function lireReglage(cle, defaut) {
    return dem(db.transaction('reglages').objectStore('reglages').get(cle)).then(function (v) { return v === undefined ? defaut : v; });
  }
  function ecrireReglage(cle, val) {
    var t = db.transaction('reglages', 'readwrite'); t.objectStore('reglages').put(val, cle); return fini(t);
  }
  function chargerPrises() {
    return dem(db.transaction('prises').objectStore('prises').index('code').getAll(etat.locuteur.code))
      .then(function (l) { etat.prises = l; });
  }
  function sauverPrise(meta, wav) {
    var t = db.transaction(['prises', 'audios'], 'readwrite');
    var r = t.objectStore('prises').add(meta);
    r.onsuccess = function () { t.objectStore('audios').put(wav.buffer.slice(wav.byteOffset, wav.byteOffset + wav.byteLength), r.result); };
    return fini(t).then(function () { lancerEnvoi(); return r.result; });
  }
  // Jamais de suppression : on change seulement le statut.
  function marquerRejetee(prise, motif) {
    prise.statut = 'rejetee'; prise.motif = motif;
    var t = db.transaction('prises', 'readwrite'), st = t.objectStore('prises');
    // On relit la version de la base pour ne pas effacer les marques d'envoi (envoye...).
    st.get(prise.cle).onsuccess = function (e) {
      var cur = e.target.result || prise;
      cur.statut = 'rejetee'; cur.motif = motif; st.put(cur);
    };
    return fini(t).then(lancerEnvoi);
  }
  // Ajoute des champs à une fiche ou une prise existante (lecture puis écriture, rien n'est retiré).
  function majChamps(magasin, cle, champs) {
    var t = db.transaction(magasin, 'readwrite'), st = t.objectStore(magasin);
    st.get(cle).onsuccess = function (e) {
      var cur = e.target.result; if (!cur) return;
      Object.keys(champs).forEach(function (k) { cur[k] = champs[k]; });
      st.put(cur);
    };
    return fini(t);
  }
  function lancerEnvoi() { if (envoi) envoi.declencher(); }
  // Identifiant aléatoire de l'appareil, créé une seule fois (réglage « appareil_id »).
  function idAppareil() {
    return lireReglage('appareil_id', null).then(function (v) {
      if (v) return v;
      var a = new Uint8Array(4); (window.crypto || window.msCrypto).getRandomValues(a);
      v = Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
      return ecrireReglage('appareil_id', v).then(function () { return v; });
    });
  }
  // Code aléatoire pour un nouveau locuteur : L + 4 caractères (sans 0/O/1/I pour éviter les confusions).
  function codeAleatoire() {
    var c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', a = new Uint8Array(4), r = 'L';
    (window.crypto || window.msCrypto).getRandomValues(a);
    for (var i = 0; i < 4; i++) r += c[a[i] % c.length];
    return r;
  }
  function majIndicateur(n) {
    var e = $('indicNuage');
    if (!envoi || !envoi.actif()) { e.hidden = true; return; }
    e.hidden = false;
    e.textContent = n > 0 ? '☁ ' + n + ' en attente d\'envoi (pas d\'Internet ?)' : '☁ Tout est envoyé';
    e.className = 'nuage' + (n > 0 ? ' attente' : '');
  }
  function initEnvoi() {
    var cfg = window.MONIA_CONFIG || {};
    envoi = Envoi.creer({
      config: cfg, version: VERSION, fetch: function (u, o) { return fetch(u, o); },
      appareil: idAppareil,
      lireLocuteurs: function () { return dem(db.transaction('locuteurs').objectStore('locuteurs').getAll()); },
      lirePrises: function () { return dem(db.transaction('prises').objectStore('prises').getAll()); },
      lireAudio: lireAudio,
      marquerLocuteur: function (code, ch) { return majChamps('locuteurs', code, ch); },
      marquerPrise: function (cle, ch) { return majChamps('prises', cle, ch); },
      surEtat: function (e) { majIndicateur(e.restant); }
    });
    if (!envoi.actif()) { majIndicateur(0); return; }
    window.addEventListener('online', lancerEnvoi);
    envoi.compter().then(majIndicateur);
    lancerEnvoi();
  }
  function lireAudio(cle) { return dem(db.transaction('audios').objectStore('audios').get(cle)); }
  var MAX_VARIANTES = 5;
  // Prise active d'une phrase pour une piste et une variante (1 par défaut).
  // Les anciennes prises sans champ « variante » comptent comme variante 1.
  function priseActive(id, piste, variante) {
    variante = variante || 1;
    for (var i = 0; i < etat.prises.length; i++) {
      var p = etat.prises[i];
      if (p.id_phrase === id && p.piste === piste && p.statut === 'active' && O.varianteDe(p) === variante) return p;
    }
    return null;
  }
  // Plus grand numéro de variante ayant une prise active en Waci (0 s'il n'y en a aucune).
  function maxVarianteActive(id) {
    var m = 0;
    etat.prises.forEach(function (p) {
      if (p.id_phrase === id && p.piste === 'waci' && p.statut === 'active') m = Math.max(m, O.varianteDe(p));
    });
    return m;
  }

  /* ---------- Affichage ---------- */
  function montrer(nom) {
    ['ecranLocuteur', 'ecranSurnom', 'ecranAccord', 'ecranEnreg', 'ecranListe', 'ecranReglages'].forEach(function (e) { $(e).hidden = (e !== nom); });
    etat.accord = (nom === 'ecranAccord');
    window.scrollTo(0, 0);
  }
  function msg(t) { $(etat.accord ? 'messageAccord' : 'message').textContent = t || ''; }
  function majEcran() { if (etat.accord) rafraichirAccord(); else rafraichir(); }
  function nbFaites() {
    var n = 0;
    etat.phrases.forEach(function (p) { if (priseActive(p.id, 'waci')) n++; });
    return n;
  }

  /* ---------- Écran locuteur ---------- */
  function afficherLocuteurs() {
    return dem(db.transaction('locuteurs').objectStore('locuteurs').getAll()).then(function (liste) {
      var zone = $('listeLocuteurs'); zone.textContent = '';
      liste.forEach(function (l) {
        if (l.masque) return; // fiche retirée de la liste (rien n'est effacé)
        var ligne = document.createElement('div'); ligne.className = 'ligneLocuteur';
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'locuteurBtn'; b.textContent = 'Continuer : ' + (l.surnom ? l.surnom + ' (' + l.code + ')' : l.code);
        b.onclick = function () { choisirLocuteur(l); };
        // Retirer une fiche (ex. fiche d'essai) : elle disparaît de la liste de cet appareil.
        // Rien n'est supprimé : ses enregistrements restent gardés et continuent d'être envoyés.
        var r = document.createElement('button');
        r.type = 'button'; r.className = 'retirerBtn'; r.textContent = 'Retirer';
        r.onclick = function () {
          if (!window.confirm('Retirer la fiche « ' + (l.surnom || l.code) + ' » de cet appareil ?\n' +
                              'Ses enregistrements ne sont pas effacés.')) return;
          majChamps('locuteurs', l.code, { masque: true }).then(afficherLocuteurs);
        };
        ligne.appendChild(b); ligne.appendChild(r);
        zone.appendChild(ligne);
      });
      // Code unique entre téléphones : L + 4 caractères au hasard (modifiable).
      var codes = {}; liste.forEach(function (l) { codes[l.code] = 1; });
      var nouveau = codeAleatoire(); while (codes[nouveau]) nouveau = codeAleatoire();
      $('champCode').value = nouveau;
    });
  }
  function choisirLocuteur(l) {
    // Fiche ancienne sans surnom : on le demande avant de pouvoir enregistrer (rien n'est recréé ni perdu).
    if (!l.surnom) {
      etat.locuteurSurnom = l; $('champSurnom2').value = '';
      $('infoLocuteur').textContent = 'Locuteur ' + l.code;
      montrer('ecranSurnom'); return Promise.resolve();
    }
    // Fiche sans accord enregistré dans l'outil (ancienne fiche ou nouvelle) : écran d'accord d'abord.
    // Rien n'est recréé ni perdu : on ajoutera seulement des champs à la fiche existante.
    if (!l.accord_version) { montrerAccord(l); return Promise.resolve(); }
    etat.locuteur = l;
    return ecrireReglage('dernier_locuteur', l.code)
      .then(chargerPrises)
      .then(function () { return lireReglage('pos_' + l.code, -1); })
      .then(function (pos) {
        if (pos < 0 || pos >= etat.phrases.length) { // première phrase non enregistrée
          pos = 0;
          for (var i = 0; i < etat.phrases.length; i++) if (!priseActive(etat.phrases[i].id, 'waci')) { pos = i; break; }
        }
        $('infoLocuteur').textContent = l.surnom + ' (' + l.code + ')';
        montrer('ecranEnreg');
        return allerA(pos);
      });
  }
  function enregistrerSurnom(e) {
    e.preventDefault();
    var s = $('champSurnom2').value.trim(), l = etat.locuteurSurnom;
    if (!s || !l) return;
    // On ajoute le surnom à la fiche existante et on la marque « à renvoyer ».
    majChamps('locuteurs', l.code, { surnom: s, envoye: false }).then(function () {
      l.surnom = s; l.envoye = false; lancerEnvoi();
      return choisirLocuteur(l);
    });
  }
  function creerLocuteur(e) {
    e.preventDefault();
    var code = $('champCode').value.trim();
    if (!$('champSurnom').value.trim()) { alert('Le surnom est obligatoire.'); return; }
    // Le consentement ('oui') est écrit seulement quand l'accord vocal est validé (écran suivant).
    dem(db.transaction('locuteurs').objectStore('locuteurs').get(code)).then(function (ex) {
      if (ex) { alert('Ce code existe déjà. Choisissez-en un autre ou touchez le bouton « Continuer ».'); return; }
      var l = { code: code, surnom: $('champSurnom').value.trim(), sexe: $('champSexe').value, tranche_age: $('champAge').value,
                region: $('champRegion').value.trim(), consentement: '', date: new Date().toISOString() };
      var t = db.transaction('locuteurs', 'readwrite'); t.objectStore('locuteurs').put(l);
      return fini(t).then(function () { lancerEnvoi(); return choisirLocuteur(l); });
    });
  }

  /* ---------- Écran d'accord (version 1.5) ---------- */
  function montrerAccord(l) {
    etat.locuteurAccord = l; etat.tempAccord = null; etat.confirmeAccord = false;
    $('caseAccord').checked = false;
    $('infoLocuteur').textContent = l.surnom + ' (' + l.code + ')';
    // Le vrai nom est dit seulement dans l'audio d'accord (donnée privée, jamais publiée).
    $('phraseAccord').textContent = '« Je m\'appelle [votre prénom et votre nom], j\'accepte que mes enregistrements soient utilisés pour le projet MONIA. »';
    $('btnEcouterAccord').hidden = !('speechSynthesis' in window);
    montrer('ecranAccord'); msg(''); rafraichirAccord();
  }
  function rafraichirAccord() {
    var ok = $('caseAccord').checked, occupe = etat.enregistre, t = etat.tempAccord;
    $('zoneVoixAccord').classList.toggle('inactif', !ok);
    $('btnEnregAccord').disabled = !ok || occupe;
    $('btnArretAccord').disabled = !occupe;
    $('btnEcouteAccord').disabled = !ok || occupe || !t;
    $('btnRecomAccord').disabled = !ok || occupe || !t;
    $('btnValiderAccord').disabled = !ok || occupe || !t;
    $('btnValiderAccord').textContent = etat.confirmeAccord ? '✓ Valider quand même' : '✓ Valider mon accord';
    if (!occupe) $('dureeAccord').textContent = t ? 'Enregistrement : ' + t.analyse.duree.toFixed(1) + ' s' : '';
    var av = $('avertAccord'); av.textContent = '';
    (t ? t.analyse.avertissements : []).forEach(function (x) { var d = document.createElement('div'); d.textContent = '⚠ ' + x; av.appendChild(d); });
    av.hidden = !av.firstChild;
  }
  function reecouterAccord() { if (etat.tempAccord) jouer(etat.tempAccord.url); }
  function recommencerAccord() {
    if (etat.enregistre) return;
    if (etat.tempAccord) URL.revokeObjectURL(etat.tempAccord.url);
    etat.tempAccord = null; etat.confirmeAccord = false; msg('Vous pouvez enregistrer à nouveau.'); rafraichirAccord();
  }
  function validerAccord() {
    var t = etat.tempAccord, l = etat.locuteurAccord;
    if (!t || !l || !$('caseAccord').checked) return;
    if (t.analyse.avertissements.length && !etat.confirmeAccord) {
      etat.confirmeAccord = true; msg('Si c\'est correct, touchez « Valider quand même ».'); rafraichirAccord(); return;
    }
    $('btnValiderAccord').disabled = true;
    // 1. d'éventuels accords actifs plus anciens sont marqués « rejetés » (jamais supprimés).
    dem(db.transaction('prises').objectStore('prises').index('code').getAll(l.code)).then(function (liste) {
      var s = Promise.resolve();
      liste.forEach(function (p) {
        if (O.estAccord(p) && p.statut === 'active') s = s.then(function () { return majChamps('prises', p.cle, { statut: 'rejetee', motif: 'accord remplacé' }); });
      });
      return s;
    }).then(function () {
      // 2. la prise spéciale ACCORD (piste 'accord', variante 1) : envoyée par le mécanisme habituel.
      var meta = { code: l.code, id_phrase: O.ID_ACCORD, piste: O.PISTE_ACCORD, variante: 1, statut: 'active', motif: '',
                   date: new Date().toISOString(), duree: t.analyse.duree, avertissements: t.analyse.avertissements };
      return sauverPrise(meta, t.wav);
    }).then(function () {
      // 3. on ajoute à la fiche existante : accord, date, version du texte (rien n'est retiré).
      var champs = { consentement: 'oui', accord_version: O.VERSION_ACCORD, accord_date: new Date().toISOString(), envoye: false };
      return majChamps('locuteurs', l.code, champs).then(function () { Object.keys(champs).forEach(function (k) { l[k] = champs[k]; }); });
    }).then(function () {
      URL.revokeObjectURL(t.url); etat.tempAccord = null; etat.locuteurAccord = null; lancerEnvoi();
      return choisirLocuteur(l);
    }).catch(function (e) { msg('Erreur de sauvegarde : ' + (e && e.message || e)); rafraichirAccord(); });
  }

  /* ---------- Écran enregistrement ---------- */
  function phraseCourante() { return etat.phrases[etat.index]; }

  // Une prise non validée n'est jamais perdue : elle est gardée comme « rejetée ».
  function abandonnerTemp(motif) {
    var t = etat.temp;
    if (!t) return Promise.resolve();
    etat.temp = null;
    return sauverPrise(metaDe(t, 'rejetee', motif), t.wav).then(chargerPrises);
  }
  function metaDe(t, statut, motif) {
    return { code: etat.locuteur.code, id_phrase: t.id, piste: t.piste, variante: t.variante || 1, statut: statut, motif: motif || '',
             date: new Date().toISOString(), duree: t.analyse.duree, avertissements: t.analyse.avertissements };
  }
  function allerA(i) {
    if (etat.enregistre) return Promise.resolve();
    return abandonnerTemp('non validée').then(function () {
      etat.index = Math.max(0, Math.min(etat.phrases.length - 1, i));
      etat.piste = 'waci'; etat.variante = 1; etat.confirme = false;
      return ecrireReglage('pos_' + etat.locuteur.code, etat.index);
    }).then(rafraichir);
  }
  function rafraichir() {
    var p = phraseCourante();
    $('texteFr').textContent = p.francais;
    $('choixPiste').hidden = !etat.optFrancais;
    $('pisteWaci').classList.toggle('actif', etat.piste === 'waci');
    $('pisteFr').classList.toggle('actif', etat.piste === 'fr');
    $('consigne').textContent = etat.piste === 'waci' ? 'Lisez la phrase, puis dites-la en Waci.' : 'Lisez la phrase à voix haute, en français.';
    var faites = nbFaites();
    $('numPhrase').textContent = 'Phrase ' + (etat.index + 1) + ' / ' + etat.phrases.length + '  -  faites : ' + faites;
    $('barre').max = etat.phrases.length; $('barre').value = faites;
    var a = priseActive(p.id, etat.piste, etat.variante);
    afficherVariantes(p);
    $('etatPhrase').textContent = a ? '✓ Déjà enregistrée (' + a.duree.toFixed(1) + ' s)' : '';
    $('duree').textContent = etat.temp ? 'Nouvelle prise : ' + etat.temp.analyse.duree.toFixed(1) + ' s' : '';
    var av = $('avertissements'); av.textContent = '';
    var liste = etat.temp ? etat.temp.analyse.avertissements : [];
    liste.forEach(function (t) { var d = document.createElement('div'); d.textContent = '⚠ ' + t; av.appendChild(d); });
    av.hidden = !liste.length;
    $('btnValider').textContent = etat.confirme ? '✓ Valider quand même' : '✓ Valider';
    $('btnEcouter').hidden = !('speechSynthesis' in window);
    var occupe = etat.enregistre;
    $('btnEnreg').disabled = occupe;
    $('btnArret').disabled = !occupe;
    $('btnEcoute').disabled = occupe || !(etat.temp || a);
    $('btnValider').disabled = occupe || !etat.temp;
    $('btnRecom').disabled = occupe || !(etat.temp || a);
    $('btnPasser').disabled = occupe;
    $('btnPasser').textContent = '» Passer';
  }
  // Barre « Façon 1 / Façon 2 … » et bouton « + Autre façon de dire » (piste Waci seulement).
  function afficherVariantes(p) {
    var zone = $('zoneVariantes');
    var waci = etat.piste === 'waci';
    zone.hidden = !waci;
    if (!waci) return;
    var maxA = maxVarianteActive(p.id);
    var nb = Math.max(maxA, etat.variante, 1);
    var barre = $('barreVariantes'); barre.textContent = '';
    for (var v = 1; v <= nb; v++) {
      (function (v) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'varBtn' + (v === etat.variante ? ' actif' : '') + (priseActive(p.id, 'waci', v) ? ' fait' : '');
        b.textContent = 'Façon ' + v; b.disabled = etat.enregistre;
        b.onclick = function () { choisirVariante(v); };
        barre.appendChild(b);
      })(v);
    }
    // Le bouton d'ajout n'apparaît que si la phrase a déjà une prise validée.
    var peutAjouter = maxA >= 1 && maxA < MAX_VARIANTES && !etat.temp && !etat.enregistre && etat.variante <= maxA;
    $('btnAutreFacon').hidden = !(maxA >= 1 && maxA < MAX_VARIANTES);
    $('btnAutreFacon').disabled = !peutAjouter;
    // Discret : la barre « Façon 1 / 2… » n'apparaît que s'il y a déjà plusieurs façons.
    barre.hidden = nb < 2; $('titreVariante').hidden = nb < 2; $('noteAutre').hidden = $('btnAutreFacon').hidden;
    $('titreVariante').textContent = 'Façon ' + etat.variante + (nb > 1 ? ' / ' + nb : '');
  }
  function choisirVariante(v) {
    if (etat.enregistre || v === etat.variante) return;
    abandonnerTemp('non validée').then(function () { etat.variante = v; etat.confirme = false; msg(''); rafraichir(); });
  }
  function ajouterVariante() {
    if (etat.enregistre) return;
    var v = maxVarianteActive(phraseCourante().id) + 1;
    if (v > MAX_VARIANTES) return;
    abandonnerTemp('non validée').then(function () {
      etat.variante = v; etat.confirme = false;
      msg('Façon ' + v + ' : dites la phrase autrement en Waci, puis enregistrez.'); rafraichir();
    });
  }

  /* ---------- Micro et conversion ---------- */
  function obtenirFlux() {
    if (flux && flux.getTracks().some(function (t) { return t.readyState === 'live'; })) return Promise.resolve(flux);
    return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false } })
      .then(function (f) { flux = f; return f; });
  }
  function libererMicro() { if (flux) { flux.getTracks().forEach(function (t) { t.stop(); }); flux = null; } }

  function demarrer() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
      msg("Le micro n'est pas disponible. Ouvrez l'application en HTTPS ou sur localhost (voir LISEZMOI.md)."); return;
    }
    if (etat.accord) { if (!$('caseAccord').checked) { msg('Cochez d\'abord « J\'ai compris et j\'accepte ».'); return; } }
    else if (!etat.locuteur || !etat.locuteur.surnom || !etat.locuteur.accord_version) { msg('Le surnom et l\'accord sont obligatoires avant d\'enregistrer.'); return; }
    (etat.accord ? Promise.resolve() : abandonnerTemp('remplacée avant validation')).then(function () { return obtenirFlux(); }).then(function (f) {
      var types = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'];
      var type = types.filter(function (t) { return MediaRecorder.isTypeSupported(t); })[0];
      recorder = type ? new MediaRecorder(f, { mimeType: type }) : new MediaRecorder(f);
      morceaux = [];
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) morceaux.push(e.data); };
      recorder.onstop = traiterEnregistrement;
      recorder.start();
      etat.enregistre = true; etat.confirme = false; msg('● Enregistrement… parlez maintenant');
      debutEnreg = Date.now();
      minuteur = setInterval(function () {
        var s = (Date.now() - debutEnreg) / 1000;
        $(etat.accord ? 'dureeAccord' : 'duree').textContent = '● ' + s.toFixed(0) + ' s';
        if (s > 60) arreter();
      }, 250);
      majEcran();
    }).catch(function (e) {
      msg("Impossible d'utiliser le micro : " + (e && e.name === 'NotAllowedError' ? "autorisation refusée." : (e && e.message || e)));
    });
  }
  function arreter() {
    if (!etat.enregistre) return;
    $('btnArret').disabled = true;
    // petite marge pour ne pas couper la fin de la phrase
    setTimeout(function () { clearInterval(minuteur); if (recorder && recorder.state !== 'inactive') recorder.stop(); }, 300);
  }
  function decoder(ab) {
    return new Promise(function (ok, ko) {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!ctxAudio) ctxAudio = new C();
      var p = ctxAudio.decodeAudioData(ab, ok, ko);
      if (p && p.catch) p.catch(ko);
    });
  }
  // Décodage -> mono -> 16 kHz. Web Audio d'abord, calcul manuel en secours.
  function versMono16k(audioBuf) {
    var Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    return new Promise(function (ok, ko) {
      var off = new Off(1, Math.max(1, Math.ceil(audioBuf.duration * 16000)), 16000);
      var src = off.createBufferSource(); src.buffer = audioBuf; src.connect(off.destination); src.start();
      var p = off.startRendering();
      if (p && p.then) p.then(function (r) { ok(r.getChannelData(0)); }, ko);
      else off.oncomplete = function (e) { ok(e.renderedBuffer.getChannelData(0)); };
    }).catch(function () {
      var canaux = [];
      for (var c = 0; c < audioBuf.numberOfChannels; c++) canaux.push(audioBuf.getChannelData(c));
      return O.reechantillonner(O.versMono(canaux), audioBuf.sampleRate, 16000);
    });
  }
  function traiterEnregistrement() {
    etat.enregistre = false;
    libererMicro(); // coupe le micro entre deux prises (le voyant rouge du navigateur s'éteint)
    var blob = new Blob(morceaux, { type: recorder.mimeType || 'audio/mp4' });
    msg('Conversion…');
    blob.arrayBuffer().then(decoder).then(versMono16k).then(function (ech) {
      var wav = O.encoderWav(ech, 16000);
      var url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
      if (etat.accord) { // enregistrement d'accord : gardé à part, jamais mélangé aux phrases
        if (etat.tempAccord) URL.revokeObjectURL(etat.tempAccord.url);
        etat.tempAccord = { wav: wav, url: url, analyse: O.analyser(ech, 16000) }; etat.confirmeAccord = false;
        msg(etat.tempAccord.analyse.avertissements.length ? 'Vérifiez l\'avertissement ci-dessous.' : 'Réécoutez, puis validez.');
        rafraichirAccord(); return;
      }
      etat.temp = { id: phraseCourante().id, piste: etat.piste, variante: etat.piste === 'waci' ? etat.variante : 1, wav: wav, url: url, analyse: O.analyser(ech, 16000) };
      msg(etat.temp.analyse.avertissements.length ? 'Vérifiez l\'avertissement ci-dessous.' : 'Réécoutez, puis validez.');
      rafraichir();
    }).catch(function (e) { msg('Erreur de conversion audio : ' + (e && e.message || e)); majEcran(); });
  }

  function jouer(url) { var l = $('lecteur'); l.src = url; l.play().catch(function (e) { msg('Lecture impossible : ' + e.message); }); }
  function reecouter() {
    if (etat.temp) { jouer(etat.temp.url); return; }
    var a = priseActive(phraseCourante().id, etat.piste, etat.variante);
    if (!a) return;
    lireAudio(a.cle).then(function (ab) { jouer(URL.createObjectURL(new Blob([ab], { type: 'audio/wav' }))); });
  }
  function valider() {
    var t = etat.temp; if (!t) return;
    if (t.analyse.avertissements.length && !etat.confirme) {
      etat.confirme = true; msg('Si c\'est correct, touchez « Valider quand même ».'); rafraichir(); return;
    }
    var ancienne = priseActive(t.id, t.piste, t.variante);
    (ancienne ? marquerRejetee(ancienne, 'remplacée') : Promise.resolve()).then(function () {
      etat.temp = null;
      return sauverPrise(metaDe(t, 'active'), t.wav);
    }).then(chargerPrises).then(function () {
      msg('✓ Enregistré');
      if (etat.optFrancais && t.piste === 'waci' && t.variante === 1 && !priseActive(t.id, 'fr')) { etat.piste = 'fr'; etat.confirme = false; rafraichir(); return; }
      // Comme en 1.1 : on passe tout de suite à la phrase suivante.
      etat.piste = 'waci'; etat.confirme = false;
      if (etat.index >= etat.phrases.length - 1) { msg('Bravo, c\'est la dernière phrase !'); rafraichir(); return; }
      return allerA(etat.index + 1).then(function () { msg('✓ Enregistré'); });
    }).catch(function (e) { msg('Erreur de sauvegarde : ' + (e && e.message || e)); });
  }
  function recommencer() {
    var p = etat.temp ? abandonnerTemp('recommencé') : (function () {
      var a = priseActive(phraseCourante().id, etat.piste, etat.variante);
      return a ? marquerRejetee(a, 'recommencé').then(chargerPrises) : Promise.resolve();
    })();
    p.then(function () { etat.confirme = false; msg('Vous pouvez enregistrer à nouveau.'); rafraichir(); });
  }
  function ecouterPhrase() { parler(phraseCourante().francais); }
  // Lit un texte français à voix haute (synthèse vocale du navigateur) ; un 2e appui arrête la lecture.
  function parler(texte, basculer) {
    if (!('speechSynthesis' in window)) return;
    if (basculer && speechSynthesis.speaking) { speechSynthesis.cancel(); return; }
    var u = new SpeechSynthesisUtterance(texte);
    u.lang = 'fr-FR';
    var v = speechSynthesis.getVoices().filter(function (x) { return /^fr[-_]FR/i.test(x.lang); })[0] ||
            speechSynthesis.getVoices().filter(function (x) { return /^fr/i.test(x.lang); })[0];
    if (v) u.voice = v;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  /* ---------- Liste des phrases ---------- */
  function afficherListe() {
    var g = $('grilleNumeros'); g.textContent = '';
    etat.phrases.forEach(function (p, i) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = String(i + 1);
      if (priseActive(p.id, 'waci')) b.className = 'fait';
      if (i === etat.index) b.className += ' courant';
      b.onclick = function () { montrer('ecranEnreg'); allerA(i); };
      g.appendChild(b);
    });
    abandonnerTemp('non validée').then(function () { montrer('ecranListe'); });
  }

  /* ---------- Export ---------- */
  function horodatage() {
    var d = new Date(), z = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + z(d.getMonth() + 1) + z(d.getDate()) + '-' + z(d.getHours()) + z(d.getMinutes());
  }
  function preparerExport() {
    $('btnPreparer').disabled = true; $('resumeExport').textContent = 'Préparation…'; $('zoneExport').hidden = false;
    $('btnPartager').hidden = true; $('lienTelecharger').hidden = true;
    var locs, prises;
    abandonnerTemp('non validée').then(function () {
      return Promise.all([dem(db.transaction('locuteurs').objectStore('locuteurs').getAll()), dem(db.transaction('prises').objectStore('prises').getAll())]);
    }).then(function (r) {
      locs = r[0]; prises = r[1];
      if (!locs.length) throw new Error('Rien à exporter pour le moment.');
      var fichiers = [];
      // Le surnom (donnée privée) n'est jamais écrit dans l'export.
      fichiers.push({ nom: 'enregistrements/locuteurs.csv', donnees: O.encoderUtf8(O.csvLocuteurs(locs)) });
      var suite = Promise.resolve(), nbActives = 0, nbRejetees = 0, nbAccords = 0, items = [];
      prises.forEach(function (p) {
        suite = suite.then(function () { return lireAudio(p.cle); }).then(function (ab) {
          if (!ab) return;
          if (O.estAccord(p)) nbAccords++; else if (p.statut === 'active') nbActives++; else nbRejetees++;
          items.push({ prise: p, donnees: new Uint8Array(ab) });
        });
      });
      // Noms des fichiers et prises.csv : voir outils.js (fichiersDePrises).
      // Les accords vocaux (privés) vont dans enregistrements/_accords/, à part (voir fichiersAccords).
      return suite.then(function () { return { fichiers: fichiers.concat(O.fichiersDePrises(items), O.fichiersAccords(items, locs)), a: nbActives, r: nbRejetees, ac: nbAccords }; });
    }).then(function (res) {
      var blob = new Blob(O.creerZip(res.fichiers), { type: 'application/zip' });
      var nom = 'monia_export_' + horodatage() + '.zip';
      if (zipPret) URL.revokeObjectURL(zipPret.url);
      zipPret = { blob: blob, nom: nom, url: URL.createObjectURL(blob) };
      var lien = $('lienTelecharger'); lien.href = zipPret.url; lien.download = nom; lien.hidden = false;
      var f = new File([blob], nom, { type: 'application/zip' });
      $('btnPartager').hidden = !(navigator.canShare && navigator.canShare({ files: [f] }));
      $('resumeExport').textContent = 'Prêt : ' + res.a + ' enregistrements, ' + res.r + ' rejetés, ' + res.ac + ' accords (dossier privé _accords, à ne pas publier), ' + (blob.size / 1048576).toFixed(1) + ' Mo. Touchez un bouton ci-dessous.';
      return ecrireReglage('dernier_export', new Date().toISOString()).then(infoExport);
    }).catch(function (e) { $('resumeExport').textContent = e.message || String(e); })
      .then(function () { $('btnPreparer').disabled = false; });
  }
  function partager() {
    if (!zipPret) return;
    var f = new File([zipPret.blob], zipPret.nom, { type: 'application/zip' });
    navigator.share({ files: [f], title: 'MONIA - enregistrements' }).catch(function (e) {
      if (e.name !== 'AbortError') $('resumeExport').textContent = 'Partage impossible (' + e.name + '). Utilisez « Télécharger le ZIP ».';
    });
  }
  function infoExport() {
    return lireReglage('dernier_export', null).then(function (d) {
      $('infoExport').textContent = d ? 'Dernier export : ' + new Date(d).toLocaleString('fr-FR') : "Aucun export fait pour l'instant.";
    });
  }

  /* ---------- Démarrage ---------- */
  function lier() {
    $('formLocuteur').onsubmit = creerLocuteur;
    $('formSurnom').onsubmit = enregistrerSurnom;
    $('btnEnreg').onclick = demarrer; $('btnArret').onclick = arreter;
    $('btnEnregAccord').onclick = demarrer; $('btnArretAccord').onclick = arreter;
    $('btnEcouteAccord').onclick = reecouterAccord; $('btnRecomAccord').onclick = recommencerAccord; $('btnValiderAccord').onclick = validerAccord;
    $('caseAccord').onchange = function () { if (!etat.enregistre) rafraichirAccord(); };
    $('btnEcouterAccord').onclick = function () { parler($('ecranAccord').querySelector('.accordTexte').innerText, true); };
    $('btnAccordRetour').onclick = function () { if (etat.enregistre) return; if ('speechSynthesis' in window) speechSynthesis.cancel(); libererMicro(); etat.locuteurAccord = null; etat.tempAccord = null; $('infoLocuteur').textContent = ''; afficherLocuteurs(); montrer('ecranLocuteur'); };
    $('btnEcoute').onclick = reecouter; $('btnValider').onclick = valider; $('btnRecom').onclick = recommencer;
    $('btnPasser').onclick = function () { allerA(etat.index + 1); };
    $('btnSuiv').onclick = function () { allerA(etat.index + 1); };
    $('btnPrec').onclick = function () { allerA(etat.index - 1); };
    $('btnAutreFacon').onclick = ajouterVariante;
    $('btnListe').onclick = afficherListe;
    $('btnListeRetour').onclick = function () { montrer('ecranEnreg'); rafraichir(); };
    $('btnEcouter').onclick = ecouterPhrase;
    $('pisteWaci').onclick = function () { if (!etat.enregistre) abandonnerTemp('non validée').then(function () { etat.piste = 'waci'; rafraichir(); }); };
    $('pisteFr').onclick = function () { if (!etat.enregistre) abandonnerTemp('non validée').then(function () { etat.piste = 'fr'; rafraichir(); }); };
    $('btnMenu').onclick = function () { if (!etat.enregistre) abandonnerTemp('non validée').then(function () { infoExport(); montrer('ecranReglages'); }); };
    $('btnReglagesRetour').onclick = function () { montrer(etat.locuteur ? 'ecranEnreg' : 'ecranLocuteur'); if (etat.locuteur) rafraichir(); };
    $('btnChanger').onclick = function () { libererMicro(); etat.locuteur = null; $('infoLocuteur').textContent = ''; afficherLocuteurs(); montrer('ecranLocuteur'); };
    $('optFrancais').onchange = function () {
      etat.optFrancais = $('optFrancais').checked; etat.piste = 'waci';
      ecrireReglage('opt_francais', etat.optFrancais);
    };
    $('btnPreparer').onclick = preparerExport; $('btnPartager').onclick = partager;
    document.addEventListener('visibilitychange', function () { if (document.hidden && !etat.enregistre) libererMicro(); });
    $('infoVersion').textContent = 'MONIA collecte, version ' + VERSION;
  }

  function demarrerApp() {
    lier();
    if ('speechSynthesis' in window) speechSynthesis.getVoices();
    ouvrirBase().then(function (d) {
      db = d;
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
      return fetch('data/phrases.csv');
    }).then(function (r) {
      if (!r.ok) throw new Error('phrases.csv introuvable');
      return r.text();
    }).then(function (txt) {
      etat.phrases = O.parserCsv(txt).slice(1).filter(function (l) { return l.length >= 3 && l[0]; })
        .map(function (l) { return { id: l[0], theme: l[1], francais: l.slice(2).join(',') }; });
      if (!etat.phrases.length) throw new Error('Aucune phrase dans data/phrases.csv');
      return lireReglage('opt_francais', false);
    }).then(function (o) {
      etat.optFrancais = !!o; $('optFrancais').checked = etat.optFrancais;
      return afficherLocuteurs();
    }).then(function () { initEnvoi(); }).catch(function (e) {
      $('listeLocuteurs').textContent = 'Erreur : ' + (e && e.message || e) + '. Lancez l\'application avec lancer.ps1 (voir LISEZMOI.md), pas en double-cliquant sur index.html.';
      $('formLocuteur').hidden = true;
    });
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    }
  }
  demarrerApp();
})();
