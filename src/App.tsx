/* eslint-disable react-hooks/exhaustive-deps */
import './styles/App.scss';

// Utils
import i18next from 'i18next';
import { Suspense, lazy, memo, useCallback, useEffect, useMemo, useRef } from 'react';

// Components
import { ConfigProvider } from 'antd';
import { AppLayout } from './components/Layout';
import { Route, BrowserRouter as Router, Routes, useLocation } from 'react-router-dom';

// Redux
import { Provider } from 'react-redux';
import { uiActions } from './store/slices/ui';
import { authActions } from './store/slices/auth';
import { spotifyActions } from './store/slices/spotify';
import { PersistGate } from 'redux-persist/integration/react';
import { persistor, store, useAppDispatch, useAppSelector } from './store/store';

// Playback (Synx)
import * as player from './synx/player';

// Constants
import { PLAYLIST_DEFAULT_IMAGE } from './constants/spotify';

// Pages
import SearchContainer from './pages/Search/Container';

const Home = lazy(() => import('./pages/Home'));
const Page404 = lazy(() => import('./pages/404'));
const AlbumView = lazy(() => import('./pages/Album'));
const GenrePage = lazy(() => import('./pages/Genre'));
const BrowsePage = lazy(() => import('./pages/Browse'));
const ArtistPage = lazy(() => import('./pages/Artist'));
const PlaylistView = lazy(() => import('./pages/Playlist'));
const ArtistDiscographyPage = lazy(() => import('./pages/Discography'));

const Profile = lazy(() => import('./pages/User/Home'));
const ProfileTracks = lazy(() => import('./pages/User/Songs'));
const ProfileArtists = lazy(() => import('./pages/User/Artists'));
const ProfilePlaylists = lazy(() => import('./pages/User/Playlists'));

const SearchPage = lazy(() => import('./pages/Search/Home'));
const SearchTracks = lazy(() => import('./pages/Search/Songs'));
const LikedSongsPage = lazy(() => import('./pages/LikedSongs'));
const SearchAlbums = lazy(() => import('./pages/Search/Albums'));
const SearchPlaylist = lazy(() => import('./pages/Search/Playlists'));
const SearchPageArtists = lazy(() => import('./pages/Search/Artists'));
const RecentlySearched = lazy(() => import('./pages/Search/RecentlySearched'));

window.addEventListener('resize', () => {
  const vw = window.innerWidth;
  if (vw < 950) {
    store.dispatch(uiActions.collapseLibrary());
  }
});

const RoutesComponent = memo(() => {
  const location = useLocation();
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (container.current) {
      container.current.scrollTop = 0;
    }
  }, [location, container]);

  const routes = useMemo(
    () => [
      { path: '', element: <Home container={container} /> },
      { path: '/collection/tracks', element: <LikedSongsPage container={container} /> },
      { path: '/playlist/:playlistId', element: <PlaylistView container={container} /> },
      { path: '/album/:albumId', element: <AlbumView container={container} /> },
      { path: '/artist/:artistId/discography', element: <ArtistDiscographyPage container={container} /> },
      { path: '/artist/:artistId', element: <ArtistPage container={container} /> },
      { path: '/users/:userId/artists', element: <ProfileArtists container={container} /> },
      { path: '/users/:userId/playlists', element: <ProfilePlaylists container={container} /> },
      { path: '/users/:userId/tracks', element: <ProfileTracks container={container} /> },
      { path: '/users/:userId', element: <Profile container={container} /> },
      { path: '/genre/:genreId', element: <GenrePage /> },
      { path: '/search', element: <BrowsePage /> },
      { path: '/recent-searches', element: <RecentlySearched /> },
      {
        path: '/search/:search',
        element: <SearchContainer container={container} />,
        children: [
          { path: 'artists', element: <SearchPageArtists container={container} /> },
          { path: 'albums', element: <SearchAlbums container={container} /> },
          { path: 'playlists', element: <SearchPlaylist container={container} /> },
          { path: 'tracks', element: <SearchTracks container={container} /> },
          { path: '', element: <SearchPage container={container} /> },
        ],
      },
      { path: '*', element: <Page404 /> },
    ],
    [container]
  );

  return (
    <div className='Main-section' ref={container}>
      <div style={{ minHeight: 'calc(100vh - 230px)', width: '100%' }}>
        <Routes>
          {routes.map((route) => (
            <Route key={route.path} path={route.path} element={<Suspense>{route.element}</Suspense>}>
              {(route as any).children
                ? (route as any).children.map((child: any) => (
                    <Route
                      key={child.path}
                      path={child.path}
                      element={<Suspense>{child.element}</Suspense>}
                    />
                  ))
                : undefined}
            </Route>
          ))}
        </Routes>
      </div>
    </div>
  );
});

// The song rows, the playing animation and the highlighted track read the playback state in Spotify's shape.
// This copies the Synx player into that shape each time it changes. Every object the rows read has its id and uri.
const toSpotifyState = (s: ReturnType<typeof player.getState>) => {
  if (!s.song) return null;
  const durationMs = Math.round(s.duration * 1000);
  // The song's own cover (its embedded picture) is used straight away. The default image only shows
  // for a song that has no picture at all, never the note while the cover is still loading.
  const cover = s.song.art || s.cover || PLAYLIST_DEFAULT_IMAGE;
  const images = [{ url: cover, width: 300, height: 300 }];
  return {
    // The rows read this flag inverted: it is true while a song is playing.
    paused: s.playing,
    position: Math.round(s.position * 1000),
    duration: durationMs,
    shuffle: s.shuffle,
    repeat_mode: s.repeat === 'off' ? 0 : s.repeat === 'track' ? 1 : 2,
    context: { uri: null, metadata: {} },
    disallows: { skipping_prev: false, skipping_next: false, pausing: false, resuming: false, seeking: false },
    track_window: {
      current_track: {
        id: s.song.id,
        uri: `spotify:track:${s.song.id}`,
        name: s.song.name,
        duration_ms: durationMs,
        explicit: false,
        album: {
          id: s.song.id,
          uri: `spotify:album:${s.song.id}`,
          name: '',
          images,
          artists: [],
        },
        artists: [{ id: s.song.id, uri: `spotify:artist:${s.song.id}`, name: '' }],
      },
    },
  };
};

const RootComponent = () => {
  const dispatch = useAppDispatch();
  const language = useAppSelector((state) => state.language.language);

  useEffect(() => {
    document.documentElement.setAttribute('lang', language);
    i18next.changeLanguage(language);
  }, [language]);

  // Keeps the Spotify-shaped playback state in step with the Synx player.
  useEffect(() => {
    const push = () => {
      dispatch(spotifyActions.setState({ state: toSpotifyState(player.getState()) }));
    };
    push();
    return player.subscribe(push);
  }, [dispatch]);

  // The library, your playlists and the profile need a signed-in user. Without a Spotify login, the user comes
  // from Synx: /me is answered by the Synx shim, so this sets the user and the sidebar fills in.
  useEffect(() => {
    dispatch(authActions.fetchUser());
  }, [dispatch]);

  // Space bar plays and pauses the song, unless the user is typing in a field.
  useEffect(() => {
    const handleSpaceBar = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName?.toUpperCase() === 'INPUT') return;
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        void player.toggle();
      }
    };
    document.addEventListener('keydown', handleSpaceBar);
    return () => {
      document.removeEventListener('keydown', handleSpaceBar);
    };
  }, []);

  // Keeps the browser's right-click menu off, so the app's own track menus can open.
  useEffect(() => {
    const handleContextMenu = (e: Event) => {
      e.preventDefault();
    };
    document.addEventListener('contextmenu', handleContextMenu);
    return () => {
      document.removeEventListener('contextmenu', handleContextMenu);
    };
  }, []);

  // The player is served at /player on the Synx site, so its routes start there.
  const basename = import.meta.env.BASE_URL.replace(/\/$/, '');

  return (
    <Router basename={basename}>
      <AppLayout>
        <RoutesComponent />
      </AppLayout>
    </Router>
  );
};

function App() {
  return (
    <ConfigProvider theme={{ token: { fontFamily: 'SpotifyMixUI' } }}>
      <Provider store={store}>
        <PersistGate loading={null} persistor={persistor}>
          <RootComponent />
        </PersistGate>
      </Provider>
    </ConfigProvider>
  );
}

export default App;
