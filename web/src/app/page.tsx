import { AuthStatus } from "@/components/auth-status";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { authConfigured } from "@/lib/firebase-config";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-sm flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">News Feed</CardTitle>
        </CardHeader>
        <CardContent>
          {authConfigured ? (
            <AuthStatus />
          ) : (
            <p className="text-sm text-muted-foreground">
              Firebase isn&apos;t configured. Fill in web/.env.local.
            </p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
