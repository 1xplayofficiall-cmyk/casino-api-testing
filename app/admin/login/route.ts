import { ADMIN_COOKIE, isAdmin, loginToken } from "@/lib/admin";

const go = (location: string, token: string, maxAge: number) =>
  new Response(null, {
    status: 303,
    headers: {
      Location: location, // Relative, so it also works behind the host's proxy.
      "Set-Cookie": `${ADMIN_COOKIE}=${token}; Path=/admin; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`,
    },
  });

/** Signs in with a username and password. A form without a password signs out. */
export async function POST(req: Request) {
  const form = await req.formData();
  const password = form.get("password");
  if (typeof password !== "string") return go("/admin", "", 0);

  const token = loginToken(String(form.get("username") ?? ""), password);
  if (isAdmin(token)) return go("/admin", token, 60 * 60 * 12);
  await new Promise((resolve) => setTimeout(resolve, 700));
  return go("/admin?error=1", "", 0);
}
