# turbowarp-plus-editor-actor-state

[English](README.md)

TurboWarp Plus Editor で、スプライト（アクター）の状態を文書に書き出し（シリアライズ）、その文書を同じスプライトや互換性のある別のスプライトに適用（デシリアライズ）するパッケージです。紙芝居アプリの台本が「作品フォルダの YAML ファイル」と「それと等価なブロック」の2つの形を持つのと同じく、状態の文書も2つの形を持ちます。

- **YAML ファイル**：`actor-states/<名前>.yml`。作品（SB3）の中の拡張機能の保存領域に入るので、プレイヤーでも読めます。
- **名前付きのハット**：`アクターの状態 [名前]` のハットの下に、`x座標 [ ]`・`コスチューム [ ]`・`変数 [ ] = [ ]` などの項目のブロックを並べたものです。ハットは実行されません。

どちらの形も、同じ JSON Schema（`schema/actor-state.schema.json`）で検査します。

## 文書

```yaml
# yaml-language-server: $schema=https://kubohiroya.github.io/turbowarp-plus/schemas/actor-state/v1.json
kind: actor-state
version: 1
name: start
from: Cat          # 書き出したスプライト（ハットには入りません）
x: 70
"y": 80
direction: 90
size: 100
visible: true
draggable: false
rotationStyle: all around
costume: b
volume: 100
variables:
  speed: 3
lists:
  items: [p, q]
```

- 1つの文書が持つのは、1つのアクターの状態です。書かなかった値は、適用しても変わりません。
- 変数とリストは、そのスプライト自身のもの（「このスプライトのみ」）だけです。すべてのスプライト用の変数は、アクターの状態に入れません。
- YAML 1.1 では `y` が真偽値と読まれるため、書き出すときはキーを `"y"` と引用符で囲みます。

## ブロック

| ブロック | 働き |
|---|---|
| `[スプライト] の状態を [ファイル/ハット] [名前] に保存する` | 実行した時点の状態で、文書を上書きします。パレットでクリックしても、スクリプトの中で実行しても動きます。ハットがなければ、そのスプライトのスクリプトの下に作ります。 |
| `[ファイル/ハット] [名前] の状態を [スプライト] に適用する` | 文書を読み、検査して適用します。どこか1つでも合わなければ、何も変えません。 |
| `[ファイル/ハット] [名前] がある` | その文書があって、読めるか。 |
| `最後の状態の操作に成功した`・`最後の状態の操作に失敗した理由` | 直前の保存・適用の結果。 |
| `アクターの状態 [名前]` と項目のブロック | 文書をブロックで書いたもの。 |

スプライトが文書と**互換性がある**とは、文書が名前で指すコスチューム・自分の変数・自分のリストを、そのスプライトが持っていることです。分身は、元のスプライトのハットに保存し、自分自身に適用できます。

例えば、紙芝居のように初期データがあればそれで始めるには、次のように書きます。

```
緑の旗が押されたとき
もし <[ファイル] [start] がある> なら
  [ファイル] [start] の状態を [自分自身] に適用する
```

## 使い方

```ts
import {registerActorStateExtension} from '@kubohiroya/turbowarp-plus-editor-actor-state';

const api = registerActorStateExtension(vm, {locale: 'ja'});
vm.extensionManager.loadExtensionIdSync('twplusactorstate');
```

言語が切り替わるエディターでは、ワークスペースにつなぐたびに `attachActorStateExtension(vm, {getLocale})` を呼びます。VM ごとに一度だけ拡張機能を登録してパレットへ読み込み、読み込み済みならブロックを作り直します。登録を繰り返しても、選択肢が置き換わるだけです。

`files` を渡すと、YAML ファイルの置き場所を変えられます（例：開いている作品フォルダへも書く）。既定は作品の中です。`listStateFiles(runtime)` は、作品フォルダへ書き出すホストのために、作品が持つファイルを返します。

## 作品フォルダ

作品フォルダでは、文書は `actor-states/<名前>.yml` のファイルになります。展開と build は sb3-toolchain が、開く・保存・外部変更の検知は `turbowarp-plus-editor-project-folder` が行います。作品の保存領域ではファイルをパスの順に並べるので、作品フォルダを経ても SB3 の中身は変わりません。

## まだ決めていないこと

- ハットの保存は、Blockly の Undo に入りません。
- 重なり順は、まだ状態に含めていません。

## ライセンス

MPL-2.0
