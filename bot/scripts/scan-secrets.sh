#!/usr/bin/env bash
# Busca patrones de credenciales en el repo (versionado + sin ignorar) y en dist/.
# Sale con codigo 1 si encuentra alguno.
set -u
cd "$(git rev-parse --show-toplevel)"
PATTERNS='[0-9]{8,10}:[A-Za-z0-9_-]{35}|ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----'
found=0
files=$(git ls-files -co --exclude-standard | grep -v -E '(^|/)(package-lock\.json|.*\.test\.(ts|mjs))$')
if [ -n "$files" ]; then
  echo "$files" | tr '\n' '\0' | xargs -0 grep -nE "$PATTERNS" 2>/dev/null && found=1
fi
if [ -d dist ]; then
  grep -rnE "$PATTERNS" dist 2>/dev/null && found=1
fi
if [ "$found" -eq 1 ]; then echo "POSIBLE SECRETO ENCONTRADO"; exit 1; fi
echo "Sin patrones de secretos en el repo ni en dist/"
