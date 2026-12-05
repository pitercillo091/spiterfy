const icons = {
  home: '<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-7h6v7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>',
  library: '<path d="M4 5v14M9 5v14m5-13 5 13"/>',
  heart: '<path d="M20.8 8.6c0 3.8-4.8 7.3-8.8 10-4-2.7-8.8-6.2-8.8-10a4.5 4.5 0 0 1 8.8-1 4.5 4.5 0 0 1 8.8 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path fill="currentColor" stroke="none" d="M9 5.7v12.6a.8.8 0 0 0 1.2.7l9-6.3a.8.8 0 0 0 0-1.4l-9-6.3a.8.8 0 0 0-1.2.7z"/>',
  pause: '<path fill="currentColor" stroke="none" d="M7 5h4v14H7zM14 5h4v14h-4z"/>',
  previous: '<path fill="currentColor" stroke="none" d="M6 5h2v14H6zm13 1v12L9 12z"/>',
  next: '<path fill="currentColor" stroke="none" d="M16 5h2v14h-2zM5 6l10 6-10 6z"/>',
  repeat: '<path d="M3 11V8a3 3 0 0 1 3-3h14m-4-3 4 3-4 3m5 5v3a3 3 0 0 1-3 3H4m4-3-4 3 4 3"/>',
  queue: '<path d="M4 6h16M4 11h10M4 16h10m3-2 4 3-4 3z"/>',
  volume: '<path d="M4 10v4h4l4 4V6l-4 4zm11-1a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>',
  mute: '<path d="M4 10v4h4l4 4V6l-4 4zm12 0 4 4m0-4-4 4"/>',
  user: '<circle cx="12" cy="8" r="3"/><path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1"/>',
  note: '<path d="M10 17V6l10-2v11M10 17c0 1.5-1.3 2.5-3 2.5s-3-.8-3-2.2 1.3-2.5 3-2.5 3 .8 3 2.2zm10-2c0 1.5-1.3 2.5-3 2.5s-3-.8-3-2.2 1.3-2.5 3-2.5 3 .8 3 2.2z"/>',
  closer: '<path d="m6 6 12 12M6 18 18 6"/>',
  up: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  down: '<path d="M12 5v14m-6-6 6 6 6-6"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  angle: '<path d="m9 6 6 6-6 6"/>',
  arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  mix: '<path d="M12 3v18M6 7v10M18 7v10M3 10v4m18-4v4"/>',
  disc: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
  upload: '<path d="M5 16v4h14v-4m-7 0V4m-4 4 4-4 4 4"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  trash: '<path d="M4 7h16m-14 0 1 13h10l1-13M9 7V4h6v3m-5 4v5m4-5v5"/>',
};

export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] ?? ''}</svg>`;
}

export function time(seconds) {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function art(item, extra = '') {
  const { art: name, cover } = typeof item === 'object' && item ? item : { art: item };
  const kind = ['desert', 'piano', 'forest', 'ocean', 'road', 'jazz'].includes(name) ? name : 'empty';
  return `<span class="art art-${kind} ${extra}" aria-hidden="true">${kind === 'empty' ? icon('note') : ''}${cover ? `<img data-cover src="${esc(cover)}" loading="lazy" alt="">` : ''}</span>`;
}

export function iconButton(glyph, label, action, attrs = '', classes = '') {
  return `<button type="button" class="icon-btn ${classes}" data-action="${action}" ${attrs} aria-label="${esc(label)}" title="${esc(label)}">${icon(glyph)}</button>`;
}

export function card(item, type, subtitle) {
  return `<a class="cover-card ${type === 'artist' ? 'artist-card' : ''}" href="#${type}/${esc(item.id)}">
    <span class="card-picture">${art(item)}<span class="card-arrow">${icon('arrow')}</span></span>
    <strong>${esc(item.name)}</strong><small>${esc(subtitle)}</small></a>`;
}

export const trackStatus = {
  unreadable: 'Archivo inaccesible', unsupported: 'Formato no disponible', protected: 'Protegido con DRM de Windows Media',
  'metadata-error': 'Metadatos incompletos',
};

export function tracksTable(rows, { trackById, albumById, favorites, playlist = false, publicDemo = false, currentId, offline }) {
  if (!rows.length) return '<p class="empty">Todavía no hay canciones aquí.</p>';
  return `<div class="track-table"><div class="table-head" aria-hidden="true"><span>#</span><span>Canción</span><span>Álbum</span><span>${icon('clock')}</span><span></span></div>
    ${rows.map((entry, index) => {
      const track = trackById.get(entry.trackId);
      const title = track?.title ?? entry.label ?? 'Pista no disponible';
      const artistName = track?.artist ?? (entry.artist || (entry.trackId ? 'Biblioteca' : 'Origen Spotify'));
      const album = track && albumById.get(track.albumId);
      const active = track && track.id === currentId;
      const favorite = track && favorites.has(track.id);
      const playable = track?.audio && !(offline && track.source === 'my-cloud');
      const number = playable ? `<button type="button" class="row-play" data-action="play-row" data-index="${index}" aria-label="Reproducir ${esc(title)}"><span>${index + 1}</span>${icon('play')}</button>` : `<span class="row-number">${index + 1}</span>`;
      const options = playlist ? iconButton('more', 'Opciones de la pista en la playlist', 'playlist-item', `data-id="${esc(entry.id)}"`)
        : iconButton('more', 'Opciones de la canción', 'track-menu', `data-id="${esc(track?.id)}"`);
      const warning = trackStatus[track?.status];
      return `<div class="track-row${active ? ' current' : ''}${playable ? '' : ' unavailable'}" ${track ? `data-track="${esc(track.id)}"` : ''}>
        ${number}<div class="track-cell">${art(track)}<div><strong>${esc(title)}</strong>
        ${track ? `<a href="#artist/${esc(track.artistId)}">${esc(artistName)}</a>${warning ? `<small class="track-warning">${warning}</small>` : ''}` : `<small>${esc(artistName)} · ${entry.trackId ? 'Archivo ausente' : 'Sin coincidencia'}</small>`}</div></div>
        ${album ? `<a class="track-album" href="#album/${esc(album.id)}">${esc(album.name)}</a>` : '<span class="track-album">—</span>'}
        <span class="track-duration">${track?.duration ? time(track.duration) : '—'}</span>
        <div class="track-actions">${track && !publicDemo ? iconButton('heart', favorite ? 'Quitar de favoritos' : 'Guardar en favoritos', 'favorite', `data-id="${esc(track.id)}" aria-pressed="${Boolean(favorite)}"`, `row-heart${favorite ? ' saved' : ''}`) : ''}${options}</div></div>`;
    }).join('')}</div>`;
}
