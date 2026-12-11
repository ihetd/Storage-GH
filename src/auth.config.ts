import type { NextAuthConfig } from "next-auth";
import type { Role } from "@/lib/roles";

// Base config with no Node-only imports (no Prisma, no bcrypt); `auth.ts` adds
// the Credentials provider that needs them. Kept apart so a request gate (a
// Next proxy) could import this without pulling in the database. There is no
// such gate today: access is checked where data is read (see lib/rbac.ts).
export const authConfig = {
  pages: {
    signIn: "/login",
  },
  session: { strategy: "jwt" },
  providers: [],
  callbacks: {
    // Persist our custom fields into the JWT at sign-in.
    jwt({ token, user }) {
      if (user) {
        token.id = user.id as string;
        token.username = user.username;
        token.role = user.role;
      }
      return token;
    },
    // Expose them on the session object (available in server components,
    // server actions and route handlers).
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.username = token.username as string;
        session.user.role = token.role as Role;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
