# Gaelic Football 3D

ブラウザで動くゲーリックフットボールの3Dゲームです。Three.js と素の ES Modules だけで作っており、
`npm install` やビルドは不要です。

現在は第1段階で、夕方のピッチの上で選手を動かし、ボールを蹴ることができます。

## 実行方法

ES Modules と importmap は `file://` では動かないため、`index.html` のダブルクリックでは起動しません。
リポジトリのフォルダでローカルサーバーを立ててください。

```bash
python3 -m http.server 8000
```

ブラウザで <http://localhost:8000> を開きます。終了は `Ctrl + C` です。

- Windows で `python3` が見つからない場合は `py -m http.server 8000`
- Node.js がある場合は `npx serve` でも動きます
- VS Code の場合は拡張機能 Live Server の「Go Live」でも動きます

初回は Three.js と芝テクスチャを読み込むため、インターネット接続が必要です。

## 操作

| キー | 動作 |
| --- | --- |
| `W` `A` `S` `D` / 矢印キー | 青い選手の移動 (画面の向きが基準) |
| `Space` | ボールの近くで、向いている方向へ山なりに蹴る |
| `R` | ボールを足元に戻す |

URL に `?debug` を付けて開くと、開発者コンソールから `game` で内部の状態を確認できます。

## ファイル構成

```text
index.html               エントリポイント (importmap と main.js の読み込み)
styles.css               Loading 表示と操作説明の見た目
src/main.js              初期化・シーン作成・メインループ
src/config.js            定数 (ピッチ、色、物理、得点ルール値、キー割り当て)
src/scene/pitch.js       芝・白線・ゴールポスト
src/scene/player.js      選手クラス (移動、glb の読み込みとアニメーション)
src/scene/humanoid.js    glb が無いときの代替の人型
src/scene/ball.js        ボールクラス (重力・バウンド・転がり)
src/scene/environment.js 夕方の空・遠景・照明
src/scene/camera.js      追従カメラ
src/scene/textures.js    手続き生成テクスチャと外部テクスチャの読み込み
src/game/score.js        得点管理 (G-PP 形式)
src/game/input.js        キー入力管理
assets/models/           選手の glb モデル置き場
```

### 設計の約束

- 座標は X がピッチの長辺、Z が短辺、Y が上。単位はメートルと秒です。
- 調整用の数値は `src/config.js` に集めます。
- ゲームロジックは `main.js` の `Game.step(dt)` が 1/120 秒の固定刻みで進め、描画 (`Game.render`) とは分けています。
  端末の速さで挙動が変わらないため、AI や通信対戦を足しやすくなります。
- 選手は `player.setMoveIntent(x, z)` で「進みたい向き」だけを受け取ります。
  キー入力・CPU AI・オンラインの相手は、どれも同じ入口から動かします。
- `src/game/` には描画に依存しないルールを、`src/scene/` には見えるものを置きます。

### 選手モデルの差し替え

`.glb` を `assets/models/` に置き、`src/config.js` の `TEAMS.*.model.url` にパスを書きます。
`idle` / `run` クリップがあれば自動で再生します。詳しくは [assets/models/README.md](assets/models/README.md) を参照してください。

### 実際の競技との違い

第1段階では見やすさを優先し、正規の寸法より変えている部分があります。すべて `src/config.js` で変更できます。

| 項目 | このゲーム | 正規の目安 |
| --- | --- | --- |
| ピッチ | 100m x 64m | 130〜145m x 80〜90m |
| ゴール幅 | 11m | 6.5m |
| クロスバーの高さ | 2.6m | 2.5m |

## 開発順序

1. **プロジェクト構成、ピッチ、選手、ボール (現在)**
2. ゴールポスト・ネットとボールの衝突、得点判定 (ゴール 3点、ポイント 1点、2ポイント)、`G-PP` 形式のスコア表示
3. ボールの保持、4歩ルール、ソロ (足で自分に蹴り上げる)、バウンド、ハンドパス
4. 選手同士の接触、タックル、ファウルとフリーキック
5. CPU AI、選手の切り替え、チーム人数の拡張
6. 試合の進行 (前後半、キックアウト、サイドライン)、音、モデルの強化
7. オンライン対戦

## GitHub Pages での公開

1. GitHub でこのリポジトリを開き、**Settings → Pages** に進む
2. **Build and deployment** の **Source** で `Deploy from a branch` を選ぶ
3. **Branch** で `main` と `/ (root)` を選び、**Save** を押す
4. 1〜2分後、`https://tarou11063071-sketch.github.io/gaelic-football/` で公開される

以後は `main` に push するたびに自動で更新されます。

## 使用素材

- [Three.js](https://threejs.org/) r180 (MIT License)。jsDelivr から読み込みます。
  `PCFSoftShadowMap` が r182 で廃止されたため、版を固定しています。
- 芝テクスチャ: [Poly Haven "Leafy Grass"](https://polyhaven.com/a/leafy_grass) (CC0)。
  読み込めない場合は、コードで生成した芝に自動で切り替わります。
