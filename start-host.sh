#!/bin/sh
set -eu
CDPATH= cd "$(dirname "$0")"
if [ ! -f dist/index.html ] || [ ! -f dist/host.mjs ]; then
  printf '%s\n' 'Missing game files. Extract the entire ZIP before running this script.' >&2
  exit 1
fi
if ! node -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]>22||(v[0]===22&&v[1]>=18)?0:1)" >/dev/null 2>&1; then
  printf '%s\n' 'Install Node.js 22.18 or newer from https://nodejs.org/en/download and reopen your terminal.' >&2
  exit 1
fi
mode=${1:-}
if [ -z "$mode" ]; then
  printf '%s\n' 'Tank Trouble' '[1] This computer only' '[2] Other devices on the same local network' '[3] Public HTTPS proxy (TCP 4173)'
  printf 'Choose [1/2/3]: '
  IFS= read -r mode || exit 1
fi
case "$mode" in
  1|--local) exec node dist/host.mjs ;;
  2|--lan) exec node dist/host.mjs --lan ;;
  3|--proxy) exec node dist/host.mjs --proxy ;;
  *) printf 'Usage: sh start-host.sh [--local|--lan|--proxy]\n' >&2; exit 2 ;;
esac
