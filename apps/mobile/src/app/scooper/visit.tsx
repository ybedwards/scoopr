import { YARD_SIZE_LABELS, formatVisitDate, toIsoDate, type VisitDetailsRow } from '@scoopr/shared';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';

import { canUseCamera, choosePhoto, takePhoto, uploadVisitPhoto, type PickedPhoto } from '@/lib/photos';
import { supabase } from '@/lib/supabase';
import { Body, Button, Card, ErrorText, Field, Label, Loading, Pill, Screen, Title } from '@/ui/kit';

export default function VisitScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [visit, setVisit] = useState<VisitDetailsRow | null>(null);
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'done' | 'skip' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from('visit_details')
      .select('*')
      .eq('id', id)
      .single()
      .then(({ data }) => setVisit(data as VisitDetailsRow | null));
  }, [id]);

  if (!visit) return <Loading />;

  const address = [visit.address_line1, visit.address_line2, visit.city, visit.state, visit.zip]
    .filter(Boolean)
    .join(', ');
  const isFuture = visit.scheduled_date > toIsoDate(new Date());

  function openMaps() {
    const q = encodeURIComponent(address);
    Linking.openURL(
      Platform.OS === 'ios' ? `https://maps.apple.com/?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`,
    );
  }

  async function markDone() {
    if (!photo) return;
    setBusy('done');
    setError(null);
    try {
      const path = await uploadVisitPhoto(visit!.plan_id, visit!.id, photo);
      const { error } = await supabase.rpc('complete_visit', {
        p_visit_id: visit!.id,
        p_photo_path: path,
        p_note: note,
      });
      if (error) throw error;
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the visit. Try again.');
    } finally {
      setBusy(null);
    }
  }

  async function skip() {
    setBusy('skip');
    setError(null);
    const { error } = await supabase.rpc('skip_visit', { p_visit_id: visit!.id, p_note: note });
    setBusy(null);
    if (error) setError(error.message);
    else router.back();
  }

  return (
    <Screen>
      <Title>{formatVisitDate(visit.scheduled_date)}</Title>
      <Card>
        <Label>Address</Label>
        <Body>{address}</Body>
        <Button title="Open in Maps" variant="secondary" onPress={openMaps} />
      </Card>
      <Card>
        {visit.dog_outside ? <Pill>A dog may be in the yard</Pill> : null}
        <Label>Yard</Label>
        <Body>
          {visit.dogs} {visit.dogs === 1 ? 'dog' : 'dogs'}
          {visit.yard_size ? ` · ${YARD_SIZE_LABELS[visit.yard_size]} yard` : ''}
        </Body>
        {visit.gate_notes ? (
          <>
            <Label>Gate and access</Label>
            <Body>{visit.gate_notes}</Body>
          </>
        ) : null}
        <Label>Customer</Label>
        <Body>{visit.customer_name || 'Customer'}</Body>
        {visit.customer_phone ? (
          <Button
            title="Call customer"
            variant="secondary"
            onPress={() => Linking.openURL(`tel:${visit.customer_phone}`)}
          />
        ) : null}
      </Card>

      {isFuture ? (
        <Body muted>You can mark this visit done on the day.</Body>
      ) : (
        <>
          <Title>Finish the visit</Title>
          <Body muted>Take a photo of the cleaned yard. The customer sees it with the visit.</Body>
          {photo ? (
            <Image
              source={{ uri: photo.uri }}
              style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 8 }}
              contentFit="cover"
              accessibilityLabel="Your photo of the yard"
            />
          ) : null}
          {canUseCamera ? (
            <Button
              title={photo ? 'Retake photo' : 'Take photo'}
              variant="secondary"
              onPress={async () => setPhoto((await takePhoto()) ?? photo)}
            />
          ) : null}
          <Button
            title={canUseCamera ? 'Choose from library' : photo ? 'Choose a different photo' : 'Add photo'}
            variant="secondary"
            onPress={async () => setPhoto((await choosePhoto()) ?? photo)}
          />
          <Field
            label="Note for the customer (needed if you couldn't do it)"
            value={note}
            onChangeText={setNote}
            multiline
            placeholder="e.g. All clean, gate latched"
          />
          <ErrorText>{error}</ErrorText>
          <Button title="Mark done" onPress={markDone} loading={busy === 'done'} disabled={!photo || busy !== null} />
          <Button
            title="I couldn't do this visit"
            variant="secondary"
            onPress={skip}
            loading={busy === 'skip'}
            disabled={!note.trim() || busy !== null}
          />
        </>
      )}
    </Screen>
  );
}
