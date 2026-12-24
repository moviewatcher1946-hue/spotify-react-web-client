import { memo, useEffect, useState, type FC, type ReactElement } from 'react';

// Components
import { Navbar } from './components/Navbar';
import { Library } from './components/Library';
import { PlayingNow } from './components/NowPlaying';
import NowPlayingBar from './components/PlayingBar';
import { LanguageModal } from '../Modals/LanguageModal';
import { LibraryDrawer } from '../Drawers/LibraryDrawer';
import { PlayingNowDrawer } from '../Drawers/PlayingNowDrawer';
import { EditPlaylistModal } from '../Modals/EditPlaylistModal';
import { Group, Panel, Separator, useDefaultLayout } from 'react-resizable-panels';

// Redux
import { useAppDispatch, useAppSelector } from '../../store/store';
import { getLibraryCollapsed, uiActions } from '../../store/slices/ui';
import useIsMobile from '../../utils/isMobile';

const pct = (value: number) => `${value}%`;

export const AppLayout: FC<{ children: ReactElement }> = memo((props) => {
  const dispatch = useAppDispatch();
  const libraryCollapsed = useAppSelector(getLibraryCollapsed);

  const [isTablet, setIsTablet] = useState(false);
  const isMobile = useIsMobile();

  // The key is versioned: sizes saved by an older build are ignored.
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: 'persistence-v6',
    storage: localStorage,
    panelIds: ['left', 'center', 'right'],
  });

  useEffect(() => {
    window.onresize = () => {
      const vw = window.innerWidth;
      if (vw < 950) {
        dispatch(uiActions.collapseLibrary());
        setIsTablet(true);
      } else {
        setIsTablet(false);
      }
    };
    return () => {
      window.onresize = null;
    };
  }, [dispatch]);

  // Sizes are percentages of the window width. Panel sizes are set through these props, not through CSS styles.
  const leftPanelSize = isTablet
    ? { minSize: pct(10), maxSize: pct(10), defaultSize: pct(10) }
    : libraryCollapsed
      ? { minSize: 85, maxSize: 85, defaultSize: 85 }
      : { minSize: 280, maxSize: pct(28), defaultSize: pct(22) };

  // The queue column can be dragged between 18% and 45% of the window width, and starts at 26%.
  const rightPanelSize = { minSize: 18, maxSize: 45, defaultSize: 26 };

  return (
    <>
      {/* Modals & Drawers */}
      <LanguageModal />
      <LibraryDrawer />
      <PlayingNowDrawer />
      <EditPlaylistModal />

      {/* The whole app is one screen tall: navigation at the top, the main area in the middle that takes the
          remaining height, and the player bar at the bottom. Nothing can push the player bar off-screen. */}
      <div
        className='main-container'
        style={{ height: '100vh', width: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        <div style={{ flex: '0 0 auto', width: '100%' }}>
          <Navbar />
        </div>

        <div style={{ flex: '1 1 auto', minHeight: 0, width: '100%', overflow: 'hidden' }}>
          <Group
            orientation='horizontal'
            defaultLayout={defaultLayout}
            onLayoutChanged={onLayoutChanged}
            style={{ height: '100%', width: '100%' }}
          >
            <Panel
              id='left'
              className='mobile-hidden'
              groupResizeBehavior={libraryCollapsed ? 'preserve-pixel-size' : 'preserve-relative-size'}
              {...leftPanelSize}
              style={{ borderRadius: 5 }}
            >
              <Library />
            </Panel>

            {!isMobile ? <Separator className='resize-handler' /> : null}

            <Panel id='center' minSize={30} style={{ borderRadius: 5 }}>
              {props.children}
            </Panel>

            {!isMobile ? <Separator className='resize-handler' /> : null}

            {/* The right column is always on desktop, as in Spotify: Now Playing, queue and details. */}
            {!isMobile ? (
              <Panel id='right' {...rightPanelSize} style={{ borderRadius: 5 }}>
                <PlayingNow />
              </Panel>
            ) : null}
          </Group>
        </div>

        <footer style={{ flex: '0 0 auto', width: '100%' }}>
          <NowPlayingBar />
        </footer>
      </div>
    </>
  );
});

AppLayout.displayName = 'AppLayout';
