import Link from 'next/link';
import { optionalUser } from '@/lib/session';
import RedeemForm from './RedeemForm';

// Depends on who is signed in.
export const dynamic = 'force-dynamic';

export const metadata = { title: 'パスコードの入力' };

/**
 * The URL tsuzuri-mail puts in %会員サイト%. Signed-in members enter their
 * passcode here; everyone else chooses between creating an account (with the
 * passcode) and signing in to an account they already have.
 */
export default async function RedeemPage() {
  const me = await optionalUser();

  if (!me) {
    return (
      <div className="auth-container">
        <div className="auth-box">
          <h1 className="auth-title">パスコードの入力</h1>
          <p className="auth-subtitle">メールで届いたパスコードをお手元にご用意ください。</p>
          <div className="auth-form">
            <Link href="/signup" className="btn btn-gold btn-block">はじめての方：アカウントを作成</Link>
            <Link href="/login?next=/redeem" className="btn btn-ghost btn-block">アカウントをお持ちの方：ログイン</Link>
          </div>
          <p className="auth-foot">以前にこのサイトでアカウントを作ったことがある方は、そのアカウントでログインしてからパスコードを入力してください。</p>
        </div>
      </div>
    );
  }

  return <RedeemForm name={me.name} />;
}
