# 選手モデル置き場

`.glb` ファイルをここに置き、`src/config.js` の `TEAMS.blue.model` / `TEAMS.red.model` の
`url` にパス (例: `./assets/models/player-blue.glb`) を書くと読み込まれます。

- `idle` / `run` という名前のアニメーションクリップがあれば自動で再生・補間します (大文字小文字は区別しません)
- 単位はメートル、足元が原点、正面が +Z のモデルを想定しています。違う場合は `scale` / `yawOffsetDeg` で補正します
- `url` が `null`、または読み込みに失敗した場合は、コードで作った人型で代替します
