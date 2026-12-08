# MONIA - application de collecte

Application web pour enregistrer les phrases en Waci. Elle marche sur PC (Chrome, Edge) et iPhone (Safari).
Version 1.5. Les enregistrements restent TOUJOURS sur l'appareil ; si l'envoi automatique est réglé (voir 7), une copie part aussi vers le Google Drive du responsable. Les sons sont convertis en WAV mono 16 kHz, 16 bits.

> **ATTENTION - DONNÉE PRIVÉE : les enregistrements d'accord (version 1.5).** Chaque personne dit son SURNOM dans
> son enregistrement d'accord. Ces fichiers (`enregistrements/_accords/` dans l'export, fichiers `ACCORD_...wav` dans
> Drive) sont PRIVÉS : **ne pas publier le dossier d'accords**, ne pas le mettre dans la publication des données.

## 1. Essayer sur le PC (le plus simple)

Python doit être installé (vérifier : `python --version`). Dans PowerShell :

```powershell
cd C:\Users\HP\Desktop\MONIA\app_collecte
powershell -ExecutionPolicy Bypass -File .\lancer.ps1
```

Le navigateur s'ouvre sur http://localhost:8000. Autorisez le micro quand il le demande.
Pour arrêter : dans la fenêtre PowerShell, touches Ctrl + C.
Ne double-cliquez pas sur index.html : le micro ne marcherait pas.

## 2. Utiliser sur iPhone

Le micro de Safari exige une adresse HTTPS. Option gratuite : GitHub Pages (je n'ai rien publié).

1. Créer un compte GitHub et un dépôt PUBLIC (ex. `monia-collecte`).
2. Mettre dans ce dépôt le contenu du dossier `app_collecte` (fichiers `index.html`, `app.js`, `outils.js`, `envoi.js`, `config.js`, `style.css`, `sw.js`, dossier `data`).
3. Dans le dépôt : Settings > Pages > Source : branche `main`, dossier `/ (root)` > Save.
4. Ouvrir sur l'iPhone l'adresse `https://VOTRE-NOM.github.io/monia-collecte/` dans Safari.
5. Ouvrir une première fois avec Internet : la page se garde ensuite en mémoire et marche sans connexion.
6. Option : bouton Partager > « Sur l'écran d'accueil ».

Attention : le dépôt public rend visibles les phrases (corpus) mais PAS les enregistrements, qui restent sur l'appareil.

## 3. Mettre à jour les phrases

Après avoir modifié `..\corpus\phrases.csv` :

```powershell
cd C:\Users\HP\Desktop\MONIA\app_collecte
powershell -ExecutionPolicy Bypass -File .\mettre_a_jour_phrases.ps1
```

Puis, si l'application est sur GitHub, remettre le fichier `data/phrases.csv` à jour dans le dépôt.
Les phrases sont repérées par leur numéro (id) : n'en changez pas l'ordre ni les numéros une fois la collecte commencée.

## 4. Utilisation

1. Créer un locuteur (code proposé automatiquement, SURNOM obligatoire, sexe, âge, région), puis passer à l'**écran d'accord** (voir 4 ter). Une fiche créée avant la version 1.3 demande son surnom au prochain lancement ; une fiche créée avant la version 1.5 demande l'accord (rien n'est perdu).
2. Lire la phrase, toucher Enregistrer, la dire en Waci, toucher Arrêter.
3. Réécouter, puis Valider (l'application passe tout de suite à la phrase suivante) ou Recommencer. « Passer » saute la phrase.
4. L'application reprend où vous vous êtes arrêté. « Liste » permet de revenir à une phrase.
5. Si un avertissement apparaît (trop court, silence, son saturé), refaites la prise ou touchez « Valider quand même ».
6. Rien n'est jamais supprimé : une prise remplacée ou recommencée est gardée comme rejetée.

Option (Réglages / Export) : enregistrer aussi la phrase française lue à voix haute (fichiers `_fr.wav`). Désactivée par défaut.

## 4 bis. Plusieurs façons de dire une phrase (version 1.2)

En Waci, une phrase peut souvent se dire de plusieurs façons. Quand on revient (Précédente ou Liste) sur une phrase qui a une prise validée, le bouton discret
« + Autre façon de dire » permet d'enregistrer une variante (Façon 2, 3… jusqu'à 5). Les boutons « Façon 1 », « Façon 2 »…
permettent de passer de l'une à l'autre, de les réécouter ou de les recommencer. Recommencer ne concerne que la façon affichée ;
valider une façon ne touche jamais aux autres. Les prises recommencées sont gardées comme rejetées (jamais supprimées).
Les enregistrements faits avant la version 1.2 sont la « Façon 1 » : rien ne change pour eux. Le compteur de progression
compte les phrases qui ont au moins la Façon 1.

Format d'export des variantes : Façon 1 = `<id>.wav` (comme avant), Façon n = `<id>_v<n>.wav`, et un fichier
`enregistrements/<code>/prises.csv` (colonnes `id_phrase,variante,piste,fichier,duree_s,date`) liste les prises actives.

## 4 ter. L'accord se fait dans l'outil (version 1.5)

Plus besoin de message WhatsApp séparé. Avant d'enregistrer des phrases, chaque personne :

1. lit (ou écoute, bouton « Écouter ce texte ») le texte d'accord en gros caractères (référence : `docs/accord_locuteur.md`, version `accord_v1`) ;
2. coche « J'ai compris et j'accepte » ;
3. enregistre à voix haute, en Waci ou en français : « Je m'appelle [vrai prénom et nom], j'accepte que mes enregistrements soient utilisés pour le projet MONIA » (réécouter et recommencer possibles), puis touche « Valider mon accord ».

Sans la case ET l'enregistrement, il est impossible d'enregistrer des phrases. Les 4 personnes déjà enregistrées voient cet écran
au prochain lancement ; leurs fiches, prises et audios ne sont ni recréés ni modifiés (on ajoute seulement à la fiche :
`accord_version`, `accord_date`, `consentement: oui`).

L'accord vocal est une prise spéciale (`id_phrase` = `ACCORD`, piste `accord`, variante 1) envoyée comme les autres.
**Il n'est jamais mélangé aux enregistrements à publier** : dans l'export il va dans `enregistrements/_accords/<code>.wav`
(avec `accords.csv` et un fichier `NE_PAS_PUBLIER.txt`), jamais dans `locuteurs.csv` ni `prises.csv`.
Les carnets d'entraînement ne retiennent que la piste `waci` : l'accord n'est donc jamais pris pour une donnée d'entraînement.

## 5. Exporter

Réglages / Export > Préparer l'export > Partager (iPhone) ou Télécharger le ZIP (PC).
Le ZIP contient :

- `enregistrements/locuteurs.csv`
- `enregistrements/<code>/<id>.wav` (et `<id>_fr.wav` si l'option est active, `<id>_v2.wav`… pour les autres façons)
- `enregistrements/<code>/prises.csv`
- `enregistrements/_rejetes/<code>/<id>_<numéro>.wav` (`<id>_v2_<numéro>.wav` pour une autre façon)
- `enregistrements/_accords/` : accords vocaux, **PRIVÉ, à ne pas publier** (voir 4 ter)

Pour l'ajouter au projet, extraire le ZIP dans `C:\Users\HP\Desktop\MONIA` (fusionner les dossiers). Si `locuteurs.csv` existe déjà, ne l'écrasez pas : copiez-y seulement les nouvelles lignes.

```powershell
Expand-Archive -Path "$HOME\Downloads\monia_export_AAAAMMJJ-HHMM.zip" -DestinationPath "$HOME\Desktop\MONIA\export_temp"
```

Exportez souvent : sur iPhone, Safari peut effacer les données d'un site peu utilisé.

## 6. Le surnom est PRIVÉ

Le surnom sert seulement à savoir qui est qui. Il est envoyé uniquement dans l'onglet `locuteurs` de la feuille Google
privée `MONIA_suivi`. Il n'est JAMAIS dans `locuteurs.csv`, ni dans les noms de fichiers, ni dans le ZIP d'export
(donc rien de nominatif ne part à la publication).

## 7. Envoi automatique vers Google Drive (version 1.3 ; accord vocal depuis 1.5)

1. Suivre `google_drive\INSTALLATION.md` (une fois, par le responsable) : on obtient une adresse qui finit par `/exec`.
2. La coller dans `config.js` (`url_envoi`). `cle_projet` doit être identique à `CLE_PROJET` dans `google_drive\Code.gs`.
3. Remettre les fichiers à jour là où l'application est publiée (GitHub Pages).

Si `url_envoi` est vide, l'application marche exactement comme avant. Sinon chaque prise (acceptée ou rejetée, y compris
les anciennes) est envoyée une fois, toute seule, au lancement, après chaque validation, au retour d'Internet et toutes
les 60 secondes tant qu'il reste quelque chose. L'écran d'enregistrement affiche « ☁ Tout est envoyé » ou
« ☁ 12 en attente d'envoi (pas d'Internet ?) ». Rien n'est supprimé du téléphone. Le bouton Exporter reste un secours.
Dans Drive, les fichiers sont rangés dans `MONIA_enregistrements/<code>_<4 premiers caractères de l'appareil>/`
(deux personnes ayant le même code ne sont donc jamais mélangées). Le fichier d'accord `ACCORD_v1_...wav` est rangé dans le même dossier : Drive est privé, mais ne le partagez pas. `Code.gs` n'a pas changé en 1.5 : pas besoin de redéployer le script Google.

## 8. Tester le code (facultatif)

```powershell
cd C:\Users\HP\Desktop\MONIA\app_collecte
node tests\test_outils.js .
node tests\test_envoi.js
node tests\test_code_gs.js
```
(`node` doit être installé ; le test crée `sinus.wav` et `test.zip` dans le dossier.)
