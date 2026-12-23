import Link from 'next/link'
import { redirect } from 'next/navigation'
import { PublicPage } from '@/components/layout'
import { isLoggedIn } from '@/lib/server-api'

export default async function Home() {
  if (await isLoggedIn()) redirect('/connections')
  return (
    <PublicPage>
      <h1>See your EC2 logs in the browser</h1>
      <p>
        Connect your AWS account and read your app&apos;s log file without SSH keys, open ports or anything new to install. We can
        only read the one file you choose.
      </p>
      <div className="row">
        <Link className="button primary" href="/signup">
          Create an account
        </Link>
        <Link className="button" href="/login">
          Log in
        </Link>
      </div>
    </PublicPage>
  )
}
