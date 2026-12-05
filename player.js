export const repeatModes = Object.freeze({ off: 'Desactivada', track: 'Canción', playlist: 'Playlist', album: 'Álbum' });

export class Player {
  constructor(audio, tracks, refresh, notify, { repeatMode = 'off', albumTracks = () => [], canPlay = (track) => Boolean(track?.audio) } = {}) {
    this.audio = audio;
    this.tracks = tracks;
    this.refresh = refresh;
    this.notify = notify;
    this.mainQueue = { entries: [], index: -1 };
    this.albumQueue = null;
    this.repeatMode = Object.hasOwn(repeatModes, repeatMode) ? repeatMode : 'off';
    this.albumTracks = albumTracks;
    this.canPlay = canPlay;
    this.failed = new Set();
    this.converting = false;
    audio.volume = 0.8;
    for (const event of ['play', 'pause', 'timeupdate', 'durationchange', 'loadedmetadata', 'volumechange']) {
      audio.addEventListener(event, refresh);
    }
    audio.addEventListener('ended', () => this.finishTrack());
    audio.addEventListener('error', () => this.handleError(this.current));
  }

  get playbackQueue() { return this.albumQueue ?? this.mainQueue; }
  get queue() { return this.playbackQueue.entries; }
  get index() { return this.playbackQueue.index; }
  get current() { return this.tracks.get(this.queue[this.index]?.id); }
  get hasPlaylist() { return this.mainQueue.entries.some((entry) => entry.playlist); }

  clear() {
    this.mainQueue = { entries: [], index: -1 };
    this.albumQueue = null;
    this.failed.clear();
    this.converting = false;
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.refresh();
  }

  updateTracks(tracks) {
    const active = this.current?.id;
    this.tracks = tracks;
    if (active && !tracks.has(active)) return this.clear();
    for (const queue of [this.mainQueue, this.albumQueue].filter(Boolean)) {
      const currentEntry = queue.entries[queue.index];
      const priorIndex = queue.entries.slice(0, Math.max(0, queue.index)).filter(({ id }) => tracks.has(id)).length - 1;
      queue.entries = queue.entries.filter(({ id }) => tracks.has(id));
      queue.index = currentEntry && tracks.has(currentEntry.id) ? queue.entries.indexOf(currentEntry) : priorIndex;
    }
  }

  start(ids, index = 0, { playlist = false } = {}) {
    this.mainQueue = { entries: ids.map((id) => ({ id, playlist })), index };
    this.albumQueue = this.repeatMode === 'album' ? this.buildAlbumQueue(ids[index]) : null;
    this.failed.clear();
    this.select(this.index);
  }

  buildAlbumQueue(currentId) {
    const track = this.tracks.get(currentId);
    if (!track?.albumId) return null;
    const entries = this.albumTracks(track.albumId).map((id) => ({ id }));
    const index = entries.findIndex(({ id }) => id === currentId);
    return index < 0 ? null : { entries, index };
  }

  setRepeatMode(mode) {
    if (!Object.hasOwn(repeatModes, mode) || mode === this.repeatMode) return;
    const currentId = this.current?.id;
    if (this.albumQueue) {
      const { entries, index } = this.mainQueue;
      if (entries[index]?.id !== currentId) {
        const existing = entries.findIndex(({ id }) => id === currentId);
        if (existing < 0) entries.splice(index + 1, 0, { id: currentId });
        this.mainQueue.index = existing < 0 ? index + 1 : existing;
      }
      this.albumQueue = null;
    }
    this.repeatMode = mode;
    if (mode === 'album') this.albumQueue = this.buildAlbumQueue(currentId);
    this.refresh();
  }

  add(id) {
    if (!this.tracks.get(id)?.audio) return;
    this.mainQueue.entries.push({ id });
    this.refresh();
    this.notify(this.albumQueue ? 'Añadida a la cola para después de la repetición del álbum.' : 'Añadida a la cola.');
  }

  remove(index) {
    if (this.albumQueue || index === this.index || index < 0 || index >= this.queue.length) return;
    this.queue.splice(index, 1);
    if (index < this.index) this.mainQueue.index--;
    this.refresh();
  }

  select(index) {
    const track = this.tracks.get(this.queue[index]?.id);
    if (!this.canPlay(track)) return;
    this.playbackQueue.index = index;
    const useFallback = track.audioFallback && track.mime && !this.audio.canPlayType(track.mime);
    this.converting = Boolean(useFallback || track.converted);
    this.audio.src = useFallback ? track.audioFallback : track.audio;
    this.refresh();
    this.resume();
  }

  resume() {
    const track = this.current;
    const source = this.audio.src;
    this.audio.play().catch((error) => {
      if (track?.id !== this.current?.id || source !== this.audio.src || error.name === 'AbortError') return;
      if (this.audio.error) this.handleError(this.current);
      else this.notify('Pulsa reproducir para iniciar el audio.');
    });
  }

  handleError(track) {
    if (track?.audioFallback && !this.converting && [3, 4].includes(this.audio.error?.code)) {
      this.converting = true;
      this.audio.src = track.audioFallback;
      this.refresh();
      this.resume();
      return;
    }
    this.unavailable(track);
  }

  unavailable(track) {
    if (!track || this.failed.has(track.id)) return;
    this.failed.add(track.id);
    this.notify(`No se puede reproducir «${track.title}».`);
    if (track.source !== 'my-cloud') this.next();
    this.refresh();
  }

  previous() {
    if ((this.audio.currentTime > 3 || this.index === 0) && this.converting) this.select(this.index);
    else if (this.audio.currentTime > 3 || this.index === 0) this.audio.currentTime = 0;
    else if (this.index > 0) this.select(this.index - 1);
  }

  nextIndex() {
    const playlist = this.repeatMode === 'playlist' && this.hasPlaylist;
    const eligible = ({ id, playlist: fromPlaylist }) => (!playlist || fromPlaylist) && !this.failed.has(id) && this.canPlay(this.tracks.get(id));
    const ahead = this.queue.findIndex((entry, index) => index > this.index && eligible(entry));
    if (ahead >= 0 || (!playlist && !this.albumQueue)) return ahead;
    return this.queue.findIndex(eligible);
  }

  next() {
    const index = this.nextIndex();
    if (index >= 0) this.select(index);
  }

  finishTrack() {
    if (this.repeatMode !== 'track' || !this.canPlay(this.current) || this.failed.has(this.current?.id)) return this.next();
    if (this.converting) return this.select(this.index);
    this.audio.currentTime = 0;
    this.resume();
  }

  toggle() {
    if (!this.audio.paused) return this.audio.pause();
    if (!this.current) return this.next();
    if (this.audio.ended && this.converting) return this.select(this.index);
    if (this.audio.ended) this.audio.currentTime = 0;
    if (this.audio.error) {
      this.failed.delete(this.current.id);
      return this.select(this.index);
    }
    this.resume();
  }
}
