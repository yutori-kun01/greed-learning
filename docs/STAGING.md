# テスト環境（staging）

本番とは別の Worker `greed-learning-staging` に、別の D1（`greed-learning-staging-db`）と R2（`greed-learning-staging-assets`）でデプロイします。本番のデータには触れません。

## 初回だけ：GitHub の設定

Settings → Environments → **New environment** で `staging` を作り、次を登録します（環境の値はリポジトリの値より優先されます）。

| 種類 | 名前 | 内容 |
| --- | --- | --- |
| Variable | `NEXT_PUBLIC_APP_URL` | テスト環境の URL（例 `https://greed-learning-staging.<サブドメイン>.workers.dev`） |
| Secret | `BETTER_AUTH_SECRET` | **本番と別の値**（`openssl rand -base64 32`） |
| Secret | `BOOTSTRAP_ADMIN_EMAIL` | テスト環境の管理者にするアドレス |

`CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` はリポジトリの値をそのまま使います。Stripe・Resend・Google などは、テスト環境で使う場合だけ `staging` 環境に登録してください（登録しなければ本番の値が使われます。Stripe はテストモードのキーを登録するのがおすすめです）。

## デプロイ

`staging` ブランチに push すると、`.github/workflows/deploy-staging.yml` が動きます。

```bash
git push origin HEAD:staging
```

- D1 と R2 は初回に自動で作られます（本番と違い、D1 の ID をファイルに書く必要はありません）
- マイグレーションもテスト環境の D1 に自動で適用されます
- 本番のワークフロー（`deploy.yml`）は `staging` ブランチでは動きません

## tsuzuri-mail のテスト環境とつなぐ

tsuzuri-mail 側のテスト環境（`TsuzuriStaging`、tsuzuri-mail の docs/staging.md）で連携コードを発行し、テスト環境の「サイト設定 → tsuzuri-mail 連携」に貼ります。流れは [TSUZURI_INTEGRATION.md](./TSUZURI_INTEGRATION.md) を参照してください。
