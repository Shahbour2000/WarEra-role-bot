# Running WarEra Probe v3 (Windows 11 PowerShell, Node 24)
Read-only, anonymous, no npm packages, no API key. Takes ≈6–8 minutes (800 ms between requests). It stops by itself at the first HTTP 429.

## 1. Run (from the folder that contains probe-warera-v3.mjs)
```powershell
cd D:\WarEra-API-Probe\scripts
node probe-warera-v3.mjs
```
Output goes to `probe-output-v3\<timestamp>\` (REPORT.md, analysis.json, requests.jsonl, fixtures\, datasets\).
Options: `--delay 1200` (slower), `--max-requests 600`, `--phases companies,citizens` (subset), `--citizen-max-pages 40`, `--no-docs`.

## 2. Second damage snapshot (R7) — run at least 1 hour after step 1
```powershell
$prev = (Get-ChildItem .\probe-output-v3 | Sort-Object Name | Select-Object -Last 1).FullName
node probe-warera-v3.mjs --compare-snapshot $prev --out .\probe-output-v3\damage-compare
```

## 3. ZIP everything to send back
```powershell
Compress-Archive -Path .\probe-output-v3\* -DestinationPath .\warera-probe-v3-results.zip -Force
```
If the run stops early (429, network, Ctrl+C) zip the folder anyway: the report is written on every exit.
