// Artist photos, saved in your Synx drive. Each artist can have one picture; without one, the default image shows.
import { SYNX, getKey } from './client';

const headers = (): Record<string, string> => {
  const key = getKey();
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) h.Authorization = `Bearer ${key}`;
  return h;
};

// All artist photos: { "<artist name>": "data:image/...;base64,..." }
export async function getArtistImages(): Promise<Record<string, string>> {
  const res = await fetch(`${SYNX}/api/music/artist-images`, { headers: headers(), credentials: 'same-origin' });
  if (!res.ok) return {};
  const body = await res.json().catch(() => ({}));
  return body.images || {};
}

// Reads a picture file as a data address (small enough to store in your drive).
export const readPhoto = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    if (file.size > 300 * 1024) return reject(new Error('Pick a photo under 300 KB.'));
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Could not read that photo.'));
    reader.readAsDataURL(file);
  });

// Sets one artist's photo. Pass an empty string to remove it.
export async function setArtistImage(name: string, image: string): Promise<void> {
  const res = await fetch(`${SYNX}/api/music/artist-images`, {
    method: 'PUT',
    headers: headers(),
    credentials: 'same-origin',
    body: JSON.stringify({ name, image }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Synx returned ${res.status}`);
}
