import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { supabase } from './supabase';

/** The admin site hosts the route that starts a Stripe ID check. */
const ADMIN_URL = process.env.EXPO_PUBLIC_ADMIN_URL ?? 'https://scoopr-admin.vercel.app';

/**
 * Starts a Stripe ID check and opens it. On the web the page goes to Stripe and Stripe sends
 * the scooper back to /scooper. In the phone app it opens in an in-app browser.
 */
export async function startIdentityCheck(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sign in again');
  const res = await fetch(`${ADMIN_URL}/api/identity/start`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !json.url) throw new Error(json.error ?? 'Could not start the ID check. Try again.');
  if (Platform.OS === 'web') {
    window.location.assign(json.url);
  } else {
    await WebBrowser.openBrowserAsync(json.url);
  }
}
