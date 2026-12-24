import { memo, useEffect, useState, type FC, type ReactElement } from 'react';

// Components
import { Col, Row } from 'antd';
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
    id: 'persistence-v10',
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

  // The queue column: starts at Spotify's width (about 18% of the window) and can be dragged from nothing up to the full width.
  // These must be percentage strings: a plain number is read as pixels.
  const rightPanelSize = { minSize: pct(0), maxSize: pct(100), defaultSize: pct(18) };

  return (
    <>
      {/* Modals & Drawers */}
      <LanguageModal />
      <LibraryDrawer />
      <PlayingNowDrawer />
      <EditPlaylistModal />

      {/* Main Component */}
      <div className='main-container'>
        <Row
          wrap
          justify='end'
          style={{
            overflow: 'hidden',
            height: 'calc(100vh - 105px)',
          }}
        >
          <Col span={24} style={{ padding: 0 }}>
            <Navbar />
          </Col>

          <Col span={24} style={{ padding: 0, minWidth: 0 }}>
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

              <Panel id='center' minSize={pct(0)} style={{ borderRadius: 5 }}>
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
          </Col>
        </Row>
      </div>

      <footer>
        <NowPlayingBar />
      </footer>
    </>
  );
});

AppLayout.displayName = 'AppLayout';
