export const demoCatalog = {
  "artists": [
    {
      "id": "spiterfy",
      "name": "Spiterfy",
      "art": "piano"
    }
  ],
  "albums": [
    {
      "id": "luz",
      "name": "Primera luz",
      "description": "Pistas de demostración",
      "art": "desert"
    },
    {
      "id": "orilla",
      "name": "La orilla",
      "description": "Pistas de demostración",
      "art": "ocean"
    }
  ],
  "tracks": [
    {
      "id": "alba",
      "title": "Alba",
      "artistId": "spiterfy",
      "artist": "Spiterfy",
      "albumId": "luz",
      "art": "desert",
      "duration": 10,
      "audio": "media/demo/alba.wav",
      "mime": "audio/wav"
    },
    {
      "id": "reflejos",
      "title": "Reflejos",
      "artistId": "spiterfy",
      "artist": "Spiterfy",
      "albumId": "luz",
      "art": "desert",
      "duration": 10,
      "audio": "media/demo/reflejos.wav",
      "mime": "audio/wav"
    },
    {
      "id": "marea",
      "title": "Marea",
      "artistId": "spiterfy",
      "artist": "Spiterfy",
      "albumId": "orilla",
      "art": "ocean",
      "duration": 10,
      "audio": "media/demo/marea.wav",
      "mime": "audio/wav"
    },
    {
      "id": "sal",
      "title": "Sal",
      "artistId": "spiterfy",
      "artist": "Spiterfy",
      "albumId": "orilla",
      "art": "ocean",
      "duration": 10,
      "audio": "media/demo/sal.wav",
      "mime": "audio/wav"
    }
  ],
  "demoLibrary": {
    "favorites": [],
    "favoriteAlbums": [],
    "playlists": [
      {
        "id": "muestra",
        "name": "Escucha de muestra",
        "items": [
          {
            "id": "muestra-0",
            "trackId": "alba"
          },
          {
            "id": "muestra-1",
            "trackId": "marea"
          },
          {
            "id": "muestra-2",
            "trackId": "reflejos"
          }
        ]
      }
    ]
  },
  "library": {
    "state": "disabled",
    "registrationOpen": false
  }
};
