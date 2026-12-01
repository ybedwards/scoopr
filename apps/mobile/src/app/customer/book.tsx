import {
  DAY_LABELS,
  FREQUENCY_LABELS,
  addDays,
  firstVisitDate,
  formatCents,
  quote,
  shortDate,
  toIsoDate,
  type Frequency,
  type PropertyRow,
} from '@scoopr/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { usePricing } from '@/lib/pricing';
import { supabase } from '@/lib/supabase';
import { Body, Button, Card, Chips, ErrorText, Field, Label, Loading, Screen } from '@/ui/kit';

const FREQUENCIES: Frequency[] = ['weekly', 'twice_weekly', 'biweekly', 'one_time'];
// Monday first, the way people plan a week.
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const ONE_TIME_DAYS_AHEAD = 14;

export default function BookService() {
  const params = useLocalSearchParams<{ propertyId: string; frequency?: Frequency }>();
  const rules = usePricing();
  const [property, setProperty] = useState<PropertyRow | null>(null);
  const [frequency, setFrequency] = useState<Frequency>(
    FREQUENCIES.includes(params.frequency as Frequency) ? (params.frequency as Frequency) : 'weekly',
  );
  const tomorrow = addDays(toIsoDate(new Date()), 1);
  const [day, setDay] = useState(() => (new Date().getDay() + 1) % 7);
  const [date, setDate] = useState(tomorrow);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from('properties')
      .select('*')
      .eq('id', params.propertyId)
      .single()
      .then(({ data }) => setProperty(data));
  }, [params.propertyId]);

  if (!property) return <Loading />;

  const oneTime = frequency === 'one_time';
  const firstVisit = oneTime ? date : firstVisitDate(tomorrow, day);
  const q = quote({ dogs: property.dogs, yardSize: property.yard_size, frequency }, rules);
  const dates = Array.from({ length: ONE_TIME_DAYS_AHEAD }, (_, i) => addDays(tomorrow, i));

  async function book() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc('book_service', {
      p_property_id: property!.id,
      p_frequency: frequency,
      p_preferred_day: oneTime ? null : day,
      p_start_date: oneTime ? date : tomorrow,
      p_note: note,
    });
    setBusy(false);
    if (error) setError(error.message);
    else router.back();
  }

  return (
    <Screen>
      <Chips
        label="How often"
        options={FREQUENCIES.map((f) => ({ value: f, label: FREQUENCY_LABELS[f] }))}
        selected={[frequency]}
        onToggle={setFrequency}
      />
      {oneTime ? (
        <Chips
          label="Day"
          options={dates.map((d) => ({ value: d, label: shortDate(d) }))}
          selected={[date]}
          onToggle={setDate}
        />
      ) : (
        <Chips
          label={frequency === 'twice_weekly' ? 'First day each week (second visit is 3 days later)' : 'Day of the week'}
          options={WEEKDAYS.map((d) => ({ value: d, label: DAY_LABELS[d] }))}
          selected={[day]}
          onToggle={setDay}
        />
      )}
      <Field
        label="Anything your scooper should know? (optional)"
        value={note}
        onChangeText={setNote}
        multiline
        placeholder="e.g. Please close the side gate"
      />
      <Card>
        <Label>Summary</Label>
        <Body>
          {FREQUENCY_LABELS[frequency]} · {formatCents(q.perVisitCents)} per visit
        </Body>
        <Body>First visit: {shortDate(firstVisit)}</Body>
        {q.estimatedMonthlyCents !== null ? (
          <Body muted>About {formatCents(q.estimatedMonthlyCents)} a month</Body>
        ) : null}
        <Body muted>
          A local scooper will pick up your booking. You won&apos;t be charged in the app yet.
        </Body>
      </Card>
      <ErrorText>{error}</ErrorText>
      <Button title="Request service" onPress={book} loading={busy} />
    </Screen>
  );
}
