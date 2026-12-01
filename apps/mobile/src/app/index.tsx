import { Redirect } from 'expo-router';

import { useAuth } from '@/lib/auth';
import { Body, Button, Screen, Title } from '@/ui/kit';

export default function Index() {
  const { session, profile, signOut } = useAuth();
  if (!session) return <Redirect href="/sign-in" />;
  if (profile?.role === 'customer') return <Redirect href="/customer" />;
  if (profile?.role === 'scooper') return <Redirect href="/scooper" />;
  return (
    <Screen>
      <Title>Admin account</Title>
      <Body muted>
        You&apos;re signed in as an admin. Admins use the Scoopr admin website, not the app. To try
        the app as a customer or scooper, sign out and sign in with that account.
      </Body>
      <Button title="Sign out" onPress={signOut} />
    </Screen>
  );
}
