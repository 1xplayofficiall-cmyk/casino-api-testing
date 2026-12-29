import { cookies } from "next/headers";
import { ADMIN_COOKIE, isAdmin } from "@/lib/admin";
import Matrix from "./matrix";

export const metadata = { title: "API test panel", robots: { index: false, follow: false } };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const signedIn = isAdmin((await cookies()).get(ADMIN_COOKIE)?.value);
  if (signedIn) return <Matrix />;
  const { error } = await searchParams;
  return (
    <main className="login">
      <form className="panel" method="post" action="/admin/login">
        <h2>API test panel</h2>
        {error && <p className="bad" role="alert">Wrong username or password.</p>}
        <label>Username<input name="username" autoComplete="username" required autoFocus /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button type="submit" aria-pressed="true">Sign in</button>
      </form>
    </main>
  );
}
