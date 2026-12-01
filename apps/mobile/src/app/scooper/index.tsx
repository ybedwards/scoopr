import {
  BACKGROUND_CHECK_SCOOPER_COPY,
  CAN_START_IDENTITY,
  DAY_LABELS,
  IDENTITY_SCOOPER_COPY,
  formatUsPhone,
  type ScooperApplicationRow,
} from '@scoopr/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking } from 'react-native';

import { useAuth } from '@/lib/auth';
import { startIdentityCheck } from '@/lib/identity';
import { supabase } from '@/lib/supabase';
import { Body, Button, Card, ErrorText, Label, Loading, Screen, Title } from '@/ui/kit';
import { ScooperWork } from '@/ui/ScooperWork';

const STATUS_COPY: Record<ScooperApplicationRow['status'], { title: string; body: string }> = {
  pending: {
    title: 'Application received',
    body: 'We approve scoopers once their phone, ID and background check are done.',
  },
  approved: {
    title: 'You are approved',
    body: 'Jobs in your area show up here.',
  },
  rejected: {
    title: 'Application not approved',
    body: 'We could not approve your application right now.',
  },
  deactivated: {
    title: 'Account paused',
    body: 'Your scooper account is paused. Contact support for help.',
  },
};

export default function ScooperHome() {
  const { session, profile } = useAuth();
  const [app, setApp] = useState<ScooperApplicationRow | null | undefined>(undefined);
  const [idBusy, setIdBusy] = useState(false);
  const [idError, setIdError] = useState<string | null>(null);

  async function verifyId() {
    setIdBusy(true);
    setIdError(null);
    try {
      await startIdentityCheck();
    } catch (e) {
      setIdError(e instanceof Error ? e.message : 'Could not start the ID check. Try again.');
    } finally {
      setIdBusy(false);
    }
  }

  useFocusEffect(
    useCallback(() => {
      supabase
        .from('scooper_applications')
        .select('*')
        .eq('scooper_id', session!.user.id)
        .maybeSingle()
        .then(({ data }) => setApp(data));
    }, [session]),
  );

  if (app === undefined) return <Loading />;

  if (!app) {
    return (
      <Screen>
        <Title>Earn money scooping in Philly</Title>
        <Body muted>
          Pick the neighborhoods and days you want to work. Recurring customers stay with you week
          after week, and you are paid weekly.
        </Body>
        <Button title="Start my application" onPress={() => router.push('/scooper/apply')} />
      </Screen>
    );
  }

  if (app.status === 'approved') return <ScooperWork />;

  const copy = STATUS_COPY[app.status];
  return (
    <Screen>
      <Title>{copy.title}</Title>
      <Body muted>{copy.body}</Body>
      {app.status === 'pending' ? (
        <Card>
          <Label>Cell phone</Label>
          <Body>{profile?.phone_verified_at ? 'Verified' : 'Not verified yet.'}</Body>
          {profile?.phone_verified_at ? null : (
            <Button title="Verify my phone" onPress={() => router.push('/scooper/phone')} />
          )}
          <Label>ID check</Label>
          <Body>{IDENTITY_SCOOPER_COPY[app.identity_status]}</Body>
          {CAN_START_IDENTITY.includes(app.identity_status) && profile?.phone_verified_at ? (
            <Button
              title={app.identity_status === 'not_started' ? 'Verify my ID' : 'Continue my ID check'}
              onPress={verifyId}
              loading={idBusy}
            />
          ) : null}
          <ErrorText>{idError}</ErrorText>
          <Label>Background check</Label>
          <Body>{BACKGROUND_CHECK_SCOOPER_COPY[app.background_check_status]}</Body>
          {app.background_check_status === 'invited' && app.checkr_invitation_url ? (
            <Button
              title="Open my background check"
              onPress={() => Linking.openURL(app.checkr_invitation_url!)}
            />
          ) : null}
        </Card>
      ) : null}
      {app.review_note ? (
        <Card>
          <Label>Note from Scoopr</Label>
          <Body>{app.review_note}</Body>
        </Card>
      ) : null}
      <Card>
        <Label>Name</Label>
        <Body>{profile?.full_name || 'Not set'}</Body>
        <Label>Phone</Label>
        <Body>{formatUsPhone(profile?.phone) || 'Not set'}</Body>
        <Label>ZIP codes</Label>
        <Body>{app.service_zips.join(', ')}</Body>
        <Label>Days</Label>
        <Body>{app.available_days.map((d) => DAY_LABELS[d]).join(', ') || 'None picked'}</Body>
        <Label>Visits per day</Label>
        <Body>Up to {app.max_visits_per_day}</Body>
      </Card>
      {app.status === 'pending' ? (
        <Button title="Edit my details" variant="secondary" onPress={() => router.push('/scooper/apply')} />
      ) : null}
    </Screen>
  );
}
