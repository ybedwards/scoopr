import { formatUsPhone, toUsPhone } from '@scoopr/shared';
import { router } from 'expo-router';
import { useState } from 'react';

import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Body, Button, ErrorText, Field, Screen, Title } from '@/ui/kit';

/** Sends a text code to the scooper's cell phone and confirms it. */
export default function VerifyPhone() {
  const { profile, refreshProfile } = useAuth();
  const [phone, setPhone] = useState(profile?.phone_verified_at ? '' : formatUsPhone(profile?.phone));
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const e164 = toUsPhone(phone);

  async function sendCode() {
    if (!e164) return;
    setBusy(true);
    setError(null);
    // Supabase texts a code to the new number; it only counts once the code is entered.
    const { error } = await supabase.auth.updateUser({ phone: e164 });
    setBusy(false);
    if (error) setError(friendly(error.message));
    else setSentTo(e164);
  }

  async function confirm() {
    if (!sentTo) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({ phone: sentTo, token: code.trim(), type: 'phone_change' });
    if (error) {
      setBusy(false);
      setError(friendly(error.message));
      return;
    }
    await refreshProfile();
    setBusy(false);
    router.back();
  }

  if (sentTo) {
    return (
      <Screen>
        <Title>Enter the code</Title>
        <Body muted>We texted a 6-digit code to {formatUsPhone(sentTo)}.</Body>
        <Field
          label="Code"
          value={code}
          onChangeText={setCode}
          keyboardType="number-pad"
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          maxLength={6}
        />
        <ErrorText>{error}</ErrorText>
        <Button title="Verify" onPress={confirm} loading={busy} disabled={code.trim().length < 6} />
        <Button title="Use a different number" variant="secondary" onPress={() => setSentTo(null)} disabled={busy} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>Verify your cell phone</Title>
      <Body muted>
        Customers and the Scoopr team reach you on this number. We text you a code to make sure it&apos;s
        yours.
      </Body>
      {profile?.phone_verified_at ? <Body>Verified now: {formatUsPhone(profile.phone)}</Body> : null}
      <Field
        label="Cell phone number"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        placeholder="(215) 555-0123"
      />
      <ErrorText>{error}</ErrorText>
      <Button title="Text me a code" onPress={sendCode} loading={busy} disabled={!e164} />
    </Screen>
  );
}

function friendly(message: string): string {
  if (/provider|sms|twilio/i.test(message)) return 'Text messages aren\'t set up yet. Please try again later.';
  if (/already.*registered|already been registered|exists/i.test(message)) {
    return 'That number is already on another Scoopr account.';
  }
  if (/expired|invalid/i.test(message)) return 'That code didn\'t work. Check it, or send a new one.';
  return message;
}
