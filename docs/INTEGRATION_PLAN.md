# 統合計画：greed-learning × schoone × kijii × tsuzuri-mail

greed-learning をベースに、次の3つを取り込むための計画書。

- **schoone**：UIのデザインパターンと、greed-learning にない機能
- **kijii**：記事販売まわり（決済・注文・読者登録）の管理
- **tsuzuri-mail**：将来、タグ・シナリオ・登録フォームを tsuzuri 側から管理する連携

調査時点のコミット：greed-learning `1a96b34` / schoone `8945b24` / kijii `ff887bc`（0.8.25）/ tsuzuri-mail `7557e22`

---

## 0. 前提（各リポジトリの技術スタック）

| | 技術 | 備考 |
|---|---|---|
| greed-learning | Next.js 16 / Drizzle + Cloudflare D1 / Better Auth / Stripe / R2 | **ベース**。CSS変数（ネイビー×ゴールド）による独自UI |
| schoone | Next.js / Prisma + Supabase(Postgres) / shadcn/ui（Radix） | ORM・認証・DB が異なるため**コードの直接移植は不可**。仕様とUIパターンを移植する |
| kijii | WordPress プラグイン（PHP 8.1） | 言語が異なるため**設計・状態遷移を参考に TypeScript で再実装** |
| tsuzuri-mail | Hono / PostgreSQL / Amazon SES、管理画面 `/admin` | 現状、**外部から呼べる API はない**（公開フォーム `/f/:slug` と管理画面のみ）。連携には tsuzuri 側に API 追加が必要 |

---

## 1. schoone にあって greed-learning にない機能

「競合しない」＝ greed-learning の既存機能や tsuzuri の役割と重ならないものを採用。

| schoone の機能 | greed-learning の現状 | 判定 | 理由 |
|---|---|---|---|
| 小テスト（Quiz / 設問 / 受験履歴） | なし | ✅ 採用 | レッスン後の理解度チェック。既存のポイント（`pointEvents`）に「合格」を追加できる |
| コミュニティ（投稿・返信、講座別） | なし | ✅ 採用 | 講座単位のアクセス制御（`access.ts`）を流用 |
| 受講生ポートフォリオ（実績登録） | なし | ✅ 採用 | |
| 課題提出（WorkAssignment / Submission） | なし | ✅ 採用 | 講師のフィードバック付き |
| 個別メッセージ（講師⇔受講生） | `support` ページのみ | ✅ 採用 | support を置き換えず、併存させる |
| 通知（サイト内） | なし | ✅ 採用 | 上記機能の新着通知の受け皿 |
| 受講生向け配布資料 | `courseResources` あり | ⛔ 不要 | 既存機能で充足 |
| 招待（講座招待URL・招待コード） | `signupPass`（共通コード）のみ | ✅ 採用（拡張） | 既存の共通コードは残し、講座単位の招待を追加 |
| LP記事 | `blogPosts` あり | ⛔ 統合 | 記事に「LPテンプレート」表示モードを足す形で対応（別テーブルにしない） |
| 受講生ブログ（UGC） | なし | △ 後回し | SEO目的。スパム対策・承認フローの設計が要る |
| メルマガ・ステップメール（Email / Sequence） | なし | ⛔ **tsuzuri に任せる** | tsuzuri の役割と重複するため実装しない |
| 個別セッション予約（Jicoo） | なし | △ 後回し | 外部APIキー前提 |
| Discord ロール連携 / LINE | なし | △ 後回し | |
| アフィリエイト | なし | → kijii 側の設計で実装（§3） | |
| マルチテナント（ctrl-tower / Tenant / PlanUsage） | 単一テナント（1デプロイ1運営者） | ⛔ 不採用 | greed-learning の配布方針（利用者ごとにデプロイ）と衝突 |

## 2. schoone のデザインパターン

greed-learning の配色（ネイビー×ゴールド、ライト/ダーク）は**維持**し、schoone の「部品の作り方」だけ持ち込む。shadcn/ui や Radix は依存に入れず、既存の CSS 変数で描く（バンドルを増やさない・ブランドを崩さない）。

| パターン | schoone の該当 | 取り込み方 |
|---|---|---|
| オンボーディングチェックリスト | `components/learner/onboarding-checklist.tsx` | 会員ダッシュボードに。完了判定は localStorage でなく **DB の実データ**（プロフィール・受講開始など）から判定 |
| 空状態（Empty） | `components/ui/empty.tsx` | 一覧ページの「まだありません」を統一 |
| スケルトン | `skeleton.tsx` | `loading.tsx` で使用 |
| トースト（sonner） | `sonner.tsx` | 既存の `RewardToast` と同じ仕組みに寄せる |
| タブ・ダイアログ・バッジ・プログレス | `tabs` `dialog` `badge` `progress` | 共通コンポーネント化（`src/components/ui/`） |
| SNS埋め込み・共有ボタン | `sns-embed.tsx` `sns-share-buttons.tsx` | 既存 `XShareLink` を拡張 |
| 管理画面のサイドバー＋ダッシュボードカード | `admin-sidebar.tsx` `admin-dashboard.tsx` | 管理画面の情報設計の参考 |

## 3. 記事販売（kijii を参考）

greed-learning の現状：`blogPosts.status = PAID` と `price`、`purchases`（決済完了時に1行）、`createCheckoutSession`。**返金処理・注文状態・売上管理はない。**

kijii から取り込む設計（TypeScript で再実装）：

| kijii の仕組み | 内容 | greed-learning での実装 |
|---|---|---|
| 注文テーブルと状態遷移 | `pending → paid / failed / uncertain / refunded` | `orders` テーブル新設。既存 `purchases` は「閲覧権」として残し、`orders` から付与する |
| 決済前に注文を保存 | Checkout 作成前に注文行を作り、Stripe の結果が不明（タイムアウト等）なら `uncertain` | 同様。Idempotency-Key に注文トークンを使用 |
| 決済照合（Checkout Recovery） | 未確定の注文を定期的に Stripe へ問い合わせて確定 | Cloudflare Cron Triggers で実装 |
| 返金 | `charge.refunded` で閲覧権を取り消し、売上から控除 | Webhook に追加。管理画面から返金も可能に |
| セール価格・期限 | `sale_price` / `sale_until` | 記事の販売設定に追加 |
| 段階価格 | N件売れるごとに値上げ（`step_every` / `step_amount`） | 同上 |
| 閲覧期限 | 購入から N 日で閲覧終了（`access_days`） | `purchases.expiresAt` |
| セット販売 | 複数記事をまとめて販売（`bundle_items`） | `orderItems` で複数記事の閲覧権を付与 |
| プロモーションコード | `allow_promotion_codes` | Stripe 側のコードをそのまま利用 |
| 購入者のメール確認必須 | 購入前に確認済みアカウントを要求 | Better Auth のメール確認を購入の条件に |
| 売上ダッシュボード | 期間別の購入数・返金控除後売上 | 管理画面 `/admin/sales` |
| 購入確認メール | 記事名・URL入り | 既存 `lib/email.ts` を利用 |
| アフィリエイト | 紹介リンク・報酬率・Stripe Connect 分配 | 後のフェーズ（Connect の審査・税務が絡むため） |
| 月額記事購読 | kijii 側でも新規受付停止中 | 既存のプラン課金（`plans`）で代替し、実装しない |

## 4. tsuzuri-mail 連携（ゆくゆく）

tsuzuri には現在、外部向け API がない。双方に追加が必要。

**tsuzuri 側に追加するもの（別リポジトリの作業）**
- 認証付きの読者 API：読者の登録・タグ付け・タグ外し・シナリオ開始
- タグ・シナリオ・フォーム一覧の取得 API
- 署名付き Webhook 送信：読者登録・解除・タグ変更を greed-learning へ通知

**greed-learning 側に追加するもの**
- `siteSettings` に tsuzuri の接続先 URL と API キー（`secretBox` で暗号化して保存）
- イベント送信：会員登録・記事購入・講座読了・プラン加入 → tsuzuri のタグ付け／シナリオ開始
- 管理画面に「tsuzuri 連携」：タグとシナリオの対応表（例：記事Aを購入 → タグ「記事A購入者」→ シナリオ「フォロー」）
- 登録フォーム：tsuzuri の `/f/:slug/embed` を記事・LPに埋め込むブロック

方針：**タグ・シナリオ・フォームの正本は tsuzuri**。greed-learning は「何が起きたか」を送るだけにし、メール配信のロジックは持たない。

---

## 5. 進め方（フェーズ）

| フェーズ | 内容 | 依存 |
|---|---|---|
| 1 | 記事販売の土台：`orders`、状態遷移、返金Webhook、セール/閲覧期限、売上ダッシュボード | なし |
| 2 | デザイン部品：`ui/`（Empty・Skeleton・Tabs・Dialog・Badge・Progress）、オンボーディング | なし |
| 3 | 学習機能：小テスト → 課題提出 → コミュニティ → 通知 → メッセージ | フェーズ2の部品 |
| 4 | 販売の拡張：決済照合Cron、セット販売、段階価格、購入確認メール | フェーズ1 |
| 5 | tsuzuri 連携：イベント送信と管理画面（tsuzuri 側 API 追加後） | tsuzuri 側の作業 |
| 6 | 後回し項目：アフィリエイト、受講生ブログ、予約、Discord/LINE | 要件の再確認 |

各フェーズは D1 のマイグレーションを伴うため、1フェーズ＝1 PR とし、既存データを壊さない追加型の変更にする。
