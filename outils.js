/* MONIA - fonctions utilitaires pures (sans accès au navigateur).
   Ce fichier marche dans le navigateur ET sous Node (pour les tests). */
(function (racine) {
  'use strict';

  /* ---------- WAV ---------- */

  // Encode des échantillons (Float32Array entre -1 et 1) en WAV mono PCM 16 bits.
  function encoderWav(echantillons, frequence) {
    frequence = frequence || 16000;
    var n = echantillons.length;
    var octets = new Uint8Array(44 + n * 2);
    var v = new DataView(octets.buffer);
    function texte(pos, s) { for (var i = 0; i < s.length; i++) v.setUint8(pos + i, s.charCodeAt(i)); }
    texte(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); texte(8, 'WAVE');
    texte(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true);              // PCM
    v.setUint16(22, 1, true);              // mono
    v.setUint32(24, frequence, true);
    v.setUint32(28, frequence * 2, true);  // octets par seconde
    v.setUint16(32, 2, true);              // octets par échantillon
    v.setUint16(34, 16, true);             // 16 bits
    texte(36, 'data'); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) {
      var s = Math.max(-1, Math.min(1, echantillons[i]));
      v.setInt16(44 + i * 2, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
    }
    return octets;
  }

  // Mélange plusieurs canaux en un seul (moyenne).
  function versMono(canaux) {
    if (canaux.length === 1) return canaux[0];
    var n = canaux[0].length, sortie = new Float32Array(n);
    for (var c = 0; c < canaux.length; c++)
      for (var i = 0; i < n; i++) sortie[i] += canaux[c][i] / canaux.length;
    return sortie;
  }

  // Rééchantillonnage simple (solution de secours si Web Audio échoue).
  // Vers une fréquence plus basse : moyenne des échantillons (filtre grossier).
  function reechantillonner(entree, freqEntree, freqSortie) {
    if (freqEntree === freqSortie) return entree;
    var rapport = freqEntree / freqSortie;
    var n = Math.floor(entree.length / rapport);
    var sortie = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      if (rapport > 1) {
        var debut = Math.floor(i * rapport), fin = Math.min(entree.length, Math.max(debut + 1, Math.floor((i + 1) * rapport)));
        var somme = 0;
        for (var j = debut; j < fin; j++) somme += entree[j];
        sortie[i] = somme / (fin - debut);
      } else {
        var pos = i * rapport, a = Math.floor(pos), b = Math.min(entree.length - 1, a + 1), f = pos - a;
        sortie[i] = entree[a] * (1 - f) + entree[b] * f;
      }
    }
    return sortie;
  }

  /* ---------- Contrôles de qualité ---------- */

  var SEUILS = {
    dureeMin: 0.8,      // secondes
    dureeMax: 30,       // secondes
    silencePic: 0.01,   // pic sous ce seuil = silence total
    faiblePic: 0.05,    // pic sous ce seuil = trop faible
    saturation: 0.99,   // échantillon considéré saturé au-dessus
    partSaturee: 0.01   // 1 % d'échantillons saturés = son saturé
  };

  function analyser(echantillons, frequence) {
    frequence = frequence || 16000;
    var n = echantillons.length, pic = 0, somme = 0, satures = 0;
    for (var i = 0; i < n; i++) {
      var a = Math.abs(echantillons[i]);
      if (a > pic) pic = a;
      somme += a * a;
      if (a >= SEUILS.saturation) satures++;
    }
    var duree = n / frequence;
    var rms = n ? Math.sqrt(somme / n) : 0;
    var part = n ? satures / n : 0;
    var avertissements = [];
    if (duree < SEUILS.dureeMin) avertissements.push("L'enregistrement est très court (" + duree.toFixed(1) + " s). Avez-vous coupé trop tôt ?");
    if (duree > SEUILS.dureeMax) avertissements.push("L'enregistrement est très long (" + Math.round(duree) + " s). Avez-vous laissé tourner trop longtemps ?");
    if (pic < SEUILS.silencePic) avertissements.push("On n'entend rien : silence total. Le micro est peut-être coupé ou bloqué.");
    else if (pic < SEUILS.faiblePic) avertissements.push("Le son est très faible. Parlez plus fort ou rapprochez-vous du micro.");
    if (part > SEUILS.partSaturee) avertissements.push("Le son est saturé (trop fort). Éloignez-vous un peu du micro.");
    return { duree: duree, pic: pic, rms: rms, partSaturee: part, avertissements: avertissements };
  }

  /* ---------- CSV ---------- */

  // Lit un texte CSV (séparateur virgule, guillemets possibles). Retourne un tableau de lignes.
  function parserCsv(texte) {
    if (texte.charCodeAt(0) === 0xFEFF) texte = texte.slice(1);
    var lignes = [], ligne = [], champ = '', entreGuillemets = false;
    for (var i = 0; i < texte.length; i++) {
      var c = texte[i];
      if (entreGuillemets) {
        if (c === '"') {
          if (texte[i + 1] === '"') { champ += '"'; i++; } else entreGuillemets = false;
        } else champ += c;
      } else if (c === '"') entreGuillemets = true;
      else if (c === ',') { ligne.push(champ); champ = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && texte[i + 1] === '\n') i++;
        ligne.push(champ); champ = '';
        if (ligne.length > 1 || ligne[0] !== '') lignes.push(ligne);
        ligne = [];
      } else champ += c;
    }
    if (champ !== '' || ligne.length) { ligne.push(champ); lignes.push(ligne); }
    return lignes;
  }

  function ligneCsv(champs) {
    return champs.map(function (c) {
      c = String(c);
      return /[",\n\r]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c;
    }).join(',');
  }

  /* ---------- ZIP (sans compression, écrit à la main) ---------- */

  var TABLE_CRC = null;
  function crc32(octets) {
    if (!TABLE_CRC) {
      TABLE_CRC = new Uint32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        TABLE_CRC[n] = c >>> 0;
      }
    }
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < octets.length; i++) crc = TABLE_CRC[(crc ^ octets[i]) & 0xFF] ^ (crc >>> 8);
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  function encoderUtf8(s) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
    return new Uint8Array(Buffer.from(s, 'utf8'));
  }

  // fichiers : [{ nom: 'dossier/fichier.wav', donnees: Uint8Array }]
  // Retourne une liste de morceaux (Uint8Array) à assembler avec new Blob(morceaux).
  function creerZip(fichiers, date) {
    date = date || new Date();
    var heure = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
    var jour = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
    var morceaux = [], centrale = [], position = 0;

    fichiers.forEach(function (f) {
      var nom = encoderUtf8(f.nom), crc = crc32(f.donnees), taille = f.donnees.length;
      var en = new Uint8Array(30 + nom.length), v = new DataView(en.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true);
      v.setUint16(6, 0x0800, true);           // noms en UTF-8
      v.setUint16(8, 0, true);                // 0 = stocké, sans compression
      v.setUint16(10, heure, true); v.setUint16(12, jour, true);
      v.setUint32(14, crc, true); v.setUint32(18, taille, true); v.setUint32(22, taille, true);
      v.setUint16(26, nom.length, true); v.setUint16(28, 0, true);
      en.set(nom, 30);

      var ce = new Uint8Array(46 + nom.length), c = new DataView(ce.buffer);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, heure, true); c.setUint16(14, jour, true);
      c.setUint32(16, crc, true); c.setUint32(20, taille, true); c.setUint32(24, taille, true);
      c.setUint16(28, nom.length, true);
      c.setUint32(42, position, true);
      ce.set(nom, 46);

      morceaux.push(en, f.donnees);
      centrale.push(ce);
      position += en.length + taille;
    });

    var tailleCentrale = 0;
    centrale.forEach(function (ce) { tailleCentrale += ce.length; morceaux.push(ce); });
    var fin = new Uint8Array(22), e = new DataView(fin.buffer);
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, fichiers.length, true); e.setUint16(10, fichiers.length, true);
    e.setUint32(12, tailleCentrale, true); e.setUint32(16, position, true);
    morceaux.push(fin);
    return morceaux;
  }

  /* ---------- Variantes et noms de fichiers d'export ---------- */

  // Les anciennes prises n'ont pas de champ « variante » : c'est la variante 1.
  function varianteDe(prise) {
    var v = parseInt(prise && prise.variante, 10);
    return v >= 1 ? v : 1;
  }

  // Nom du fichier d'une prise (sans dossier). Variante 1 : <id>.wav ; variante n : <id>_v<n>.wav.
  // La piste française garde son nom <id>_fr.wav.
  function nomFichierPrise(prise) {
    var v = varianteDe(prise);
    var suff = prise.piste === 'fr' ? '_fr' : (v >= 2 ? '_v' + v : '');
    return prise.id_phrase + suff + '.wav';
  }

  // Accord vocal (version 1.5) : prise spéciale, id 'ACCORD', piste 'accord'. C'est une donnée PRIVÉE
  // (depuis 1.8, la personne y dit son VRAI prénom et son vrai nom) : elle ne doit JAMAIS aller avec les
  // enregistrements publiés ou partagés.
  var ID_ACCORD = 'ACCORD', PISTE_ACCORD = 'accord', VERSION_ACCORD = 'accord_v2';
  function estAccord(prise) { return !!prise && (prise.piste === PISTE_ACCORD || prise.id_phrase === ID_ACCORD); }

  // items : [{ prise: {...}, donnees: Uint8Array }] (prises dont l'audio existe).
  // Retourne la liste des fichiers du ZIP : audios, et un prises.csv par locuteur (prises actives).
  // Les prises rejetées vont dans _rejetes/<code>/ (la clé unique évite toute collision).
  // Les accords vocaux sont IGNORÉS ici : voir fichiersAccords (dossier à part).
  function fichiersDePrises(items) {
    var fichiers = [], parCode = {};
    items.forEach(function (it) {
      var p = it.prise, nom = nomFichierPrise(p);
      if (estAccord(p)) return;
      if (p.statut === 'active') {
        fichiers.push({ nom: 'enregistrements/' + p.code + '/' + nom, donnees: it.donnees });
        (parCode[p.code] = parCode[p.code] || []).push({ p: p, nom: nom });
      } else {
        fichiers.push({ nom: 'enregistrements/_rejetes/' + p.code + '/' + nom.replace(/\.wav$/, '') + '_' + p.cle + '.wav', donnees: it.donnees });
      }
    });
    Object.keys(parCode).sort().forEach(function (code) {
      var l = parCode[code];
      l.sort(function (a, b) {
        if (a.p.id_phrase !== b.p.id_phrase) return a.p.id_phrase < b.p.id_phrase ? -1 : 1;
        if (varianteDe(a.p) !== varianteDe(b.p)) return varianteDe(a.p) - varianteDe(b.p);
        return a.p.piste < b.p.piste ? -1 : (a.p.piste > b.p.piste ? 1 : 0);
      });
      var lignes = [ligneCsv(['id_phrase', 'variante', 'piste', 'fichier', 'duree_s', 'date'])];
      l.forEach(function (x) {
        lignes.push(ligneCsv([x.p.id_phrase, varianteDe(x.p), x.p.piste === 'fr' ? 'fr' : 'waci', x.nom,
                              typeof x.p.duree === 'number' ? x.p.duree.toFixed(2) : '', x.p.date || '']));
      });
      fichiers.push({ nom: 'enregistrements/' + code + '/prises.csv', donnees: encoderUtf8(lignes.join('\n') + '\n') });
    });
    return fichiers;
  }

  // Dossier PRIVÉ des accords : enregistrements/_accords/<code>.wav (l'accord actif le plus récent),
  // <code>_ancien_<cle>.wav (accords remplacés), accords.csv (code, fichier, date, version) et un avertissement.
  // locs (facultatif) : fiches locuteurs, pour la date et la version du texte. Rien de tout cela ne va dans
  // locuteurs.csv ni prises.csv.
  function fichiersAccords(items, locs) {
    var fichiers = [], lignes = [ligneCsv(['code_locuteur', 'fichier', 'date_accord', 'version_texte'])];
    var parCode = {}, fiche = {};
    (locs || []).forEach(function (l) { fiche[l.code] = l; });
    items.forEach(function (it) { if (estAccord(it.prise)) (parCode[it.prise.code] = parCode[it.prise.code] || []).push(it); });
    Object.keys(parCode).sort().forEach(function (code) {
      var l = parCode[code].sort(function (a, b) { return b.prise.cle - a.prise.cle; });
      var principal = null;
      l.forEach(function (it) { if (!principal && it.prise.statut === 'active') principal = it; });
      l.forEach(function (it) {
        var nom = it === principal ? code + '.wav' : code + '_ancien_' + it.prise.cle + '.wav';
        fichiers.push({ nom: 'enregistrements/_accords/' + nom, donnees: it.donnees });
        if (it === principal) {
          var f = fiche[code] || {};
          lignes.push(ligneCsv([code, nom, f.accord_date || it.prise.date || '', f.accord_version || '']));
        }
      });
    });
    if (!fichiers.length) return [];
    fichiers.push({ nom: 'enregistrements/_accords/accords.csv', donnees: encoderUtf8(lignes.join('\n') + '\n') });
    fichiers.push({ nom: 'enregistrements/_accords/NE_PAS_PUBLIER.txt', donnees: encoderUtf8(
      "DONNEES PRIVEES - NE PAS PUBLIER.\n" +
      "Ces enregistrements d'accord contiennent le VRAI NOM des personnes (dit a voix haute).\n" +
      "Gardez ce dossier chez le responsable du projet ; ne le partagez jamais.\n" +
      "Ne le mettez ni dans la publication ni dans un partage des donnees.\n") });
    return fichiers;
  }

  // Contenu de enregistrements/locuteurs.csv pour l'export : colonnes FIXES, donc jamais de surnom
  // (le surnom est une donnée privée, elle ne va que dans la feuille Google du responsable).
  function csvLocuteurs(locs) {
    var lignes = [ligneCsv(['code_locuteur', 'sexe', 'tranche_age', 'region', 'consentement'])];
    locs.forEach(function (l) { lignes.push(ligneCsv([l.code, l.sexe, l.tranche_age, l.region, l.consentement])); });
    return lignes.join('\n') + '\n';
  }

  var api = {
    SEUILS: SEUILS, encoderWav: encoderWav, versMono: versMono, reechantillonner: reechantillonner,
    analyser: analyser, parserCsv: parserCsv, ligneCsv: ligneCsv, crc32: crc32,
    encoderUtf8: encoderUtf8, creerZip: creerZip,
    csvLocuteurs: csvLocuteurs, fichiersAccords: fichiersAccords, estAccord: estAccord,
    ID_ACCORD: ID_ACCORD, PISTE_ACCORD: PISTE_ACCORD, VERSION_ACCORD: VERSION_ACCORD, varianteDe: varianteDe, nomFichierPrise: nomFichierPrise, fichiersDePrises: fichiersDePrises
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else racine.Outils = api;
})(typeof self !== 'undefined' ? self : this);
