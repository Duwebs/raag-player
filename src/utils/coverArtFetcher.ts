import { Capacitor, CapacitorHttp } from '@capacitor/core';

export interface OnlineCoverSuggestion {
  id: string;
  source: 'iTunes' | 'MusicBrainz';
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
  previewThumbUrl: string;
}

function drawSquareCoverToDataUrl(img: HTMLImageElement, targetSize = 512): string {
  const canvas = document.createElement('canvas');
  canvas.width = targetSize;
  canvas.height = targetSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');

  const sw = img.naturalWidth || img.width || targetSize;
  const sh = img.naturalHeight || img.height || targetSize;
  const minSide = Math.min(sw, sh);
  const sx = Math.max(0, (sw - minSide) / 2);
  const sy = Math.max(0, (sh - minSide) / 2);

  ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, targetSize, targetSize);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/**
 * Compresses & center-crops an uploaded File or Blob into a crisp 512x512 JPEG data URL.
 */
export function compressImageToCoverArt(fileOrBlob: Blob, targetSize = 512): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          resolve(drawSquareCoverToDataUrl(img, targetSize));
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Could not decode selected image'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Could not read selected file'));
    reader.readAsDataURL(fileOrBlob);
  });
}

/**
 * Converts a remote HTTPS image URL into an offline 512x512 JPEG data URL.
 */
export async function downloadCoverAsDataUrl(imageUrl: string, targetSize = 512): Promise<string> {
  try {
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.get({
        url: imageUrl,
        responseType: 'blob',
        connectTimeout: 8000,
        readTimeout: 10000,
      });
      if (res.status >= 200 && res.status < 300 && typeof res.data === 'string' && res.data.length > 0) {
        const dataSrc = res.data.startsWith('data:')
          ? res.data
          : `data:image/jpeg;base64,${res.data}`;
        return await new Promise<string>((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            try {
              resolve(drawSquareCoverToDataUrl(img, targetSize));
            } catch (e) {
              reject(e);
            }
          };
          img.onerror = () => reject(new Error('Failed loading native downloaded cover'));
          img.src = dataSrc;
        });
      }
    }
  } catch {
    // Fall back to browser CORS fetch + Image
  }

  try {
    const res = await fetch(imageUrl);
    if (res.ok) {
      const blob = await res.blob();
      return await compressImageToCoverArt(blob, targetSize);
    }
  } catch {
    // Fall through to crossOrigin Image fallback
  }

  return await new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        resolve(drawSquareCoverToDataUrl(img, targetSize));
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => reject(new Error('Unable to download remote album art'));
    img.src = imageUrl;
  });
}

async function fetchJsonSafe(url: string, headers?: Record<string, string>): Promise<unknown> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({
        url,
        headers,
        connectTimeout: 7000,
        readTimeout: 7000,
      });
      if (res.status >= 200 && res.status < 300) {
        return typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      }
    } catch {
      // Fallback to fetch below
    }
  }

  const res = await fetch(url, headers ? { headers } : undefined);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return await res.json();
}

/**
 * Auto-fetches clean track metadata & 600x600 artwork via iTunes Search API + MusicBrainz / Cover Art Archive fallback.
 */
export async function fetchOnlineCoverMatches(
  title: string,
  artist: string
): Promise<OnlineCoverSuggestion[]> {
  const cleanArtist = artist && artist !== 'Unknown Artist' ? artist : '';
  const query = `${title || ''} ${cleanArtist}`.trim();
  if (!query) return [];

  const suggestions: OnlineCoverSuggestion[] = [];
  const seenKeys = new Set<string>();

  // 1. Primary CORS-friendly iTunes Search API
  try {
    const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&limit=6`;
    const data = (await fetchJsonSafe(itunesUrl)) as {
      results?: Array<{
        trackId?: number;
        collectionId?: number;
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
      }>;
    };

    for (const item of data?.results || []) {
      if (!item.artworkUrl100) continue;
      const hiRes = item.artworkUrl100.replace(/100x100bb/i, '600x600bb');
      const dedupeKey = `${(item.trackName || '').toLowerCase()}|${(item.artistName || '').toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      suggestions.push({
        id: `itunes-${item.trackId || item.collectionId || suggestions.length}`,
        source: 'iTunes',
        title: item.trackName || title,
        artist: item.artistName || cleanArtist || 'Unknown Artist',
        album: item.collectionName || 'Single',
        artworkUrl: hiRes,
        previewThumbUrl: item.artworkUrl100,
      });
    }
  } catch (err) {
    console.warn('[AutoMatch] iTunes lookup failed:', err);
  }

  // 2. Fallback: MusicBrainz Recording + Cover Art Archive
  if (suggestions.length < 3) {
    try {
      const mbExpr = cleanArtist
        ? `recording:"${title.replace(/"/g, '')}" AND artist:"${cleanArtist.replace(/"/g, '')}"`
        : `recording:"${title.replace(/"/g, '')}"`;
      const mbUrl = `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(mbExpr)}&fmt=json&limit=5`;
      const mbData = (await fetchJsonSafe(mbUrl, { Accept: 'application/json' })) as {
        recordings?: Array<{
          id?: string;
          title?: string;
          'artist-credit'?: Array<{ name?: string }>;
          releases?: Array<{ id?: string; title?: string }>;
        }>;
      };

      for (const rec of mbData?.recordings || []) {
        const release = rec.releases?.[0];
        if (!release?.id) continue;
        const recArtist =
          rec['artist-credit']?.map((a) => a.name).filter(Boolean).join(', ') ||
          cleanArtist ||
          'Unknown Artist';
        const dedupeKey = `${(rec.title || '').toLowerCase()}|${recArtist.toLowerCase()}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        const caaUrl = `https://coverartarchive.org/release/${release.id}/front-500`;
        suggestions.push({
          id: `mb-${rec.id || release.id}`,
          source: 'MusicBrainz',
          title: rec.title || title,
          artist: recArtist,
          album: release.title || 'Unknown Album',
          artworkUrl: caaUrl,
          previewThumbUrl: `https://coverartarchive.org/release/${release.id}/front-250`,
        });
        if (suggestions.length >= 6) break;
      }
    } catch (err) {
      console.warn('[AutoMatch] MusicBrainz fallback failed:', err);
    }
  }

  return suggestions.slice(0, 6);
}
