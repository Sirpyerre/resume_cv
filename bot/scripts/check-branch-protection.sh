#!/usr/bin/env bash
# Comprueba (solo lectura) si la rama base esta protegida contra push directo.
# Uso:  bash bot/scripts/check-branch-protection.sh owner/repo [rama]
# Con un token de ADMIN en GITHUB_TOKEN tambien muestra si la proteccion aplica
# a administradores (el token del bot actua como tu usuario). No escribe nada.
set -u
REPO="${1:?Uso: check-branch-protection.sh owner/repo [rama]}"
BRANCH="${2:-master}"
API="https://api.github.com/repos/$REPO"
AUTH=()
[ -n "${GITHUB_TOKEN:-}" ] && AUTH=(-H "Authorization: Bearer $GITHUB_TOKEN")
get() { curl -s "${AUTH[@]}" -H "Accept: application/vnd.github+json" -H "User-Agent: check-branch-protection" "$@"; }

echo "== Rama $BRANCH de $REPO"
protected=$(get "$API/branches/$BRANCH" | python3 -c "import sys,json; print(json.load(sys.stdin).get('protected'))")
echo "protegida: $protected"

echo "== Reglas activas sobre la rama (rulesets):"
get "$API/rules/branches/$BRANCH" | python3 -c "
import sys,json
d=json.load(sys.stdin)
tipos=sorted({r.get('type') for r in d}) if isinstance(d,list) else []
print(', '.join(tipos) if tipos else '(ninguna)')"

if [ -n "${GITHUB_TOKEN:-}" ]; then
  echo "== Proteccion clasica (requiere token admin):"
  get "$API/branches/$BRANCH/protection" | python3 -c "
import sys,json
d=json.load(sys.stdin)
if 'message' in d: print('sin proteccion clasica o sin permiso:', d['message'])
else:
    print('exigir PR antes de fusionar:', 'required_pull_request_reviews' in d)
    print('aplica tambien a administradores:', d.get('enforce_admins',{}).get('enabled'))"
fi

if [ -n "${GITHUB_TOKEN:-}" ]; then
  echo "== Rulesets (excepciones / bypass; requiere token con acceso de admin):"
  for id in $(get "$API/rulesets" | python3 -c "import sys,json; d=json.load(sys.stdin); print(' '.join(str(r['id']) for r in d) if isinstance(d,list) else '')"); do
    get "$API/rulesets/$id" | python3 -c "
import sys,json
d=json.load(sys.stdin)
print('-', d.get('name'), '| enforcement:', d.get('enforcement'))
print('  bypass_actors:', d.get('bypass_actors','(no visible con este token)'))
print('  current_user_can_bypass:', d.get('current_user_can_bypass','(no visible con este token)'))"
  done
fi

echo
echo "Esperado para este bot: protegida=True, regla 'pull_request' y que NO se pueda"
echo "saltar (el token del bot es tu usuario). Sin 'Do not allow bypassing' un push"
echo "directo a $BRANCH seguiria permitido para ti."
