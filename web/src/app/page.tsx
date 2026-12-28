import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { authConfigured, firebaseConfig } from "@/lib/firebase-config";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-svh w-full max-w-sm flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">News Feed</CardTitle>
          <CardDescription>
            Accounts are coming in the next lessons.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm">
          {authConfigured ? (
            <p>
              Firebase is configured for project{" "}
              <span className="font-medium">{firebaseConfig.projectId}</span>.
            </p>
          ) : (
            <p className="text-muted-foreground">
              Firebase isn&apos;t configured. Fill in web/.env.local.
            </p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
