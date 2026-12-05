import { Player, repeatModes } from './player.js';
import { matchSpotifyPlaylist, normalize, readSpotifyExport } from './spotify-import.js';
import { art, card, esc, icon, iconButton, time, tracksTable, trackStatus } from './views.js';

const $ = (selector) => document.querySelector(selector);
const content = $('#content');
const search = $('#search');
const modal = $('#modal');
const queueModal = $('#queue-modal');
const audio = $('#audio');
const seek = $('#seek');
const toast = $('#toast');
const cloudStatus = $('#cloud-status');
const repeatButton = $('[data-action="repeat"]');
const repeatStorageKey = 'spiterfy.repeat';
const publicDemo = document.body.hasAttribute('data-public-demo');
const state = { catalog: null, user: null, favorites: new Set(), favoriteAlbums: new Set(), playlists: [], rows: [], imported: [], pending: false, limits: {}, connected: true };
const nav = [ ['home', 'Inicio', 'home'], ['search', 'Buscar', 'search'], ['library', 'Tu biblioteca', 'library'] ];
let player;
let toastTimer;
let lastPlayerTrack;
let lastPlayerState;
let lastQueueState;
let authContinuation;
let polling = false;
const pageSizes = { tracks: 60, album: 32, artist: 32 };
const formattedNumber = new Intl.NumberFormat('es-ES', { useGrouping: 'always' });

for (const node of document.querySelectorAll('[data-icon]')) node.innerHTML = icon(node.dataset.icon);

function savedRepeatMode() {
  try { return sessionStorage.getItem(repeatStorageKey); } catch { return 'off'; }
}

async function request(path, method = 'GET', body) {
  const options = { method };
  if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(`/api/v1/${path}`, options);
  if (response.status === 204) return null;
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Abre Spiterfy en la dirección del servidor privado.');
  }
  const json = await response.json();
  if (!response.ok) {
    const error = new Error(json.error ?? 'No se pudo completar la solicitud.');
    error.status = response.status;
    throw error;
  }
  return json;
}

function notify(message) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 5500);
}

function route() { return (location.hash.slice(1) || 'home').split('/'); }

function setCatalog(catalog) {
  state.catalog = catalog;
  state.trackById = new Map(catalog.tracks.map((track) => [track.id, track]));
  state.albumById = new Map(catalog.albums.map((album) => [album.id, album]));
  state.albumTracks = new Map();
  for (const track of catalog.tracks) {
    if (!state.albumTracks.has(track.albumId)) state.albumTracks.set(track.albumId, []);
    state.albumTracks.get(track.albumId).push(track.id);
  }
  const personal = !['disabled', 'locked'].includes(catalog.library.state);
  const inBrowse = (item) => (item.source === 'my-cloud') === personal;
  state.browse = { tracks: catalog.tracks.filter(inBrowse), albums: catalog.albums.filter(inBrowse), artists: catalog.artists.filter(inBrowse) };
  player?.updateTracks(state.trackById);
}

function canPlay(track) {
  return Boolean(track?.audio && (track.source !== 'my-cloud' || state.connected && state.catalog.library.state !== 'offline'));
}

function renderCloudStatus() {
  const status = state.catalog.library;
  cloudStatus.hidden = status.state === 'disabled';
  if (cloudStatus.hidden) return;
  const count = formattedNumber.format(status.count ?? 0);
  let description;
  if (!state.connected) description = 'No hay conexión con el servidor de Spiterfy.';
  else if (status.state === 'locked') description = state.user ? 'Esta cuenta no tiene acceso a la música del My Cloud Home.' : 'Inicia sesión para ver tu música personal.';
  else if (status.state === 'offline') description = `My Cloud Home está inaccesible.${status.count ? ' Se muestra el último catálogo guardado.' : ''}`;
  else if (status.scanning) description = `Escaneando la biblioteca · ${formattedNumber.format(status.checked)} archivos revisados`;
  else description = `${count} pistas indexadas${status.problems ? ` · ${status.problems} con incidencias` : ''}${status.directories ? ` · ${status.directories} carpetas inaccesibles` : ''}${status.ignored ? ` · ${status.ignored} archivos no compatibles omitidos` : ''}`;
  const action = status.state === 'locked' && !state.user ? '<button type="button" class="secondary" data-action="login">Iniciar sesión</button>'
    : status.canRefresh ? `<button type="button" class="secondary" data-action="scan-cloud" ${status.scanning || !state.connected ? 'disabled' : ''}>${status.scanning ? 'Escaneando…' : 'Actualizar biblioteca'}</button>` : '';
  const indexedAt = status.indexedAt && !status.scanning ? `<small>Último escaneo <time datetime="${esc(status.indexedAt)}">${esc(new Date(status.indexedAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' }))}</time></small>` : '';
  const html = `<div role="status"><strong>My Cloud Home</strong><span>${esc(description)}</span>${indexedAt}</div>${action}`;
  if (cloudStatus.innerHTML !== html) cloudStatus.innerHTML = html;
  cloudStatus.classList.toggle('cloud-warning', !state.connected || ['offline', 'partial'].includes(status.state));
}

async function pollCloud() {
  if (!state.catalog || state.catalog.library.state === 'disabled' || !state.user || state.pending || polling) return;
  const user = state.user;
  const before = state.catalog.library;
  const previouslyConnected = state.connected;
  polling = true;
  try {
    const status = await request('my-cloud/status');
    if (state.pending || state.user !== user) return;
    state.connected = true;
    if (status.state === 'locked' && before.state !== 'locked') {
      const { user: active } = await request('session');
      const catalog = await request('catalog');
      if (state.pending || state.user !== user) return;
      state.user = active;
      await loadLibrary();
      setCatalog(catalog);
      render();
    } else if (status.revision !== before.revision) {
      const catalog = await request('catalog');
      if (state.pending || state.user !== user) return;
      setCatalog(catalog);
      render();
    } else {
      state.catalog.library = status;
      renderCloudStatus();
      if ((status.state === 'offline') !== (before.state === 'offline') || !previouslyConnected) renderContent();
    }
  } catch {
    if (state.user !== user || state.pending) return;
    state.connected = false;
    renderCloudStatus();
    if (previouslyConnected) renderContent();
  } finally {
    polling = false;
  }
}

async function loadLibrary() {
  const library = publicDemo ? state.catalog.demoLibrary
    : state.user ? await request('library') : { favorites: [], favoriteAlbums: [], playlists: [] };
  state.favorites = new Set(library.favorites);
  state.favoriteAlbums = new Set(library.favoriteAlbums);
  state.playlists = library.playlists;
}

function renderNav() {
  const [page] = route();
  const active = ['playlist', 'favorites', 'tracks', 'album', 'artist', 'albums', 'artists'].includes(page) ? 'library' : page;
  for (const id of ['desktop-nav', 'mobile-nav']) {
    $(`#${id}`).innerHTML = nav.map(([path, label, glyph]) => `<a href="#${path}" ${active === path ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span></a>`).join('');
  }
  const playlists = state.playlists.map((playlist) => `<a class="sidebar-item" href="#playlist/${esc(playlist.id)}">${art(null)}<span>${esc(playlist.name)}</span></a>`).join('');
  $('#sidebar-lists').innerHTML = publicDemo ? playlists : `<a class="sidebar-item" href="#favorites">${art(null, 'favorite-art')}<span>Favoritos</span></a>
    ${playlists}<button class="sidebar-import" type="button" data-action="import">${icon('upload')} Importar playlist</button>`;
  $('#account-actions').innerHTML = publicDemo ? '<span class="demo-label">Demostración</span>' : state.user
    ? `<button class="account-chip" type="button" data-action="account" aria-label="Mi cuenta">${icon('user')}<span>Mi cuenta</span></button>`
    : `${state.catalog.library.registrationOpen ? '<button class="plain sign-up" type="button" data-action="register">Crear cuenta</button>' : ''}<button class="account-chip" type="button" data-action="login">${icon('user')}<span>Iniciar sesión</span></button>`;
}

function section(title, body, link = '') {
  return `<section class="catalog-section"><div class="section-heading"><h2>${title}</h2>${link}</div>${body}</section>`;
}

function showMore(kind, count, limit) {
  return count > limit ? `<button type="button" class="secondary more-results" data-action="show-more" data-kind="${kind}">Mostrar más (${limit} de ${count})</button>` : '';
}

function grid(items, kind, preview = false) {
  const limit = preview ? 4 : state.limits[kind] ?? pageSizes[kind];
  if (!items.length) return '<p class="empty">Todavía no hay resultados.</p>';
  return `<div class="cover-grid">${items.slice(0, limit).map((item) => card(item, kind, kind === 'album' ? item.description : `${item.trackCount ?? state.browse.tracks.filter((track) => track.artistId === item.id).length} canciones`)).join('')}</div>${preview ? '' : showMore(kind, items.length, limit)}`;
}

function rows(tracks) { return tracks.map(({ id }) => ({ trackId: id })); }

function table(items, playlist = false, preview = false) {
  state.rows = items;
  const limit = preview ? 20 : state.limits.tracks ?? pageSizes.tracks;
  return tracksTable(items.slice(0, limit), { trackById: state.trackById, albumById: state.albumById,
    favorites: state.favorites, publicDemo, currentId: player.current?.id, playlist, offline: !state.connected || state.catalog.library.state === 'offline' })
    + (preview ? '' : showMore('tracks', items.length, limit));
}

function pageTitle(title, detail = '') {
  return `<div class="page-title"><h1>${esc(title)}</h1>${detail ? `<p>${esc(detail)}</p>` : ''}</div>`;
}

function playAll() { return `<button type="button" class="primary" data-action="play-all">${icon('play')} Reproducir</button>`; }

function browseLinks() {
  return '<nav class="browse-links" aria-label="Explorar música"><a href="#tracks">Canciones</a><a href="#artists">Artistas</a><a href="#albums">Álbumes</a></nav>';
}

function searchPage() {
  const query = normalize(search.value);
  const { albums: allAlbums, artists: allArtists, tracks: allTracks } = state.browse;
  if (!query) return pageTitle('Buscar', 'Busca por canción, artista o álbum.')
    + browseLinks() + section('Álbumes', grid(allAlbums, 'album')) + section('Artistas', grid(allArtists, 'artist'));
  const terms = query.split(' ');
  const hasTerms = (value) => terms.every((term) => normalize(value).includes(term));
  const tracks = allTracks.filter((track) => hasTerms(`${track.title} ${track.artist} ${track.credit ?? ''} ${track.genre?.join(' ') ?? ''} ${state.albumById.get(track.albumId)?.name ?? ''}`));
  const albums = allAlbums.filter((album) => hasTerms(`${album.name} ${album.description ?? ''}`));
  const artists = allArtists.filter((artist) => hasTerms(artist.name));
  if (!tracks.length && !albums.length && !artists.length) return pageTitle('Resultados') + '<p class="empty">No hay resultados para esta búsqueda.</p>';
  return pageTitle('Resultados') + (tracks.length ? section('Canciones', table(rows(tracks))) : '')
    + (albums.length ? section('Álbumes', grid(albums, 'album')) : '') + (artists.length ? section('Artistas', grid(artists, 'artist')) : '');
}

function libraryPage() {
  if (publicDemo) return pageTitle('Tu biblioteca', 'Playlists de demostración') + browseLinks() + `<div class="library-grid">${state.playlists.map((playlist) => `<a class="library-card" href="#playlist/${esc(playlist.id)}">${art(state.trackById.get(playlist.items[0]?.trackId))}<span><strong>${esc(playlist.name)}</strong><small>${playlist.items.length} pistas</small></span>${icon('angle')}</a>`).join('')}</div>`;
  return pageTitle('Tu biblioteca') + browseLinks() + `<div class="button-row library-actions">
    <button class="primary" type="button" data-action="create">${icon('plus')} Crear playlist</button>
    <button class="secondary" type="button" data-action="import">${icon('upload')} Importar de Spotify</button></div>
    <div class="library-grid"><a href="#favorites" class="library-card">${art(null, 'favorite-art')}<span><strong>Favoritos</strong><small>${state.favorites.size} canciones · ${state.favoriteAlbums.size} álbumes</small></span>${icon('angle')}</a>
    ${state.playlists.map((playlist) => `<a class="library-card" href="#playlist/${esc(playlist.id)}">${art(state.trackById.get(playlist.items.find(({ trackId }) => trackId)?.trackId))}<span><strong>${esc(playlist.name)}</strong><small>${playlist.items.length} pistas</small></span>${icon('angle')}</a>`).join('')}</div>
    ${state.user ? '' : '<p class="empty">Inicia sesión para guardar tu biblioteca.</p>'}<p class="library-credits"><a href="#credits">Créditos y licencias</a></p>`;
}

function creditsPage() {
  if (publicDemo) return pageTitle('Créditos', 'Grabaciones breves generadas para probar el reproductor de Spiterfy.');
  return pageTitle('Créditos y licencias', 'Grabaciones de demostración y sus condiciones de uso.') + `<div class="credit-list">${state.catalog.tracks.filter((track) => track.license).map((track) => `<article>${art(track)}<div><h2>${esc(track.title)}</h2><p>${esc(track.credit)}</p><a href="${esc(track.source)}" target="_blank" rel="noreferrer">Fuente de la grabación</a> · <a href="${esc(track.licenseUrl)}" target="_blank" rel="noreferrer">${esc(track.license)}</a></div></article>`).join('')}</div>`;
}

function renderContent() {
  if (!state.catalog) return;
  const [page, id] = route();
  const { browse, catalog } = state;
  state.rows = [];
  let html;
  if (page === 'home') {
    if (publicDemo) {
      html = pageTitle('Escucha Spiterfy', 'Demostración pública con pistas generadas.') + browseLinks()
        + section('Álbumes', grid(browse.albums, 'album', true))
        + section('Canciones', playAll() + table(rows(browse.tracks), false, true));
    } else if (catalog.library.state === 'disabled') {
      html = `<section class="hero"><div class="hero-copy"><span class="hero-label">${icon('mix')} Selección de Spiterfy</span><h1>Baja el ritmo.</h1><p>Del piano al jazz, una selección para escuchar con calma.</p>${browse.tracks.length ? playAll() : ''}</div></section>
        ${section('Álbumes destacados', grid(browse.albums, 'album', true), `<a class="section-link" href="#albums">Ver álbumes ${icon('arrow')}</a>`)}
        ${section('Canciones', table(rows(browse.tracks), false, true), `<a class="section-link" href="#artists">Ver artistas ${icon('arrow')}</a>`)}`;
    } else {
      const locked = catalog.library.state === 'locked';
      html = pageTitle('Tu música', locked ? 'Grabaciones de demostración' : '') + browseLinks()
        + (browse.albums.length ? section('Álbumes', grid(browse.albums, 'album', true), `<a class="section-link" href="#albums">Ver todos ${icon('arrow')}</a>`) : '')
        + section('Canciones', table(rows(browse.tracks), false, true), `<a class="section-link" href="#tracks">Ver todas ${icon('arrow')}</a>`);
    }
  } else if (page === 'search') {
    html = searchPage();
  } else if (page === 'library') {
    html = libraryPage();
  } else if (page === 'favorites') {
    const tracks = [...state.favorites].map((key) => state.trackById.get(key)).filter(Boolean);
    const albums = [...state.favoriteAlbums].map((key) => state.albumById.get(key)).filter(Boolean);
    html = pageTitle('Favoritos') + (!state.user ? '<p class="empty">Inicia sesión para ver tus favoritos.</p>' :
      section('Canciones favoritas', tracks.length ? (tracks.some(canPlay) ? playAll() : '') + table(rows(tracks)) : '<p class="empty">Todavía no has guardado canciones.</p>')
      + section('Álbumes favoritos', albums.length ? grid(albums, 'album') : '<p class="empty">Todavía no has guardado álbumes.</p>'));
  } else if (page === 'playlist') {
    const playlist = state.playlists.find((item) => item.id === id);
    if (playlist) {
      const playable = playlist.items.filter(({ trackId }) => canPlay(state.trackById.get(trackId))).length;
      html = `<a class="breadcrumb" href="#library">Tu biblioteca</a>${pageTitle(playlist.name, `${playlist.items.length} pistas · ${playable} disponibles`)}
        <div class="button-row library-actions">${playable ? playAll() : ''}${publicDemo ? '' : '<button class="secondary" type="button" data-action="edit-playlist">Editar playlist</button>'}</div>${table(playlist.items, !publicDemo)}`;
    }
  } else if (page === 'albums' || page === 'artists') {
    html = pageTitle(page === 'albums' ? 'Álbumes' : 'Artistas') + browseLinks() + grid(browse[page], page.slice(0, -1));
  } else if (page === 'tracks') {
    html = pageTitle('Canciones') + browseLinks() + (browse.tracks.some(canPlay) ? playAll() : '') + table(rows(browse.tracks));
  } else if (page === 'album' || page === 'artist') {
    const entity = catalog[`${page}s`].find((item) => item.id === id);
    if (entity) {
      const tracks = catalog.tracks.filter((track) => track[`${page}Id`] === id);
      const saved = state.favoriteAlbums.has(id);
      const albumFavorite = page === 'album' && !publicDemo ? `<button type="button" class="secondary" data-action="favorite-album" data-id="${esc(id)}" aria-pressed="${saved}" aria-label="${saved ? 'Quitar álbum de favoritos' : 'Guardar álbum en favoritos'}">${icon('heart')} ${saved ? 'Guardado' : 'Guardar álbum'}</button>` : '';
      html = `<a class="breadcrumb" href="#${page}s">${page === 'album' ? 'Álbumes' : 'Artistas'}</a><div class="detail-heading">${art(entity)}<div>${pageTitle(entity.name, entity.description ?? 'Artista')}<div class="button-row">${tracks.some(canPlay) ? playAll() : ''}${albumFavorite}</div></div></div>${table(rows(tracks))}`;
    }
  } else if (page === 'credits') {
    html = creditsPage();
  }
  content.innerHTML = html ?? `${pageTitle('Página no disponible')}<a class="section-link" href="#home">Volver al inicio</a>`;
}

function renderPlayer() {
  const current = player.current;
  const trackState = `${current?.id}/${state.favorites.has(current?.id)}`;
  if (trackState !== lastPlayerTrack) {
    lastPlayerTrack = trackState;
    $('#player-track').innerHTML = current
      ? `${art(current)}<div><strong>${esc(current.title)}</strong><small>${esc(current.artist)}</small></div>
        ${publicDemo ? '' : iconButton('heart', state.favorites.has(current.id) ? 'Quitar pista actual de favoritos' : 'Guardar pista actual en favoritos', 'favorite', `data-id="${esc(current.id)}" aria-pressed="${state.favorites.has(current.id)}"`, state.favorites.has(current.id) ? 'saved' : '')}`
      : `${art(null)}<div><strong>Elige una canción</strong><small>Reproductor</small></div>`;
    for (const row of content.querySelectorAll('[data-track]')) row.classList.toggle('current', row.dataset.track === current?.id);
  }
  const mode = `${audio.paused}/${audio.muted}/${audio.volume === 0}`;
  if (mode !== lastPlayerState) {
    lastPlayerState = mode;
    const toggle = $('[data-action="toggle"]');
    const mute = $('[data-action="mute"]');
    const playLabel = audio.paused ? 'Reproducir' : 'Pausar';
    const muteLabel = audio.muted || audio.volume === 0 ? 'Activar sonido' : 'Silenciar';
    toggle.innerHTML = icon(audio.paused ? 'play' : 'pause');
    toggle.title = playLabel;
    toggle.setAttribute('aria-label', playLabel);
    mute.innerHTML = icon(audio.muted || audio.volume === 0 ? 'mute' : 'volume');
    mute.title = muteLabel;
    mute.setAttribute('aria-label', muteLabel);
  }
  const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
  $('[data-action="toggle"]').disabled = !player.queue.length;
  $('[data-action="previous"]').disabled = !current;
  $('[data-action="next"]').disabled = player.nextIndex() < 0;
  if (repeatButton.dataset.mode !== player.repeatMode) {
    const label = repeatModes[player.repeatMode];
    repeatButton.dataset.mode = player.repeatMode;
    repeatButton.querySelector('.repeat-label').textContent = label;
    repeatButton.setAttribute('aria-label', `Repetición · ${label}`);
    repeatButton.title = `Repetición · ${label}`;
  }
  seek.disabled = !duration || player.converting;
  seek.max = duration;
  if (!seek.matches(':active')) seek.value = audio.currentTime;
  $('#player-time').textContent = time(audio.currentTime);
  $('#player-duration').textContent = time(duration || current?.duration);
  if (queueModal.open) renderQueue();
}

function render() {
  renderNav();
  renderCloudStatus();
  renderContent();
  renderPlayer();
}

function startRows(index) {
  const entries = state.rows.map(({ trackId }, row) => ({ trackId, row })).filter(({ trackId }) => canPlay(state.trackById.get(trackId)));
  const start = index === undefined ? 0 : entries.findIndex(({ row }) => row === index);
  if (entries.length && start >= 0) player.start(entries.map(({ trackId }) => trackId), start, { playlist: route()[0] === 'playlist' });
}

function showModal(title, html) {
  modal.innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${esc(title)}</h2>${iconButton('closer', 'Cerrar', 'close')}</div>${html}<p class="form-error" role="alert" hidden></p>`;
  if (!modal.open) modal.showModal();
  modal.querySelector('[autofocus]')?.focus();
}

function showRepeat() {
  const labels = { off: 'Desactivar repetición', track: 'Repetir canción', playlist: 'Repetir playlist', album: 'Repetir álbum' };
  const detail = player.repeatMode === 'playlist' && !player.hasPlaylist ? '<p>Reproduce una canción desde una playlist para activar su ciclo.</p>' : '';
  showModal('Repetición', `<div class="dialog-actions">${Object.entries(labels).map(([mode, label]) => {
    const selected = player.repeatMode === mode;
    return `<button class="action-line repeat-option" type="button" data-action="repeat-mode" data-mode="${mode}" aria-pressed="${selected}" ${selected ? 'autofocus' : ''}>${icon(selected ? 'check' : 'repeat')} ${label}</button>`;
  }).join('')}</div>${detail}`);
}

function showAuth(register, next = authContinuation) {
  const canRegister = state.catalog.library.registrationOpen;
  register = register && canRegister;
  authContinuation = next;
  showModal(register ? 'Crear cuenta' : 'Iniciar sesión', `<form class="modal-form" data-form="${register ? 'register' : 'login'}">
    <label>Correo electrónico<input name="email" type="email" autocomplete="email" maxlength="254" required autofocus></label>
    <label>Contraseña<input name="password" type="password" autocomplete="${register ? 'new-password' : 'current-password'}" minlength="8" maxlength="128" required></label>
    ${register ? '<small class="muted">Usa al menos 8 caracteres.</small>' : ''}<button class="primary" type="submit">${register ? 'Crear cuenta' : 'Entrar'}</button></form>
    ${canRegister ? `<button class="plain dialog-switch" type="button" data-action="${register ? 'login' : 'register'}">${register ? 'Ya tengo cuenta' : 'Crear una cuenta'}</button>` : ''}`);
}

function requireAccount(next) {
  if (state.user) return next();
  return showAuth(false, next);
}

function playlistEditor(playlist) {
  if (playlist) {
    showModal('Editar playlist', `<form class="modal-form" data-form="rename"><label>Nombre<input name="name" maxlength="120" value="${esc(playlist.name)}" required autofocus></label>
      <button class="primary" type="submit">Guardar cambios</button></form><button class="plain danger dialog-switch" type="button" data-action="confirm-delete">Eliminar playlist</button>`);
  } else {
    showModal('Crear playlist', '<form class="modal-form" data-form="create"><label>Nombre<input name="name" maxlength="120" required autofocus></label><button class="primary" type="submit">Crear playlist</button></form>');
  }
}

function trackMenu(track) {
  if (!track) return;
  const album = state.albumById.get(track.albumId);
  const details = [album?.name, track.trackNumber ? `Pista ${track.trackNumber}` : '', track.discNumber ? `Disco ${track.discNumber}` : '',
    ...(track.genre ?? []), track.converted ? 'Conversión a MP3 en directo' : '', trackStatus[track.status]].filter(Boolean).join(' · ');
  showModal(track.title, `${details ? `<p>${esc(details)}</p>` : ''}<div class="dialog-actions">
    ${canPlay(track) ? `<button class="action-line" type="button" data-action="add-queue" data-id="${esc(track.id)}">${icon('queue')} Añadir a la cola</button>` : ''}
    ${publicDemo ? '' : `<button class="action-line" type="button" data-action="add-playlist" data-id="${esc(track.id)}">${icon('plus')} Añadir a una playlist</button>`}
    ${track.license ? `<a class="action-line" href="#credits">${icon('disc')} Créditos y licencias</a>` : ''}</div>`);
}

function addToPlaylist(trackId) {
  showModal('Añadir a una playlist', `<form class="modal-form" data-form="add-track" data-id="${esc(trackId)}">
    ${state.playlists.length ? `<label>Playlist<select name="playlist" autofocus>${state.playlists.map((playlist) => `<option value="${esc(playlist.id)}">${esc(playlist.name)}</option>`).join('')}</select></label>`
      : '<label>Nombre de la nueva playlist<input name="name" maxlength="120" required autofocus></label>'}
    <button class="primary" type="submit">${state.playlists.length ? 'Añadir canción' : 'Crear y añadir canción'}</button></form>`);
}

function showImport() {
  state.imported = [];
  showModal('Importar de Spotify', `<p>Extrae el archivo de playlists del ZIP de datos de tu cuenta de Spotify y selecciona su JSON.</p>
    <p><a href="https://support.spotify.com/es/article/understanding-your-data/" target="_blank" rel="noreferrer">Cómo descargar tus datos de Spotify</a></p>
    <form class="modal-form" data-form="import"><label>Archivo de playlists<input id="spotify-file" type="file" accept=".json,application/json" required></label>
    <div id="import-preview"></div><button class="primary" type="submit" disabled>Guardar playlist</button></form>`);
}

function previewImport(index = 0) {
  const playlist = state.imported[index];
  const target = $('#import-preview');
  if (!target.querySelector('select')) {
    target.innerHTML = `<label>Playlist del archivo<select id="spotify-playlist" name="playlist">${state.imported.map(({ name }, i) => `<option value="${i}">${esc(name)}</option>`).join('')}</select></label><div id="import-result"></div>`;
  }
  const result = $('#import-result');
  const submit = modal.querySelector('button[type="submit"]');
  result.replaceChildren();
  submit.disabled = true;
  const matches = matchSpotifyPlaylist(playlist, state.catalog);
  const playable = matches.filter(({ trackId }) => canPlay(state.trackById.get(trackId))).length;
  result.innerHTML = `<p>${playable} de ${matches.length} ${matches.length === 1 ? 'pista disponible' : 'pistas disponibles'}.${playable < matches.length ? ' Las demás se guardarán en su posición.' : ''}</p>
    ${matches.length ? `<ol class="import-matches">${matches.map((item) => `<li>${esc(item.label)} <small>${item.trackId ? canPlay(state.trackById.get(item.trackId)) ? 'Disponible' : 'Coincidencia sin audio disponible' : item.ambiguous ? 'Coincidencia ambigua' : 'Sin coincidencia'}</small></li>`).join('')}</ol>` : ''}`;
  submit.disabled = false;
}

async function readFile(file) {
  const preview = $('#import-preview');
  const submit = modal.querySelector('button[type="submit"]');
  preview.replaceChildren();
  state.imported = [];
  submit.disabled = true;
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) throw new Error('El archivo supera los 5 MB. Separa las playlists en archivos más pequeños.');
  const contents = await file.text();
  if ($('#import-preview') !== preview || $('#spotify-file')?.files[0] !== file) return;
  state.imported = readSpotifyExport(contents);
  previewImport();
}

function showPlaylistItem(playlist, songId) {
  const index = playlist.items.findIndex((entry) => entry.id === songId);
  if (index < 0) return;
  const item = playlist.items[index];
  const track = state.trackById.get(item.trackId);
  const controls = [[-1, 'Subir en la playlist', 'up'], [1, 'Bajar en la playlist', 'down']];
  showModal(track?.title ?? item.label ?? 'Pista no disponible', `<div class="dialog-actions">
    ${controls.map(([direction, label, glyph]) => `<button class="action-line" type="button" data-action="move" data-direction="${direction}" data-id="${esc(songId)}" ${index + direction < 0 || index + direction >= playlist.items.length ? 'disabled' : ''}>${icon(glyph)} ${label}</button>`).join('')}
    ${canPlay(track) ? `<button class="action-line" type="button" data-action="add-queue" data-id="${esc(track.id)}">${icon('queue')} Añadir a la cola</button>` : ''}
    <button class="action-line danger" type="button" data-action="remove-item" data-id="${esc(songId)}">${icon('trash')} Quitar de la playlist</button></div>`);
}

function renderQueue() {
  const signature = JSON.stringify([player.index, player.queue, [...player.failed], Boolean(player.albumQueue), state.connected, state.catalog.library.state === 'offline']);
  if (signature === lastQueueState) return;
  lastQueueState = signature;
  const start = Math.max(0, player.index - 8);
  const end = start + 80;
  queueModal.innerHTML = `<div class="dialog-heading"><h2 id="queue-title">Cola de reproducción</h2>${iconButton('closer', 'Cerrar cola', 'close-queue')}</div>
    ${player.albumQueue ? '<p>Orden del álbum en repetición</p>' : ''}
    ${player.queue.length ? `${start || end < player.queue.length ? `<p>${player.queue.length} pistas en cola</p>` : ''}<ol class="queue-list">${player.queue.slice(start, end).map(({ id: trackId }, offset) => {
      const index = start + offset;
      const track = state.trackById.get(trackId);
      return `<li ${player.index === index ? 'class="current"' : ''}><button class="queue-track" type="button" data-action="queue-play" data-index="${index}" ${canPlay(track) ? '' : 'disabled'}>${art(track)}<span><strong>${esc(track.title)}</strong><small>${player.failed.has(trackId) ? 'No disponible' : esc(track.artist)}</small></span></button>
      ${player.index === index ? '<span class="queue-status">Actual</span>' : player.albumQueue ? '' : iconButton('closer', 'Quitar de la cola', 'queue-remove', `data-index="${index}"`)}</li>`;
    }).join('')}</ol>` : '<p class="empty">Reproduce una canción o añade pistas a la cola.</p>'}`;
}

function showError(error) {
  const message = modal.open ? modal.querySelector('.form-error') : null;
  if (!message) return notify(error.message);
  message.textContent = error.message;
  message.hidden = false;
}

async function save(work) {
  if (state.pending) return;
  state.pending = true;
  const button = modal.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    await work();
  } catch (error) {
    if (error.status === 401 && state.user) {
      state.user = null;
      hidePrivateMusic();
      await loadLibrary();
      render();
      showAuth(false);
    }
    showError(error);
  } finally {
    state.pending = false;
    if (button?.isConnected) button.disabled = false;
  }
}

function hidePrivateMusic() {
  const { catalog } = state;
  if (catalog.library.state === 'disabled') return;
  setCatalog({ ...catalog, library: { state: 'locked', registrationOpen: catalog.library.registrationOpen },
    tracks: catalog.tracks.filter((track) => track.source !== 'my-cloud'),
    albums: catalog.albums.filter((album) => album.source !== 'my-cloud'),
    artists: catalog.artists.filter((artist) => artist.source !== 'my-cloud') });
}

function upsertPlaylist(item) {
  const existing = state.playlists.findIndex(({ id }) => id === item.id);
  if (existing < 0) state.playlists.unshift(item);
  else state.playlists[existing] = item;
}

function openPlaylist(item) {
  upsertPlaylist(item);
  modal.close();
  location.hash = `playlist/${item.id}`;
  render();
}

function activePlaylist() {
  const [page, id] = route();
  return page === 'playlist' ? state.playlists.find((item) => item.id === id) : undefined;
}

function favorite(id, isAlbum = false) {
  return requireAccount(() => save(async () => {
    const items = isAlbum ? state.favoriteAlbums : state.favorites;
    const had = items.has(id);
    await request(`${isAlbum ? 'favorite-albums' : 'favorites'}/${id}`, had ? 'DELETE' : 'PUT');
    if (had) items.delete(id);
    else items.add(id);
    render();
    notify(had ? 'Eliminado de favoritos.' : 'Añadido a favoritos.');
  }));
}

const actions = {
  previous: () => player.previous(), next: () => player.next(), toggle: () => player.toggle(),
  repeat: showRepeat,
  'repeat-mode': ({ mode }) => {
    player.setRepeatMode(mode);
    try { sessionStorage.setItem(repeatStorageKey, player.repeatMode); } catch { /* Playback remains available without storage. */ }
    modal.close();
    repeatButton.focus();
    if (mode === 'playlist' && !player.hasPlaylist) notify('Reproduce desde una playlist para activar su repetición.');
  },
  mute: () => { if (!audio.volume) { audio.volume = 0.8; $('#volume').value = 0.8; } else audio.muted = !audio.muted; },
  'play-all': () => startRows(), 'play-row': ({ index }) => startRows(Number(index)),
  'add-queue': ({ id }) => { if (canPlay(state.trackById.get(id))) player.add(id); modal.close(); },
  'show-more': ({ kind }) => {
    const size = pageSizes[kind];
    if (!size) return;
    state.limits[kind] = (state.limits[kind] ?? size) + size;
    renderContent();
  },
  'scan-cloud': () => save(async () => {
    state.catalog.library = await request('my-cloud/refresh', 'POST');
    renderCloudStatus();
  }),
  'queue-remove': ({ index }) => player.remove(Number(index)), 'queue-play': ({ index }) => player.select(Number(index)),
  queue: () => { renderQueue(); queueModal.showModal(); }, 'close-queue': () => queueModal.close(),
  close: () => { authContinuation = undefined; modal.close(); },
  login: () => showAuth(false), register: () => showAuth(true),
  account: () => showModal('Mi cuenta', `<p class="account-email">${esc(state.user?.email)}</p>${state.user?.role === 'admin' ? '<p>Administrador de la biblioteca</p>' : ''}<button class="secondary" type="button" data-action="logout">Cerrar sesión</button>`),
  logout: () => save(async () => {
    await request('auth/logout', 'POST');
    state.user = null;
    hidePrivateMusic();
    await loadLibrary();
    modal.close();
    if (route()[0] === 'playlist') location.hash = 'library';
    render();
    notify('Sesión cerrada.');
  }),
  create: () => requireAccount(() => playlistEditor()), import: () => requireAccount(showImport),
  favorite: ({ id }) => favorite(id), 'track-menu': ({ id }) => trackMenu(state.trackById.get(id)),
  'favorite-album': ({ id }) => favorite(id, true),
  'add-playlist': ({ id }) => requireAccount(() => addToPlaylist(id)),
  'edit-playlist': () => { const playlist = activePlaylist(); if (playlist) playlistEditor(playlist); },
  'confirm-delete': () => {
    const playlist = activePlaylist();
    if (playlist) showModal('Eliminar playlist', `<p>Se eliminará «${esc(playlist.name)}» de tu biblioteca.</p><div class="button-row"><button class="danger-button" type="button" data-action="delete-playlist">Eliminar</button><button class="secondary" type="button" data-action="close">Cancelar</button></div>`);
  },
  'delete-playlist': () => save(async () => {
    const playlist = activePlaylist();
    if (!playlist) return;
    await request(`playlists/${playlist.id}`, 'DELETE');
    state.playlists = state.playlists.filter(({ id }) => id !== playlist.id);
    modal.close();
    location.hash = 'library';
    notify('Playlist eliminada.');
    render();
  }),
  'playlist-item': ({ id }) => { const playlist = activePlaylist(); if (playlist) showPlaylistItem(playlist, id); },
  move: ({ id, direction }) => save(async () => {
    const playlist = activePlaylist();
    if (!playlist) return;
    const itemIds = playlist.items.map((item) => item.id);
    const index = itemIds.indexOf(id);
    const target = index + Number(direction);
    if (index < 0 || target < 0 || target >= itemIds.length) return;
    [itemIds[index], itemIds[target]] = [itemIds[target], itemIds[index]];
    const result = await request(`playlists/${playlist.id}/order`, 'PUT', { itemIds });
    upsertPlaylist(result);
    render();
    showPlaylistItem(result, id);
  }),
  'remove-item': ({ id }) => save(async () => {
    const playlist = activePlaylist();
    if (!playlist) return;
    upsertPlaylist(await request(`playlists/${playlist.id}/items/${id}`, 'DELETE'));
    modal.close();
    render();
    notify('Pista quitada de la playlist.');
  }),
};

async function submit(form) {
  const data = Object.fromEntries(new FormData(form));
  const operation = form.dataset.form;
  if (operation === 'login' || operation === 'register') {
    const { user } = await request(`auth/${operation}`, 'POST', data);
    state.user = user;
    const [catalog] = await Promise.all([request('catalog'), loadLibrary()]);
    state.connected = true;
    setCatalog(catalog);
    const next = authContinuation;
    authContinuation = undefined;
    modal.close();
    render();
    notify(operation === 'register' ? 'Cuenta creada.' : 'Sesión iniciada.');
    if (next) setTimeout(next, 0);
  } else if (operation === 'create') {
    openPlaylist(await request('playlists', 'POST', data));
  } else if (operation === 'rename') {
    const playlist = activePlaylist();
    if (playlist) openPlaylist(await request(`playlists/${playlist.id}`, 'PATCH', data));
  } else if (operation === 'add-track') {
    const item = { trackId: form.dataset.id };
    if (data.playlist) {
      upsertPlaylist(await request(`playlists/${data.playlist}/items`, 'POST', item));
      modal.close();
      render();
    } else {
      openPlaylist(await request('playlists', 'POST', { name: data.name, items: [item] }));
    }
    notify('Canción añadida a la playlist.');
  } else if (operation === 'import') {
    const playlist = state.imported[Number(data.playlist)];
    if (!playlist) throw new Error('Selecciona una playlist.');
    const items = matchSpotifyPlaylist(playlist, state.catalog);
    openPlaylist(await request('playlists', 'POST', { name: playlist.name, items }));
    notify('Playlist de Spotify importada.');
  }
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (button && player) actions[button.dataset.action]?.(button.dataset);
  const anchor = event.target.closest('a[href^="#"]');
  if (anchor && modal.open) modal.close();
  if (event.target.closest('.skip-link')) {
    event.preventDefault();
    content.focus();
  }
  if (anchor?.getAttribute('href') === '#search') search.focus();
});

document.addEventListener('error', (event) => {
  if (event.target.matches?.('img[data-cover]')) event.target.hidden = true;
}, true);

modal.addEventListener('cancel', (event) => {
  if (state.pending) event.preventDefault();
  else authContinuation = undefined;
});

modal.addEventListener('submit', (event) => {
  event.preventDefault();
  const error = modal.querySelector('.form-error');
  if (error) error.hidden = true;
  save(() => submit(event.target));
});

modal.addEventListener('change', (event) => {
  const error = modal.querySelector('.form-error');
  if (error) error.hidden = true;
  if (event.target.id === 'spotify-file') readFile(event.target.files[0]).catch(showError);
  if (event.target.id === 'spotify-playlist') {
    try { previewImport(Number(event.target.value)); } catch (err) { showError(err); }
  }
});

window.addEventListener('hashchange', () => {
  if (modal.open && !state.pending) modal.close();
  if (route()[0] === 'search' && !search.matches(':focus')) search.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  state.limits = {};
  if (player) render();
});

search.closest('form').addEventListener('submit', (event) => event.preventDefault());
search.addEventListener('input', () => {
  state.limits = {};
  if (route()[0] !== 'search') location.hash = 'search';
  else renderContent();
});
seek.addEventListener('input', () => { audio.currentTime = Number(seek.value); });
$('#volume').addEventListener('input', (event) => { audio.volume = Number(event.target.value); audio.muted = false; });

try {
  const [catalog, { user }] = publicDemo
    ? [(await import('./demo-catalog.js')).demoCatalog, { user: null }]
    : await Promise.all([request('catalog'), request('session')]);
  state.user = user;
  setCatalog(catalog);
  player = new Player(audio, state.trackById, renderPlayer, notify, {
    repeatMode: savedRepeatMode(), albumTracks: (id) => state.albumTracks.get(id) ?? [], canPlay,
  });
  await loadLibrary();
  render();
  if (!publicDemo) {
    setInterval(pollCloud, 6000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pollCloud(); });
  }
} catch (error) {
  content.innerHTML = `<p class="empty">No se pudo iniciar Spiterfy. ${esc(error.message)}</p>`;
}
