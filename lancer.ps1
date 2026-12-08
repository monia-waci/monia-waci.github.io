# Lance MONIA en local et ouvre le navigateur.
Set-Location $PSScriptRoot
Start-Process "http://localhost:8000"
python serveur.py 8000
