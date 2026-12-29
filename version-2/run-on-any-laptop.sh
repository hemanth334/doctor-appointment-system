#!/bin/sh
# Mac and Linux: sh run-on-any-laptop.sh
cd "$(dirname "$0")" || exit 1
ok() { command -v node >/dev/null 2>&1 && node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"; }
if ! ok && command -v brew >/dev/null 2>&1; then
  echo "  Installing Node.js with Homebrew..."
  brew install node
fi
if ! ok; then
  echo "  Install Node.js 22 or newer from https://nodejs.org, then run this again."
  exit 1
fi
exec node scripts/launch.js "$@"
