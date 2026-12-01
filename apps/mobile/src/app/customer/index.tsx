import {
  FREQUENCY_LABELS,
  YARD_SIZE_LABELS,
  describeSchedule,
  formatCents,
  formatVisitDate,
  quote,
  type Frequency,
  type PlanDetailsRow,
  type PropertyRow,
  type VisitDetailsRow,
} from '@scoopr/shared';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking } from 'react-native';

import { useAuth } from '@/lib/auth';
import { useVisitPhotoUrl } from '@/lib/photos';
import { usePricing } from '@/lib/pricing';
import { supabase } from '@/lib/supabase';
import {
  Body,
  Button,
  Card,
  ConfirmButton,
  ErrorText,
  Label,
  Loading,
  Pill,
  Screen,
  Title,
} from '@/ui/kit';

const FREQUENCIES: Frequency[] = ['weekly', 'twice_weekly', 'biweekly', 'one_time'];

type Data = {
  property: PropertyRow | null;
  plan: PlanDetailsRow | null;
  upcoming: VisitDetailsRow[];
  recent: VisitDetailsRow[];
};

export default function CustomerHome() {
  const { session, profile } = useAuth();
  const rules = usePricing();
  const [data, setData] = useState<Data | undefined>(undefined);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const userId = session!.user.id;

  const load = useCallback(async () => {
    await supabase.rpc('refresh_my_schedule');
    const [{ data: property }, { data: plan }] = await Promise.all([
      supabase
        .from('properties')
        .select('*')
        .eq('customer_id', userId)
        .order('created_at')
        .limit(1)
        .maybeSingle(),
      supabase
        .from('plan_details')
        .select('*')
        .eq('customer_id', userId)
        .in('status', ['open', 'active'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    const { data: visits } = await supabase
      .from('visit_details')
      .select('*')
      .eq('customer_id', userId)
      .order('scheduled_date', { ascending: false })
      .limit(30);
    const all = (visits ?? []) as VisitDetailsRow[];
    setData({
      property,
      plan: plan as PlanDetailsRow | null,
      upcoming: all
        .filter((v) => v.status === 'scheduled' && v.plan_id === plan?.id)
        .reverse()
        .slice(0, 3),
      recent: all.filter((v) => v.status === 'completed' || v.status === 'skipped').slice(0, 5),
    });
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function cancel(planId: string) {
    setCancelling(true);
    setError(null);
    const { error } = await supabase.rpc('cancel_plan', { p_plan_id: planId });
    setCancelling(false);
    if (error) setError(error.message);
    else load();
  }

  if (data === undefined) return <Loading />;
  const { property, plan, upcoming, recent } = data;

  if (!property) {
    return (
      <Screen>
        <Title>Hi{profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}!</Title>
        <Body muted>Tell us about your yard to see your price. It takes about a minute.</Body>
        <Button title="Add my yard" onPress={() => router.push('/customer/property')} />
      </Screen>
    );
  }

  const yardCard = (
    <Card>
      <Label>Service address</Label>
      <Body>
        {property.address_line1}
        {property.address_line2 ? `, ${property.address_line2}` : ''}
      </Body>
      <Body>
        {property.city}, {property.state} {property.zip}
      </Body>
      <Body muted>
        {property.dogs} {property.dogs === 1 ? 'dog' : 'dogs'} · {YARD_SIZE_LABELS[property.yard_size]} yard
      </Body>
    </Card>
  );

  const history =
    recent.length > 0 ? (
      <>
        <Title>Recent visits</Title>
        {recent.map((v) => (
          <PastVisit key={v.id} visit={v} />
        ))}
      </>
    ) : null;

  if (plan) {
    return (
      <Screen>
        <Card>
          <Pill tone={plan.status === 'active' ? 'good' : 'neutral'}>
            {plan.status === 'active' ? 'Booked' : 'Finding your scooper'}
          </Pill>
          <Title>{FREQUENCY_LABELS[plan.frequency]}</Title>
          <Body>{describeSchedule(plan.frequency, plan.preferred_day, plan.start_date)}</Body>
          <Body muted>{formatCents(plan.per_visit_cents)} per visit</Body>
          {plan.status === 'open' ? (
            <Body muted>
              We&apos;re matching you with a scooper near you. Your first visit is planned for{' '}
              {formatVisitDate(plan.start_date)}.
            </Body>
          ) : (
            <>
              <Label>Your scooper</Label>
              <Body>{plan.scooper_name || 'Your scooper'}</Body>
              {plan.scooper_phone ? (
                <Button
                  title={`Call ${plan.scooper_name?.split(' ')[0] || 'scooper'}`}
                  variant="secondary"
                  onPress={() => Linking.openURL(`tel:${plan.scooper_phone}`)}
                />
              ) : null}
            </>
          )}
        </Card>
        {upcoming.length > 0 ? (
          <Card>
            <Label>Next visits</Label>
            {upcoming.map((v) => (
              <Body key={v.id}>{formatVisitDate(v.scheduled_date)}</Body>
            ))}
          </Card>
        ) : null}
        {history}
        {yardCard}
        <Body muted>You won&apos;t be charged in the app yet. Payments are coming soon.</Body>
        <ErrorText>{error}</ErrorText>
        <ConfirmButton
          title="Cancel service"
          confirmTitle="Tap again to cancel service"
          loading={cancelling}
          onConfirm={() => cancel(plan.id)}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      {yardCard}
      <Button
        title="Edit yard details"
        variant="secondary"
        onPress={() => router.push({ pathname: '/customer/property', params: { id: property.id } })}
      />
      <Title>Book a scooper</Title>
      {FREQUENCIES.map((frequency) => {
        const q = quote({ dogs: property.dogs, yardSize: property.yard_size, frequency }, rules);
        return (
          <Card key={frequency}>
            <Label>{FREQUENCY_LABELS[frequency]}</Label>
            <Body>
              {formatCents(q.perVisitCents)} per visit
              {q.estimatedMonthlyCents !== null ? ` · about ${formatCents(q.estimatedMonthlyCents)}/month` : ''}
            </Body>
            <Button
              title="Book"
              onPress={() =>
                router.push({ pathname: '/customer/book', params: { propertyId: property.id, frequency } })
              }
            />
          </Card>
        );
      })}
      {history}
    </Screen>
  );
}

function PastVisit({ visit }: { visit: VisitDetailsRow }) {
  const photo = useVisitPhotoUrl(visit.photo_path);
  return (
    <Card>
      <Label>
        {formatVisitDate(visit.scheduled_date)} · {visit.status === 'completed' ? 'Cleaned' : 'Missed'}
      </Label>
      {photo ? (
        <Image
          source={{ uri: photo }}
          style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 8 }}
          contentFit="cover"
          accessibilityLabel="Photo of the cleaned yard"
        />
      ) : null}
      {visit.scooper_note ? <Body>{visit.scooper_note}</Body> : null}
      {visit.scooper_name ? <Body muted>By {visit.scooper_name}</Body> : null}
    </Card>
  );
}
