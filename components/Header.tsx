import { HeaderChrome } from "@/components/HeaderChrome";
import { isAdminEmail } from "@/lib/admin";
import { getSession } from "@/lib/session";
import { displayName } from "@/lib/username";

export async function Header() {
  const session = await getSession();

  return (
    <HeaderChrome
      signedIn={Boolean(session?.user)}
      isAdmin={isAdminEmail(session?.user?.email)}
      username={session?.user?.name ? displayName(session.user.name) : ""}
    />
  );
}
