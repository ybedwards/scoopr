import type { UserRole } from '@scoopr/shared';
import { useState } from 'react';

import { supabase } from '@/lib/supabase';
import { Body, Button, Chips, ErrorText, Field, Screen, Title } from '@/ui/kit';

type Mode = 'sign-up' | 'sign-in' | 'check-email';

const MIN_PASSWORD = 8;

export default function SignIn() {
  const [mode, setMode] = useState<Mode>('sign-up');
  const [role, setRole] = useState<Exclude<UserRole, 'admin'>>('customer');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signUp() {
    setBusy(true);
    setError(null);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { role, full_name: fullName.trim() } },
    });
    setBusy(false);
    if (error) setError(error.message);
    // With email confirmation on, there is no session until the link in the email is tapped.
    else if (!data.session) setMode('check-email');
    // Otherwise the auth listener switches to the right home screen.
  }

  async function signIn() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) setError(error.message);
  }

  if (mode === 'check-email') {
    return (
      <Screen>
        <Title>Confirm your email</Title>
        <Body muted>
          We sent a link to {email.trim()}. Tap it to confirm your account, then come back and sign in.
        </Body>
        <Button title="I confirmed, sign me in" onPress={() => setMode('sign-in')} />
      </Screen>
    );
  }

  const emailField = (
    <Field
      label="Email"
      value={email}
      onChangeText={setEmail}
      keyboardType="email-address"
      autoCapitalize="none"
      autoComplete="email"
    />
  );

  if (mode === 'sign-in') {
    return (
      <Screen>
        <Title>Welcome back</Title>
        {emailField}
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="current-password"
        />
        <ErrorText>{error}</ErrorText>
        <Button title="Sign in" onPress={signIn} loading={busy} disabled={!email.includes('@') || !password} />
        <Button title="New here? Create an account" variant="secondary" onPress={() => setMode('sign-up')} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>Pet waste pickup in Philly</Title>
      <Body muted>Book a scooper for your yard, or sign up to earn money scooping.</Body>
      <Chips
        label="I want to"
        options={[
          { value: 'customer', label: 'Get my yard cleaned' },
          { value: 'scooper', label: 'Work as a scooper' },
        ]}
        selected={[role]}
        onToggle={setRole}
      />
      <Field label="Your name" value={fullName} onChangeText={setFullName} autoComplete="name" />
      {emailField}
      <Field
        label={`Password (at least ${MIN_PASSWORD} characters)`}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
      />
      <ErrorText>{error}</ErrorText>
      <Button
        title="Create account"
        onPress={signUp}
        loading={busy}
        disabled={!email.includes('@') || password.length < MIN_PASSWORD}
      />
      <Button title="Already have an account? Sign in" variant="secondary" onPress={() => setMode('sign-in')} />
    </Screen>
  );
}
