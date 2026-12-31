"use client";

import { useAuthUser } from "@/hooks/use-auth-user";

export function SignedIn({ children }: { children: React.ReactNode }) {
  return useAuthUser() ? children : null;
}
