#!/usr/bin/env bash
# Prepare a private candidate only. Never changes the live document root.
set -Eeuo pipefail
umask 027

[[ $(id -un) == coinrex ]] || { echo 'Run as coinrex.' >&2; exit 1; }
repo=/home/coinrex/coinrex-platform
base=/home/coinrex/releases
ref=${1:?Usage: prepare-release.sh <approved-full-commit-sha>}
private_worktree=${2:-}
[[ -z $private_worktree || $private_worktree == --private-working-tree ]] || exit 1
[[ $ref =~ ^[0-9a-f]{40}$ ]] || { echo 'A full approved commit SHA is required.' >&2; exit 1; }
cd "$repo"
if [[ -n $(git status --porcelain) && $private_worktree != --private-working-tree ]]; then
  echo 'Working tree has changes; use an approved commit or the explicitly authorized private snapshot mode.' >&2; exit 1
fi
if [[ $private_worktree == --private-working-tree ]]; then
  [[ $(git rev-parse HEAD) == "$ref" ]]
  [[ -z $(git ls-files --deleted) ]] || { echo 'Deleted source requires separate review.' >&2; exit 1; }
fi
[[ $(git rev-parse "$ref^{commit}") == "$ref" ]]
git merge-base --is-ancestor "$ref" refs/remotes/origin/main
export NVM_DIR="$HOME/.nvm"
# shellcheck source=/dev/null
source "$NVM_DIR/nvm.sh"
[[ $(node --version) == v22.24.0 ]]
mkdir -p "$base"
[[ $(realpath "$base") == /home/coinrex/releases ]]
release="$base/$(date -u +%Y%m%dT%H%M%SZ)-${ref:0:12}"
mkdir "$release"
touch "$release/.incomplete"
mkdir "$release/app" "$release/web"
git archive "$ref" | tar -x -C "$release/app"
if [[ $private_worktree == --private-working-tree ]]; then
  while IFS= read -r -d '' file; do
    case "$file" in
      composer.lock|package-lock.json|package.json|realtime/server.js|rexlink-service/config.js|rexlink-service/db.js|rexlink-service/server.js|includes/functions/*.php|api/rex-signer/_bootstrap.php|api/rex-signer/auth/_bootstrap.php|api/postbacks/bitcotasks.php) ;;
      *) echo "Unreviewed working change: $file" >&2; exit 1 ;;
    esac
    cp --parents -- "$file" "$release/app/"
  done < <(git ls-files --modified -z)
  for file in rexlink-service/lib/schema-check.js rexlink-service/lib/disabled-claims.js test/rexlink-production-schema.test.js; do
    cp --parents -- "$file" "$release/app/"
  done
  git diff --binary > "$release/SOURCE_PATCH"
  printf 'PRIVATE WORKING SNAPSHOT; NO PUBLIC ACTIVATION\n' > "$release/PRIVATE_ONLY"
fi
cd "$release/app"
[[ ! -e .env && ! -e .env.local ]] || { echo 'Tracked environment files are prohibited.' >&2; exit 1; }
node scripts/release-audit.cjs --tree
composer validate --strict --no-interaction
composer install --no-dev --no-scripts --prefer-dist --optimize-autoloader --no-interaction
composer check-platform-reqs --no-dev
composer audit --no-dev --no-interaction
npm ci --omit=dev --ignore-scripts
npm audit --omit=dev
npm run realtime:check
npm run rexlink:check
npm run rexlink:test
node --test test/rexlink-production-schema.test.js
php8.4 tests/seo-validation.php
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s tests -p 'test_release_*.py'
find . -path ./vendor -prune -o -path ./node_modules -prune -o -type f -name '*.php' -print0 |
  xargs -0 -r -n 1 php8.4 -l > "$release/php-lint.log"

# Only these reviewed entry points and public trees are reachable from web/.
# PHP resolves symlinks to app/, so existing __DIR__ includes remain valid.
for file in index.php auth.php wallet.php robots.php sitemap.php roadmap.php browserconfig.xml manifest.json robots.txt; do
  [[ ! -f $file ]] || ln -s "../app/$file" "$release/web/$file"
done
for dir in admin api assets auth devhub public wallet; do
  [[ ! -d $dir ]] || ln -s "../app/$dir" "$release/web/$dir"
done
printf '%s\n' "$ref" > "$release/COMMIT"
sha256sum composer.json composer.lock package.json package-lock.json > "$release/DEPENDENCY_SHA256"
find . -type f -print0 |
  sort -z | xargs -0 -r sha256sum > "$release/SOURCE_SHA256"
find . -type l -printf '%p -> %l\n' | sort > "$release/SOURCE_LINKS"
mkdir -p "$HOME/.local/state/coinrex-migration/phase3"
printf '%s\n' "$release" > "$HOME/.local/state/coinrex-migration/phase3/release-path.next"
mv "$HOME/.local/state/coinrex-migration/phase3/release-path.next" "$HOME/.local/state/coinrex-migration/phase3/release-path"
mv "$release/.incomplete" "$release/.prepared"
printf 'Private candidate prepared: %s\n' "$release"
printf 'Shared environment/uploads are not attached. No live paths were changed.\n'
