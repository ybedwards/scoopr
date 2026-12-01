import { VISIT_PHOTOS_BUCKET } from '@scoopr/shared';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { supabase } from './supabase';

export type PickedPhoto = { uri: string; mimeType: string };

const OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6 };

/** Camera on phones; returns null if the person cancels or says no. */
export async function takePhoto(): Promise<PickedPhoto | null> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) return null;
  return toPicked(await ImagePicker.launchCameraAsync(OPTIONS));
}

export async function choosePhoto(): Promise<PickedPhoto | null> {
  return toPicked(await ImagePicker.launchImageLibraryAsync(OPTIONS));
}

export const canUseCamera = Platform.OS !== 'web';

function toPicked(result: ImagePicker.ImagePickerResult): PickedPhoto | null {
  if (result.canceled || !result.assets[0]) return null;
  const asset = result.assets[0];
  return { uri: asset.uri, mimeType: asset.mimeType ?? 'image/jpeg' };
}

/** Uploads a visit photo to <plan id>/<visit id>-<time>.<ext> and returns its path. */
export async function uploadVisitPhoto(planId: string, visitId: string, photo: PickedPhoto): Promise<string> {
  const ext = photo.mimeType.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg';
  const path = `${planId}/${visitId}-${Date.now()}.${ext}`;
  // Supabase's recommended way to read a local file in React Native.
  const body = await fetch(photo.uri).then((res) => res.arrayBuffer());
  const { error } = await supabase.storage
    .from(VISIT_PHOTOS_BUCKET)
    .upload(path, body, { contentType: photo.mimeType });
  if (error) throw error;
  return path;
}

/** A short-lived link to view a private visit photo. */
export function useVisitPhotoUrl(path: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    supabase.storage
      .from(VISIT_PHOTOS_BUCKET)
      .createSignedUrl(path, 60 * 60)
      .then(({ data }) => setUrl(data?.signedUrl ?? null));
  }, [path]);
  return path ? url : null;
}
