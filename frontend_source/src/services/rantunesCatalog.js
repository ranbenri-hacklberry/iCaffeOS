/**
 * Client for the RanTunes library via the preview's same-origin proxy.
 * Stream and cover URLs stay on the preview origin so HTTPS pages are not
 * blocked by mixed content. The proxy attaches auth; this module never
 * handles tokens.
 */

export const RANTUNES_PROXY_BASE = '/rantunes-api';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value) => typeof value === 'string' && UUID_RE.test(value);

async function getJson(path) {
  const response = await fetch(`${RANTUNES_PROXY_BASE}${path}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!response.ok) {
    const err = new Error(`RanTunes ${response.status}`);
    err.status = response.status;
    throw err;
  }
  return response.json();
}

export async function rantunesAvailable() {
  try {
    const data = await getJson('/api/library/status');
    return data?.connected === true;
  } catch {
    return false;
  }
}

export async function fetchDiskStatus() {
  return getJson('/api/music/disk-status');
}

export async function fetchAlbums() {
  const data = await getJson('/api/library/albums');
  return (data?.albums || []).map(mapAlbum);
}

export async function fetchArtists() {
  const data = await getJson('/api/library/artists');
  return (data?.artists || []).map((artist) => ({
    id: artist.id,
    name: artist.name,
    image_url: artist.image_url || null,
  }));
}

export async function fetchSongs({ albumId, artistId, all = false, favorites = false } = {}) {
  const query = new URLSearchParams();
  if (favorites) query.set('favorites', '1');
  else if (albumId) query.set('album_id', albumId);
  else if (artistId) query.set('artist_id', artistId);
  else if (all) query.set('all', '1');
  else throw new Error('albumId, artistId, favorites, or all is required');
  const data = await getJson(`/api/library/songs?${query.toString()}`);
  return (data?.songs || []).map(mapSong);
}

export async function fetchPlaylists() {
  const data = await getJson('/api/library/playlists');
  return data?.playlists || [];
}

export async function fetchPlaylistSongs(playlistId) {
  const data = await getJson(`/api/library/playlists/${playlistId}/songs`);
  return (data?.songs || []).map(mapSong);
}

export function streamUrlForSong(song) {
  if (!song) return null;
  if (song.storage_url) return song.storage_url;
  if (song.id && isUuid(song.id)) return `${RANTUNES_PROXY_BASE}/api/music/stream/${song.id}`;
  if (song.file_path) {
    return `${RANTUNES_PROXY_BASE}/music/stream?path=${encodeURIComponent(song.file_path)}`;
  }
  return null;
}

export function coverUrlFor(entity, { kind = 'album' } = {}) {
  if (!entity) return null;
  const direct = entity.cover_url || entity.thumbnail_url || entity.album?.cover_url;
  if (direct) {
    if (direct.startsWith('http') || direct.startsWith('blob:') || direct.startsWith(RANTUNES_PROXY_BASE)) {
      return direct;
    }
    if (direct.startsWith('/api/music/cover') || direct.startsWith('/music/cover')) {
      return `${RANTUNES_PROXY_BASE}${direct.startsWith('/music') ? `/api${direct}` : direct}`;
    }
    // Relative path stored on a RanTunes album (e.g. iCaffe/.../cover.jpg)
    return `${RANTUNES_PROXY_BASE}/api/music/cover?path=${encodeURIComponent(direct)}`;
  }
  if (kind === 'album' && entity.id && isUuid(entity.id)) {
    return `${RANTUNES_PROXY_BASE}/api/music/cover/album/${entity.id}`;
  }
  if (entity.album_id && isUuid(entity.album_id)) {
    return `${RANTUNES_PROXY_BASE}/api/music/cover/album/${entity.album_id}`;
  }
  if (entity.id && isUuid(entity.id)) {
    return `${RANTUNES_PROXY_BASE}/api/music/cover/song/${entity.id}`;
  }
  return null;
}

export function mapAlbum(album) {
  const artistName = album.artist?.name || album.artist_name || '';
  const cover = coverUrlFor(album, { kind: 'album' });
  return {
    ...album,
    artist_name: artistName,
    artist: album.artist || { name: artistName },
    cover_url: cover,
    thumbnail_url: cover,
  };
}

export function mapSong(song) {
  if (!song) return song;
  const artistName = song.artist_name || song.artist?.name || '';
  const albumName = song.album_name || song.album?.name || '';
  const cover = coverUrlFor(song, { kind: 'song' });
  const mappedAlbum = song.album
    ? { ...song.album, cover_url: song.album.cover_url ? coverUrlFor(song.album, { kind: 'album' }) : cover }
    : { cover_url: cover };
  return {
    ...song,
    artist_name: artistName,
    album_name: albumName,
    thumbnail_url: cover,
    cover_url: cover,
    storage_url: streamUrlForSong(song),
    duration: song.duration ?? song.duration_seconds,
    album: mappedAlbum,
    artist: song.artist || { name: artistName },
  };
}

export function enrichSongFromRantunes(song, byFilePath) {
  if (!song) return song;
  const match = song.file_path ? byFilePath.get(song.file_path) : null;
  if (match) {
    return {
      ...match,
      playlist_song_entry_id: song.playlist_song_entry_id,
      position: song.position,
      myRating: song.myRating ?? match.myRating,
    };
  }
  // IDs in the iCaffeOS table may not match RanTunes. Prefer a path stream
  // over /stream/:supabaseId, which would 404.
  const mapped = mapSong({ ...song, id: undefined });
  mapped.playlist_song_entry_id = song.playlist_song_entry_id;
  mapped.position = song.position;
  mapped.myRating = song.myRating;
  return mapped;
}

let allSongsCache = { at: 0, songs: null };
export async function fetchAllSongsCached(ttlMs = 30000) {
  const now = Date.now();
  if (allSongsCache.songs && now - allSongsCache.at < ttlMs) return allSongsCache.songs;
  const songs = await fetchSongs({ all: true });
  allSongsCache = { at: now, songs };
  return songs;
}
