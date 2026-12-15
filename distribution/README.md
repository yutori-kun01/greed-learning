# 販売用ZIPの作り方（販売者向け）

このフォルダは、note で販売するZIPと、note 有料部分に載せるマニュアルの元データです。ZIPには含まれません。

## 中身

- `note/01_設定マニュアル.md` …note 有料部分に貼る設定マニュアル（ZIP内の `docs/SETUP_GUIDE.md` にも同じものが入ります）
- `note/02_操作マニュアル.md` …note 有料部分に貼る操作マニュアル
- `zip-root/` …ZIPにだけ入れるファイル（はじめに・利用条件・AI向け手順）
- `assets/` …販売用の中立的なロゴ・アイコン（あなたのロゴの代わりに入ります）
- `build-zip.sh` …ZIPを作るスクリプト

## ZIPを作る

1. 変更をコミットする（ZIPは最後のコミットから作られます）
2. 次を実行する

```bash
bash distribution/build-zip.sh
```

`distribution/dist/greed-learning-日付.zip` ができます（Git には入りません）。

## スクリプトが自動でやること

- `.env`・`node_modules`・`.git`（コミット履歴やメールアドレス）を含めない
- `wrangler.toml` のデータベースIDを「ここにD1のDatabase_IDを貼る」に置き換える
- 自動デプロイを `main` ブランチだけにする
- サイト名の初期値を `MY LEARNING` にし、ロゴ・アイコンを中立的なものに差し替える
- あなた固有の値（ブランド名・データベースID 等）が残っていたら、エラーで止まる

## note に貼るときの注意

- note のエディタは表に対応していないため、マニュアルは見出し・箇条書き・コードブロックだけで書いています。
- コードブロック（```で囲んだ部分）は、note のコードブロック機能で貼ってください。
- `xxxx` はあなたの環境ではなく、購入者それぞれのサブドメインを表す記号です。そのままで構いません。

## マニュアル（MANUAL.html / WordPress 用）

- `note/01_設定マニュアル.md`・`note/02_操作マニュアル.md`・`zip-root/docs/AI_ASSIST.md` が原稿です。
- 原稿を直したら `python3 distribution/make-manual.py` を実行してコミットします。次の2つが作り直されます。
  - `manual/MANUAL.html` …ZIPに入る、ダブルクリックで開くマニュアル
  - `manual/MANUAL_wordpress.html` …WordPress（SWELL の LP など）の「カスタムHTML」ブロックに貼るマニュアル（ZIPには入りません）
- WordPress に貼るときは、ファイルの中身（1行）を**すべて**コピーして、カスタムHTMLブロック1つに貼り付けます。中身は iframe なので、テーマのCSSはマニュアルに届きません。高さは自動で合わせます。
