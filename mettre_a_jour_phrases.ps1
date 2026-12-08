# Copie corpus\phrases.csv vers app_collecte\data\phrases.csv
Copy-Item -Path "$PSScriptRoot\..\corpus\phrases.csv" -Destination "$PSScriptRoot\data\phrases.csv" -Force
Write-Host "Phrases mises a jour : $((Get-Content "$PSScriptRoot\data\phrases.csv").Count - 1) phrases."
