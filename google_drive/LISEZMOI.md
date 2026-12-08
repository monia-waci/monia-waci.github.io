# MONIA - réception Google Drive

Ce dossier contient `Code.gs`, le script à coller dans Google Apps Script (compte Google du responsable).
Il reçoit les enregistrements envoyés automatiquement par l'application et les range dans Drive.
Aucun secret dans ce fichier. Le surnom des personnes va seulement dans la feuille privée `MONIA_suivi`.

Pas de commande PowerShell ici : suivre `INSTALLATION.md` (clic par clic).
Pour vérifier le script sur le PC (faux services Google, sans Internet) :

```powershell
cd C:\Users\HP\Desktop\MONIA\app_collecte
node tests\test_code_gs.js
```
