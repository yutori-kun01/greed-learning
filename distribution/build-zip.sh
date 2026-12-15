#!/usr/bin/env bash
# Builds the ZIP sold to buyers from the last commit (HEAD).
#
# Only committed files go in (git archive), so .env, node_modules, .git and
# local databases can never leak into it. On top of that the operator's own
# values are swapped for neutral ones, and the build stops if any of them is
# still left in the output.
#
# Usage: bash distribution/build-zip.sh
# Output: distribution/dist/greed-learning-YYYYMMDD.zip

set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/.." && git rev-parse --show-toplevel)"
cd "$repo"

if [ -n "$(git status --porcelain)" ]; then
  echo "注意: コミットしていない変更は ZIP に入りません（最後のコミットから作ります）。" >&2
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
out="$work/greed-learning"
mkdir -p "$out"
git archive HEAD | tar -x -C "$out"

# The tooling for building the ZIP is not part of the product.
rm -rf "$out/distribution"

# Replaces exactly one known string in a file; fails if it is not there, so a
# change elsewhere in the code cannot silently skip a replacement.
replace() {
  local file="$1" from="$2" to="$3"
  if ! grep -qF -- "$from" "$out/$file"; then
    echo "build-zip: '$from' が $file に見つかりません。build-zip.sh を更新してください。" >&2
    exit 1
  fi
  FROM="$from" TO="$to" perl -0pi -e 's/\Q$ENV{FROM}\E/$ENV{TO}/g' "$out/$file"
}

# Each buyer creates their own D1 database; the deploy check prints the right
# id if this placeholder is left in.
current_id="$(sed -n 's/^database_id = "\(.*\)"/\1/p' wrangler.toml)"
replace wrangler.toml "database_id = \"$current_id\"" 'database_id = "ここにD1のDatabase_IDを貼る"'

# Buyers deploy from main only. Repository secrets are used throughout, so the
# deployment environment adds nothing and is left out.
replace .github/workflows/deploy.yml "      # The repository's current default branch. Drop this line once the
      # default branch has been renamed to main.
      - claude/attachment-image-design-tkv2mx
" ''
replace .github/workflows/deploy.yml "    environment: production
" ''

# Neutral brand.
replace src/lib/brand.ts "DEFAULT_SITE_NAME = 'TAIDA MARKETING'" "DEFAULT_SITE_NAME = 'MY LEARNING'"
replace src/app/admin/settings/AdminSettingsForm.tsx 'TAIDA MARKETING <no-reply' 'サイト名 <no-reply'
replace src/app/admin/rewards/RewardManager.tsx 'TAIDA-2026' 'WELCOME-2026'
replace src/app/globals.css 'TAIDA MARKETING — ' ''
cp "$here/assets/logo.png" "$out/public/brand/logo.png"
cp "$here/assets/icon.png" "$out/src/app/icon.png"
cp "$here/assets/apple-icon.png" "$out/src/app/apple-icon.png"
cp "$here/assets/favicon.ico" "$out/src/app/favicon.ico"

# Buyer-facing docs. The setup manual is the same text as the note article.
cp "$here/note/01_設定マニュアル.md" "$out/docs/SETUP_GUIDE.md"
cp "$here/zip-root/docs/AI_ASSIST.md" "$out/docs/AI_ASSIST.md"
cp "$here/zip-root/README_FIRST.txt" "$out/README_FIRST.txt"
cp "$here/zip-root/LICENSE.txt" "$out/LICENSE.txt"

# Nothing of the operator's may remain. Migrations keep historic site names,
# which only rename an existing row and never show on a fresh site.
leaks="$(grep -rniE "taida|yutori|$current_id|claude/attachment" "$out" \
  --exclude-dir=migrations || true)"
if [ -n "$leaks" ]; then
  echo "build-zip: 販売者固有の値が残っています:" >&2
  echo "$leaks" >&2
  exit 1
fi
if grep -q '［販売者名］' "$out/LICENSE.txt"; then
  echo "注意: LICENSE.txt の［　］がまだ埋まっていません（distribution/zip-root/LICENSE.txt を編集してください）。" >&2
fi

mkdir -p "$here/dist"
zip_path="$here/dist/greed-learning-$(date +%Y%m%d).zip"
rm -f "$zip_path"
(cd "$work" && zip -qr -X "$zip_path" greed-learning)
echo "作成しました: $zip_path"
