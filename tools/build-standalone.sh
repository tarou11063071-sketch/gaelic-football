#!/bin/sh
# src/ 以下をまとめて、貼り付けるだけで動く1ファイル版 (standalone.html) を作る。
# 遊ぶだけなら不要。src/ を変更したときに開発者が実行する (Node.js が必要)。
set -eu
cd "$(dirname "$0")/.."
bundle=$(mktemp)
trap 'rm -f "$bundle"' EXIT
npx --yes esbuild@0.25.9 src/main.js --bundle --format=esm --charset=utf8 \
  --external:three '--external:three/*' --log-level=warning --outfile="$bundle" --allow-overwrite
python3 - "$bundle" <<'PY'
import sys
html = open('index.html', encoding='utf-8').read()
css = open('styles.css', encoding='utf-8').read()
code = open(sys.argv[1], encoding='utf-8').read().replace('</script', '<\\/script')
for old, new in (
    ('<link rel="stylesheet" href="./styles.css">', f'<style>\n{css}</style>'),
    ('<script type="module" src="./src/main.js"></script>', f'<script type="module">\n{code}</script>'),
):
    assert html.count(old) == 1, old
    html = html.replace(old, new)
open('standalone.html', 'w', encoding='utf-8').write(html)
PY
echo "standalone.html を作成しました"
