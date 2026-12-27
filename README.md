# Gaelic Football

ブラウザで動くゲーリックフットボールのゲームです。外部ライブラリも画像・音声ファイルも使わず、
芝・観客・選手・効果音をすべてコードで生成します。`npm install` やビルドは不要です。

| ファイル | 内容 |
| --- | --- |
| `index.html` | 現在のゲーム。Phase 2 (選手操作) まで実装 |
| `gaelic-football.html` | Phase 1 を 1 ファイルにまとめた版 (マウスでのキックテストのみ) |
| `index-three.html` | 以前の Three.js 版。説明は最後の章 |

## 実行方法

`index.html` をブラウザで開くだけで動きます。WebGL2 に対応したブラウザが必要です。

## 操作

右上のパネルで「選手操作」と「マウステスト（Phase 1）」をいつでも切り替えられます。

| キー | 動作 |
| --- | --- |
| `W` `A` `S` `D` / 矢印 | 移動。向きはピッチの軸にそろう (`D` = 右ゴール側、`W` = 奥) |
| `Shift` | ダッシュ (スタミナを消費) |
| `E` / `Q` | ソロ / バウンス。4歩以内にどちらかが必要。バウンスは続けて使えない |
| `J` | ハンドパス。正面 35 度以内の味方へ補正が掛かる |
| `K` 長押し | 低いキック。離すと蹴る |
| `Space` 長押し | ハイシュート。離すと蹴る。長押し中の方向キーは照準の微調整 |
| `L` | タックル (ボールを持っていないとき) |
| `C` / `Tab` | ボールに最も近い選手へ切り替え |
| `R` / `Esc` | 最初の配置へ戻す / チャージの取り消し |

## ファイル構成

```text
index.html                    画面の部品とスクリプトの読み込み順
css/style.css                 HUD・パネル・通知の見た目
js/config.js                  定数 (ピッチ、物理、選手、アクション、キー割り当て、チーム)
js/main.js                    起動
js/utils/math.js              数学ヘルパー
js/engine/GameEngine.js       更新と描画の順番、選手とボールの連携、モード切替
js/engine/BallPhysics.js      3D のボール物理
js/engine/Camera.js           ブロードキャスト・選手追従・全体ビュー
js/engine/WeatherSystem.js    風・雨・霧
js/engine/ScoreJudge.js       得点判定と、結果・反則の表示文
js/entities/Player.js         選手の移動・スタミナ・保持・アクション
js/entities/Goal.js           ゴールとネット
js/entities/Umpire.js         アンパイアとコーナーフラッグ
js/graphics/                  描画 (芝とスタジアム、選手、ボール、パーティクル、照明)
js/input/InputManager.js      キーボード
js/input/KickController.js    マウステストのドラッグ操作
js/audio/SoundManager.js      Web Audio API による効果音の合成
js/ui/UIPanel.js              得点・パネル・通知・キーガイド
```

### 設計の約束

- 座標は x がピッチの長辺、y が短辺 (奥が +)、z が高さ。単位はメートルと秒です。
- 調整用の数値は `js/config.js` に集めます。
- 物理と選手は 1/240 秒の固定刻みで進むので、端末の速さで挙動が変わりません。
- `Player` は描画・音・入力機器を知りません。`intent` (進みたい向き) と `startSolo()` などのメソッドで動かし、
  起きたことは `onEvent` で受け取ります。CPU AI も同じ入口から動かせます。
- 反則は `GameEngine.onFoul(foul)` に集まります。`game.foulHandler = foul => { ... }` を設定すると、
  `{ type, player, x, y, time }` を受け取れます。フリーキックの処理はここに接続します。
- ファイルは import を使わない通常のスクリプトです。追加したら `index.html` の読み込み順にも加えてください。

## 開発の段階

1. ピッチ、ゴール、ボール物理、天候 (完了)
2. 選手の描画と操作、ソロとバウンス、パスとシュート、タックル、効果音 (完了)
3. 反則の判定とフリーキック、CPU AI、試合の進行

---

## Three.js 版 (index-three.html)

以前に作った別実装です。`index-three.html`、`styles.css`、`src/`、`assets/` だけを使います。

### 実行方法

ES Modules と importmap は `file://` では動かないため、`index-three.html` のダブルクリックでは起動しません。
リポジトリのフォルダでローカルサーバーを立ててください。

```bash
python3 -m http.server 8000
```

ブラウザで <http://localhost:8000/index-three.html> を開きます。終了は `Ctrl + C` です。

- Windows で `python3` が見つからない場合は `py -m http.server 8000`
- Node.js がある場合は `npx serve` でも動きます
- VS Code の場合は拡張機能 Live Server の「Go Live」でも動きます

初回は Three.js と芝テクスチャを読み込むため、インターネット接続が必要です。

### 操作

| キー | 動作 |
| --- | --- |
| `W` `A` `S` `D` / 矢印キー | 青い選手の移動 (画面の向きが基準) |
| `Space` | ボールの近くで、向いている方向へ山なりに蹴る |
| `R` | ボールを足元に戻す |

URL に `?debug` を付けて開くと、開発者コンソールから `game` で内部の状態を確認できます。

### ファイル構成

```text
index-three.html         エントリポイント (importmap と main.js の読み込み)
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

#### 設計の約束

- 座標は X がピッチの長辺、Z が短辺、Y が上。単位はメートルと秒です。
- 調整用の数値は `src/config.js` に集めます。
- ゲームロジックは `main.js` の `Game.step(dt)` が 1/120 秒の固定刻みで進め、描画 (`Game.render`) とは分けています。
  端末の速さで挙動が変わらないため、AI や通信対戦を足しやすくなります。
- 選手は `player.setMoveIntent(x, z)` で「進みたい向き」だけを受け取ります。
  キー入力・CPU AI・オンラインの相手は、どれも同じ入口から動かします。
- `src/game/` には描画に依存しないルールを、`src/scene/` には見えるものを置きます。

#### 選手モデルの差し替え

`.glb` を `assets/models/` に置き、`src/config.js` の `TEAMS.*.model.url` にパスを書きます。
`idle` / `run` クリップがあれば自動で再生します。詳しくは [assets/models/README.md](assets/models/README.md) を参照してください。

#### 実際の競技との違い

第1段階では見やすさを優先し、正規の寸法より変えている部分があります。すべて `src/config.js` で変更できます。

| 項目 | このゲーム | 正規の目安 |
| --- | --- | --- |
| ピッチ | 100m x 64m | 130〜145m x 80〜90m |
| ゴール幅 | 11m | 6.5m |
| クロスバーの高さ | 2.6m | 2.5m |

### 開発順序

1. **プロジェクト構成、ピッチ、選手、ボール (現在)**
2. ゴールポスト・ネットとボールの衝突、得点判定 (ゴール 3点、ポイント 1点、2ポイント)、`G-PP` 形式のスコア表示
3. ボールの保持、4歩ルール、ソロ (足で自分に蹴り上げる)、バウンド、ハンドパス
4. 選手同士の接触、タックル、ファウルとフリーキック
5. CPU AI、選手の切り替え、チーム人数の拡張
6. 試合の進行 (前後半、キックアウト、サイドライン)、音、モデルの強化
7. オンライン対戦

### GitHub Pages での公開

1. GitHub でこのリポジトリを開き、**Settings → Pages** に進む
2. **Build and deployment** の **Source** で `Deploy from a branch` を選ぶ
3. **Branch** で `main` と `/ (root)` を選び、**Save** を押す
4. 1〜2分後、`https://tarou11063071-sketch.github.io/gaelic-football/` で公開される (Three.js 版は末尾に `index-three.html` を付ける)

以後は `main` に push するたびに自動で更新されます。

### 使用素材

- [Three.js](https://threejs.org/) r180 (MIT License)。jsDelivr から読み込みます。
  `PCFSoftShadowMap` が r182 で廃止されたため、版を固定しています。
- 芝テクスチャ: [Poly Haven "Leafy Grass"](https://polyhaven.com/a/leafy_grass) (CC0)。
  読み込めない場合は、コードで生成した芝に自動で切り替わります。
