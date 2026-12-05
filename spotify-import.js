export const maxPlaylistItems = 1000;

export function normalize(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function valueOf(object, ...keys) {
  for (const key of keys) {
    if (typeof object?.[key] === 'string' && object[key].trim()) return object[key].trim();
  }
  return '';
}

export function readSpotifyExport(contents) {
  let document;
  try {
    document = JSON.parse(contents.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('El archivo no contiene un JSON válido. Extrae primero el contenido del ZIP de Spotify.');
  }
  const playlists = document?.playlists ?? document?.Playlists ?? (Array.isArray(document?.items) ? [document] : null);
  if (!Array.isArray(playlists) || !playlists.length || playlists.some((playlist) => !Array.isArray(playlist?.items))) {
    throw new Error('Selecciona el archivo JSON de playlists de los datos de tu cuenta de Spotify.');
  }
  return playlists.map((playlist) => ({
    name: (valueOf(playlist, 'name', 'playlistName') || 'Playlist de Spotify').slice(0, 120),
    items: playlist.items.map((item) => {
      const { track, episode, localTrack } = item ?? {};
      if (track) {
        return { title: valueOf(track, 'trackName', 'name'), artist: valueOf(track, 'artistName') || valueOf(track.artists?.[0], 'name'),
          album: valueOf(track, 'albumName') || valueOf(track.album, 'name'), kind: 'track' };
      }
      if (episode) return { title: valueOf(episode, 'episodeName', 'name') || 'Episodio', artist: valueOf(episode, 'showName'), kind: 'episode' };
      if (localTrack) return { title: typeof localTrack === 'string' ? localTrack : valueOf(localTrack, 'trackName', 'name') || 'Archivo local', artist: '', kind: 'local' };
      return { title: 'Pista sin datos', artist: '', kind: 'unknown' };
    }),
  }));
}

export function matchSpotifyPlaylist(playlist, catalog) {
  if (playlist.items.length > maxPlaylistItems) throw new Error(`Puedes importar hasta ${maxPlaylistItems} entradas por playlist.`);
  return playlist.items.map(({ title, artist, album, kind }) => {
    const key = normalize(title);
    const artistKey = normalize(artist);
    const matches = kind === 'track' && key && artistKey ? catalog.tracks.filter((track) =>
      [track.title, ...(track.aliases ?? [])].some((value) => normalize(value) === key) &&
      [track.artist, ...(track.artistAliases ?? [])].some((value) => normalize(value) === artistKey)) : [];
    const albumMatches = matches.filter((track) => normalize(catalog.albums.find(({ id }) => id === track.albumId)?.name) === normalize(album));
    const match = matches.length === 1 ? matches[0] : albumMatches.length === 1 ? albumMatches[0] : null;
    return { trackId: match?.id ?? null, label: (title || 'Pista sin título').slice(0, 240), artist: artist.slice(0, 240), ambiguous: !match && matches.length > 1 };
  });
}
