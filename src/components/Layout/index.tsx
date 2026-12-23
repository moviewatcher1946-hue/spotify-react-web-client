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

  // The key is versioned: any panel sizes saved by an older build are ignored, so the right column
  // (queue) gets its normal width instead of the squeezed width saved before it existed.
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: 'persistence-v3',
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

  // In v4, Panel `style` applies to an inner wrapper — min/max width there no longer
  // constrains the flex item, so unused outer width shows up as a gap. Use size props instead.
  const leftPanelSize = isTablet
    ? { minSize: pct(10), maxSize: pct(10), defaultSize: pct(10) }
    : libraryCollapsed
      ? { minSize: 85, maxSize: 85, defaultSize: 85 }
      : { minSize: 280, maxSize: pct(28), defaultSize: pct(22) };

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
          gutter={[8, 8]}
          style={{
            overflow: 'hidden',
            height: 'calc(100vh - 105px)',
          }}
        >
          <Col span={24}>
            <Navbar />
          </Col>

          <Col span={24}>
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

              <Panel id='center' style={{ borderRadius: 5 }}>
                {props.children}
              </Panel>

              {!isMobile ? <Separator className='resize-handler' /> : null}

              {/* The right column is always on desktop, as in Spotify: Now Playing, queue and details. */}
              {!isMobile ? (
                <Panel id='right' minSize={18} maxSize={32} defaultSize={24} style={{ borderRadius: 5 }}>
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
