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

# Old site names live on in migration history. A fresh database has no row
# for those renames to touch, so in the ZIP they become no-ops under neutral
# file names, and the never-used column default gets the neutral name. Wrangler
# tracks applied migrations by file name, which a fresh database has none of.
for n in 0010_rebrand_tider 0011_rebrand_taida; do
  [ -f "$out/src/db/migrations/$n.sql" ] || { echo "build-zip: $n.sql が見つかりません。" >&2; exit 1; }
done
rm "$out/src/db/migrations/0010_rebrand_tider.sql" "$out/src/db/migrations/0011_rebrand_taida.sql"
for n in 0010_noop 0011_noop; do
  printf '%s\n' '-- Intentionally empty step (kept so later migration numbers stay in order).' \
    'UPDATE `siteSettings` SET `siteName` = `siteName` WHERE 0;' > "$out/src/db/migrations/$n.sql"
done
replace src/db/migrations/meta/_journal.json '"tag": "0010_rebrand_tider"' '"tag": "0010_noop"'
replace src/db/migrations/meta/_journal.json '"tag": "0011_rebrand_taida"' '"tag": "0011_noop"'
replace src/db/migrations/0002_material_silverclaw.sql "DEFAULT 'N8N MARKETING'" "DEFAULT 'MY LEARNING'"
replace src/db/schema.ts "default('N8N MARKETING')" "default('MY LEARNING')"
for f in "$out"/src/db/migrations/meta/*_snapshot.json; do
  perl -pi -e "s/N8N MARKETING/MY LEARNING/g" "$f"
done

# Buyer-facing docs. The setup manual is the same text as the note article.
cp "$here/note/01_設定マニュアル.md" "$out/docs/SETUP_GUIDE.md"
grep -v '^<!-- image:' "$here/note/02_操作マニュアル.md" > "$out/docs/OPERATION_GUIDE.md"
# MANUAL.html is generated from the Markdown above. The committed copy is
# used, after checking it matches the Markdown (when python3 is available).
if command -v python3 >/dev/null 2>&1; then
  python3 "$here/make-manual.py" "$work/MANUAL.check.html" >/dev/null
  if ! cmp -s "$work/MANUAL.check.html" "$here/manual/MANUAL.html"; then
    echo "build-zip: manual/MANUAL.html がマニュアル（.md）と一致しません。python3 distribution/make-manual.py を実行してコミットしてください。" >&2
    exit 1
  fi
else
  echo "注意: python3 がないため、MANUAL.html が最新かを確認できませんでした。" >&2
fi
cp "$here/manual/MANUAL.html" "$out/MANUAL.html"
cp "$here/zip-root/docs/AI_ASSIST.md" "$out/docs/AI_ASSIST.md"
cp "$here/zip-root/README_FIRST.txt" "$out/README_FIRST.txt"
cp "$here/zip-root/LICENSE.txt" "$out/LICENSE.txt"

# Nothing of the operator's may remain, migrations included.
pattern="taida|tider|n8n marketing|怠惰|yutori|$current_id|claude/attachment"
# MANUAL.html embeds images as base64, which can spell anything by chance;
# its text is checked with the image data taken out.
leaks="$(grep -rnIiE "$pattern" "$out" --exclude=MANUAL.html || true)
$(sed -E 's#data:image/[a-z]+;base64,[A-Za-z0-9+/=]+##g' "$out/MANUAL.html" | grep -niE "$pattern" || true)"
leaks="$(printf '%s' "$leaks" | sed '/^$/d')"
if [ -n "$leaks" ]; then
  echo "build-zip: 販売者固有の値が残っています:" >&2
  echo "$leaks" >&2
  exit 1
fi
if grep -q '［' "$out/LICENSE.txt"; then
  echo "build-zip: LICENSE.txt に［　］が残っています。" >&2
  exit 1
fi

mkdir -p "$here/dist"
zip_path="$here/dist/greed-learning-$(date +%Y%m%d).zip"
rm -f "$zip_path"
(cd "$work" && zip -qr -X "$zip_path" greed-learning)
echo "作成しました: $zip_path"
