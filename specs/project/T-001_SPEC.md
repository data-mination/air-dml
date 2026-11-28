# T-001: リポジトリを data-mination へ移し、公開の手順を PR とリリース経由に直す

| 項目 | 値 |
|---|---|
| チケットID | T-001 |
| Issue | #1 |
| 種別 | chore |
| ドメイン | project |
| 起票日 | 2026-11-28 |

## 背景・目的

- AIR-DML に `Lineage` ブロックを足す予定がある（T-002）。その前に、リポジトリの置き場と公開の手順を整える。
- **AIR-DML は Data-mination Partners が商標を取っている**。リポジトリを個人のアカウント（`hiroaki-handa`）から会社の組織（`data-mination`）へ移す。著作権の表記（`NOTICE`）と `package.json` の `author` は、すでに `Data-mination Partners` になっている。
- これまでの公開の手順は、`main` へ直接送ってからタグを送る形だった。`main` を PR 経由でしか変えないようにし、npm への公開は GitHub のリリースを公開したときに起動する形にする。
- `main` にブランチ保護が無い（2026-11-28 確認）。マージ後に作業ブランチを自動で消す設定も無効。

## やること

### 0. リポジトリを `data-mination/air-dml` へ移す（PR の前に行う外部の操作）

| 順 | 操作 |
|---|---|
| 1 | GitHub で `hiroaki-handa/air-dml` を `data-mination` へ移す（公開のまま）。Issue・PR・タグ・リリースは一緒に移り、古い URL は新しい URL へ転送される |
| 2 | 手元の clone の `origin` を `data-mination/air-dml` に替える |
| 3 | npmjs.com の `air-dml` の Trusted Publisher を、`data-mination/air-dml` の `publish.yml` に直す。直さないと、次の公開（T-002）で GitHub Actions からの公開が失敗する |

### 1. このPRの差分

| パス | 中身 |
|---|---|
| `package.json` | `repository`・`homepage`・`bugs` を `data-mination/air-dml` にする（npm のページに出るのは次の公開から） |
| `README.md` | GitHub へのリンクを `data-mination/air-dml` にする |
| `.github/workflows/publish.yml` | 起動の条件を、タグの送信（`push: tags: v*`）から、リリースの公開（`release: types: [published]`）にする |
| `specs/project/T-001_SPEC.md` | この SPEC |

**コードと npm の版は変えない**（2.2.0 のまま）。npm のパッケージに入るファイルは `files` で `dist`・`README.md`・`LICENSE` に限られている。

### 2. 公開の手順（直した後）

1. 作業ブランチで変更し、PR を出す。
2. 確認を経てマージする（`main` には PR からだけ入る）。
3. `gh release create vX.Y.Z --target main` で、GitHub 上にタグとリリースを作る。
4. リリースの公開で `publish.yml` が起動し、`npm test`・`npm run build`・`npm run test:esm` を通してから、Trusted Publishing（OIDC）で npm に公開する。

### 3. GitHub の設定（外部の操作）

- `main` にブランチ保護を掛ける（PR 必須・管理者にも適用・force-push と削除を禁止）。
- マージ後に作業ブランチを自動で消す設定（`delete_branch_on_merge`）を有効にする。

## 決めたこと（2026-11-28）

| # | 項目 | 決まったこと | 採らなかった案 |
|---|---|---|---|
| 1 | 公開を起動する条件 | **`release: published` に変える**。npm の Trusted Publisher は、リポジトリと workflow のファイル名で照合するので、起動の条件を変えても設定は変えなくてよい見込み（初回の公開で確かめる） | `push: tags` のままにし、`gh release create` が作るタグで起動するのに任せる |
| 2 | リポジトリの置き場 | **`data-mination` へ移す**（会社として商標を取っているため）。手順は上の「0.」 | `hiroaki-handa/air-dml` のまま |
| 3 | 既存の不具合（Area の `database_type`・`[note]`、`Indexes` と Ref の名前が往復で消える） | **T-002 に混ぜず、別のチケットにする** | T-002 と同時に直す |
| 4 | npm の管理者を会社の npm 組織へ移すか | **移さない**。管理者は今のまま | 会社の npm 組織を作って移す |

## 受入条件

- [x] リポジトリが `data-mination/air-dml`（公開）にあり、`hiroaki-handa/air-dml` の URL が新しい URL へ転送される。
- [x] `package.json` と `README.md` に `hiroaki-handa/air-dml` が残っていない。
- [x] `publish.yml` が、リリースの公開でだけ起動する（`on:` が `release: types: [published]` だけ）。公開の前に `npm test`・`npm run build`・`npm run test:esm` を通す流れと、`id-token: write` は変わらない。
- [x] `npm test`・`npm run build`・`npm run test:esm` の結果が `main`（`bd81a16`）と同じ。`npm pack --dry-run` に入るファイルの一覧が `main` と同じ。
- [x] このPRの差分に、上の「1. このPRの差分」の表にないファイルが入っていない。
- [x] `main` にブランチ保護が掛かり、マージ後に作業ブランチが自動で消える。

## 影響範囲

- 破壊的操作: なし。
- 外部への操作: リポジトリの移動（移し戻せる。ただし、移した後に `hiroaki-handa` に同じ名前のリポジトリを作ると、古い URL の転送が切れる）、ブランチ保護と設定（外せる）、npm の Trusted Publisher の設定（npm のパッケージの管理者が行う）。
- npm: このチケットでは公開しない。`publish.yml` の変更が動くかは、次の公開（T-002）で初めて確かめる。そのときに失敗したら、`publish.yml` を直す PR を出し、リリースを作り直す。
- 依存している製品: npm から取り込んでいるので、影響しない。

## 確認の記録

- 2026-11-28 型チェック（`tsc --noEmit`）は終了コード0。
- 2026-11-28 vitest 143件合格・`npm run build` 成功・`npm run test:esm` 成功。どれも `main`（`bd81a16`）と同じ結果。
- 2026-11-28 `npm pack --dry-run` に入るファイル43個の一覧が `main` と同じ。`publish.yml` は YAML として読め、`on` は `release: types: [published]` だけ、`id-token: write` と8つの手順は変わらない。

## メモ・判断の記録

- 2026-11-28 リポジトリを `hiroaki-handa/air-dml` から `data-mination/air-dml` へ移した（公開のまま。古い URL が転送されることを確かめた）。
- 2026-11-28 マージの前に、`main` のブランチ保護（PR 必須・管理者にも適用・強制的な上書きと削除を禁止）と、マージ後に作業ブランチを自動で消す設定を有効にした。
- `package.json` の `repository.url` の直しは、見た目だけのものではない。npm は provenance（来歴証明）を付けて公開するとき、`repository.url` と、実際に公開した GitHub のリポジトリが一致するかを確かめる。移した後に古い URL のまま公開すると、公開が失敗する見込み。
