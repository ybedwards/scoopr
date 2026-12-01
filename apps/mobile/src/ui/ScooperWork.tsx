import {
  FREQUENCY_LABELS,
  YARD_SIZE_LABELS,
  addDays,
  describeSchedule,
  formatCents,
  formatVisitDate,
  toIsoDate,
  type OpenJobRow,
  type VisitDetailsRow,
} from '@scoopr/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { supabase } from '@/lib/supabase';
import { Body, Button, Card, ErrorText, Label, Loading, Pill, RowCard, Screen, Title } from './kit';

const SCHEDULE_DAYS_AHEAD = 14;

/** Home for an approved scooper: their visits, then jobs they can take. */
export function ScooperWork() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const [visits, setVisits] = useState<VisitDetailsRow[] | undefined>(undefined);
  const [jobs, setJobs] = useState<OpenJobRow[]>([]);
  const [claiming, setClaiming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    await supabase.rpc('refresh_my_schedule');
    const today = toIsoDate(new Date());
    const [{ data: visitRows }, { data: jobRows }] = await Promise.all([
      supabase
        .from('visit_details')
        .select('*')
        .eq('scooper_id', userId)
        .eq('status', 'scheduled')
        .lte('scheduled_date', addDays(today, SCHEDULE_DAYS_AHEAD))
        .order('scheduled_date'),
      supabase.rpc('open_jobs'),
    ]);
    setVisits((visitRows ?? []) as VisitDetailsRow[]);
    setJobs((jobRows ?? []) as OpenJobRow[]);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function claim(planId: string) {
    setClaiming(planId);
    setError(null);
    const { error } = await supabase.rpc('claim_job', { p_plan_id: planId });
    setClaiming(null);
    if (error) setError(error.message);
    await load();
  }

  if (visits === undefined) return <Loading />;

  return (
    <Screen>
      <Title>Your schedule</Title>
      {visits.length === 0 ? (
        <Body muted>No visits in the next two weeks. Take a job below to fill your schedule.</Body>
      ) : (
        visits.map((v) => (
          <RowCard key={v.id} onPress={() => router.push({ pathname: '/scooper/visit', params: { id: v.id } })}>
            <Label>{formatVisitDate(v.scheduled_date)}</Label>
            <Body>{v.address_line1 ?? 'Address hidden'}</Body>
            <Body muted>
              {v.customer_name ? `${v.customer_name} · ` : ''}
              {v.dogs} {v.dogs === 1 ? 'dog' : 'dogs'}
              {v.yard_size ? ` · ${YARD_SIZE_LABELS[v.yard_size]} yard` : ''}
            </Body>
          </RowCard>
        ))
      )}

      <Title>Open jobs near you</Title>
      <ErrorText>{error}</ErrorText>
      {jobs.length === 0 ? (
        <Body muted>No open jobs in your ZIP codes right now. Check back soon.</Body>
      ) : (
        jobs.map((job) => (
          <Card key={job.plan_id}>
            {job.fits_my_days ? <Pill tone="good">Fits your days</Pill> : null}
            <Label>
              {job.area} · {job.zip}
            </Label>
            <Body>
              {FREQUENCY_LABELS[job.frequency]} · {describeSchedule(job.frequency, job.preferred_day, job.start_date)}
            </Body>
            <Body muted>
              {job.dogs} {job.dogs === 1 ? 'dog' : 'dogs'} · {YARD_SIZE_LABELS[job.yard_size]} yard
              {job.dog_outside ? ' · Dog may be outside' : ''}
            </Body>
            <Body muted>Starts {formatVisitDate(job.start_date)}</Body>
            {job.customer_note ? <Body muted>Note: {job.customer_note}</Body> : null}
            <Body>You earn {formatCents(job.scooper_payout_cents)} per visit</Body>
            <Button
              title="Take this job"
              loading={claiming === job.plan_id}
              disabled={claiming !== null}
              onPress={() => claim(job.plan_id)}
            />
          </Card>
        ))
      )}

      <Button title="Edit my details" variant="secondary" onPress={() => router.push('/scooper/apply')} />
    </Screen>
  );
}
