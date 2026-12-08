# Installer la réception automatique dans votre Google Drive

À faire UNE SEULE FOIS, sur un ordinateur, avec votre compte Google. Comptez 10 minutes.
But : les enregistrements des personnes arrivent tout seuls dans votre Drive, sans qu'elles fassent quoi que ce soit.

Ce que vous allez obtenir dans votre Drive (créé automatiquement au premier envoi) :
- un dossier `MONIA_enregistrements`, avec un sous-dossier par personne (exemple `LK7P2_559a`) ;
- une feuille `MONIA_suivi` avec deux onglets : `locuteurs` (qui est qui, avec le SURNOM) et `prises` (liste de tous les enregistrements).

**Donnée privée : l'accord vocal.** Chaque personne enregistre dans l'application un court accord où elle dit son VRAI prénom et son vrai nom (depuis la version 1.8 ; avant, son surnom). Ce fichier arrive dans son sous-dossier (nom `ACCORD_v1_...wav`, ligne `ACCORD` / piste `accord` dans l'onglet `prises`). **Ne publiez pas le dossier d'accords** ni ces fichiers, et ne partagez pas le Drive.

**Sécurité (audit du 2026-12-08).** L'adresse `/exec` et la clé de projet sont visibles par tout le monde dans l'application. Le script refuse donc tout fichier qui n'est pas un WAV de l'application, et il limite ce qu'il accepte chaque jour (3 000 enregistrements, 1 Go, 100 nouvelles personnes, réglables en haut de `Code.gs`). Au-delà, les téléphones gardent tout et réessaient plus tard : rien n'est perdu.

Le surnom reste dans cette feuille privée. Il n'est jamais écrit dans les noms de fichiers ni dans les exports destinés à la publication. Ne partagez pas la feuille `MONIA_suivi`.

## Étape 1. Créer le projet

1. Ouvrez votre navigateur et allez sur https://script.google.com
2. Connectez-vous avec votre compte Google si on vous le demande.
3. Cliquez sur le bouton **Nouveau projet** (en haut à gauche).
4. En haut, cliquez sur « Projet sans titre » et remplacez le nom par `MONIA`. Cliquez sur **Renommer**.

## Étape 2. Coller le script

1. Sur votre PC, ouvrez le fichier `C:\Users\HP\Desktop\MONIA\app_collecte\google_drive\Code.gs` avec le Bloc-notes.
2. Touches **Ctrl + A** (tout sélectionner) puis **Ctrl + C** (copier).
3. Revenez dans le navigateur. Au milieu, vous voyez un fichier `Code.gs` avec quelques lignes (`function myFunction() {}`).
4. Cliquez dans ce texte, faites **Ctrl + A** puis **Ctrl + V** : le texte d'origine est remplacé.
5. Cliquez sur l'icône disquette **Enregistrer** (ou Ctrl + S).

Option : vous pouvez changer le mot de passe-filtre `CLE_PROJET` (en haut du script). Si vous le changez, il faut mettre exactement le même dans le fichier `config.js` de l'application (`cle_projet`). Sinon ne touchez à rien.

## Étape 3. Publier

1. En haut à droite, cliquez sur **Déployer**, puis **Nouveau déploiement**.
2. Cliquez sur la petite roue dentée à côté de « Sélectionner le type », puis choisissez **Application Web**.
3. Description : écrivez `MONIA version 1`.
4. **Exécuter en tant que** : choisissez **Moi** (votre adresse).
5. **Qui a accès** : choisissez **Tout le monde**.
6. Cliquez sur **Déployer**.

## Étape 4. Autoriser (Google va vous faire peur, c'est normal)

1. Une fenêtre « Autorisation requise » apparaît : cliquez sur **Autoriser l'accès**.
2. Choisissez votre compte Google.
3. Un écran dit **« Google n'a pas validé cette application »**. C'est normal : le script est le vôtre, Google n'a simplement pas vérifié les scripts personnels. Cliquez sur **Paramètres avancés** (en bas à gauche), puis sur **Accéder à MONIA (non sécurisé)**.
4. Google liste ce que le script pourra faire (Drive et Feuilles de calcul). Cliquez sur **Autoriser** (ou **Continuer**).

## Étape 5. Copier l'adresse

1. Une fenêtre « Déploiement mis à jour » affiche une **URL de l'application Web**.
2. Cliquez sur **Copier**. Elle ressemble à `https://script.google.com/macros/s/xxxxxxxx/exec` et se termine par `/exec`.
3. Gardez-la dans un message à vous-même.

## Étape 6. Tester l'adresse

1. Ouvrez un nouvel onglet du navigateur et collez l'adresse.
2. Vous devez voir : `{"ok":true,"service":"MONIA"}`.
3. Si vous voyez autre chose (une page Google de connexion, une erreur), recommencez l'étape 3 en vérifiant « Exécuter en tant que : Moi » et « Qui a accès : Tout le monde ».

## Étape 7. Envoyer l'adresse

Envoyez l'adresse complète (qui finit par `/exec`) à la personne qui prépare l'application : elle la mettra dans `config.js`. Ne la publiez pas ailleurs.

## Plus tard : modifier le script en gardant la MÊME adresse

Si le script change (nouvelle version de `Code.gs`) :

1. Ouvrez https://script.google.com, ouvrez le projet `MONIA`, collez le nouveau texte (Étape 2) et enregistrez.
2. Cliquez sur **Déployer**, puis **Gérer les déploiements**.
3. Cliquez sur l'icône crayon (**Modifier**) du déploiement existant.
4. Dans « Version », choisissez **Nouvelle version**, puis cliquez sur **Déployer**.

L'adresse ne change pas. Attention : si vous choisissez « Nouveau déploiement » à la place, vous obtenez une NOUVELLE adresse et les téléphones n'enverraient plus au bon endroit.

## Bon à savoir

- Rien n'est jamais supprimé dans votre Drive par ce script.
- Si une personne n'a pas Internet, ses enregistrements restent sur son téléphone et partent dès que la connexion revient.
- La première fois qu'un envoi arrive, le dossier et la feuille sont créés automatiquement. Ne les renommez pas avant d'avoir vu le premier envoi ; ensuite vous pouvez les déplacer (le script retrouve ses fichiers par un numéro interne).
