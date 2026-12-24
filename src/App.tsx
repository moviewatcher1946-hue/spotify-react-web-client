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
import { yourLibraryActions } from './store/slices/yourLibrary';
import { queueActions } from './store/slices/queue';
import { PersistGate } from 'redux-persist/integration/react';
import { persistor, store, useAppDispatch, useAppSelector } from './store/store';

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

const RootComponent = () => {
  const dispatch = useAppDispatch();
  const language = useAppSelector((state) => state.language.language);

  useEffect(() => {
    document.documentElement.setAttribute('lang', language);
    i18next.changeLanguage(language);
  }, [language]);

  // The library, your playlists and the profile need a signed-in user. Without a Spotify login, the user comes
  // from Synx: /me is answered by the Synx shim, so this sets the user and the sidebar fills in.
  useEffect(() => {
    dispatch(authActions.fetchUser());
  }, [dispatch]);

  // Everything updates live: when the library changes (upload, delete, new artist photo, playlist edit),
  // the sidebar, albums, artists, playlists and the queue reload without a page refresh.
  useEffect(() => {
    const refresh = () => {
      dispatch(yourLibraryActions.fetchMyAlbums());
      dispatch(yourLibraryActions.fetchMyArtists());
      dispatch(yourLibraryActions.fetchMyPlaylists());
      dispatch(queueActions.fetchQueue());
    };
    window.addEventListener('synx-library-changed', refresh);
    return () => window.removeEventListener('synx-library-changed', refresh);
  }, [dispatch]);

  // Space bar plays and pauses the song, unless the user is typing in a field.
  useEffect(() => {
    const handleSpaceBar = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.tagName?.toUpperCase() === 'INPUT') return;
      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        void import('./synx/player').then((player) => player.toggle());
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
