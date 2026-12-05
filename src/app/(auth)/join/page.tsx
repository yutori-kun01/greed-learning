import Link from 'next/link';
import { optionalUser } from '@/lib/session';

// Shows a different next step to signed-in visitors.
export const dynamic = 'force-dynamic';

export const metadata = { title: '仮登録が完了しました' };

/**
 * Where the tsuzuri-mail signup form sends readers right after they submit
 * (the form's 「確認メールを送った直後に移動するページ」). The confirmation
 * email comes next; once they confirm, tsuzuri mails their member passcode.
 */
export default async function JoinPage() {
  const me = await optionalUser();

  return (
    <div className="auth-container">
      <div className="auth-box">
        <h1 className="auth-title">仮登録が完了しました</h1>
        <p className="auth-subtitle">ご登録のメールアドレスに確認メールを送りました。</p>

        <div className="auth-notice">
          <ol style={{ margin: 0, paddingLeft: '1.2em', lineHeight: 1.9 }}>
            <li>確認メールのリンクを押して、登録を完了してください。</li>
            <li>完了後、会員サイトの URL と<strong>パスコード</strong>をメールでお送りします。</li>
            <li>そのパスコードで、アカウント登録（またはお持ちのアカウントへの追加）をします。</li>
          </ol>
        </div>

        {me ? (
          <div className="auth-form">
            <Link href="/redeem" className="btn btn-gold btn-block">パスコードを入力する</Link>
          </div>
        ) : (
          <div className="auth-form">
            <Link href="/signup" className="btn btn-gold btn-block">アカウント登録へ（はじめての方）</Link>
            <Link href="/login?next=/redeem" className="btn btn-ghost btn-block">ログイン（アカウントをお持ちの方）</Link>
          </div>
        )}

        <p className="auth-foot">確認メールが届かないときは、迷惑メールフォルダもご確認ください。</p>
      </div>
    </div>
  );
}
