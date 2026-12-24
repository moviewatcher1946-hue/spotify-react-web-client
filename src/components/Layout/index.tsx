import { memo, useEffect, useState, type FC, type ReactElement } from 'react';
import { useSelector } from 'react-redux';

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
import { getLibraryCollapsed, isRightLayoutOpen, uiActions } from '../../store/slices/ui';
import useIsMobile from '../../utils/isMobile';

const pct = (value: number) => `${value}%`;

export const AppLayout: FC<{ children: ReactElement }> = memo((props) => {
  const dispatch = useAppDispatch();
  const libraryCollapsed = useAppSelector(getLibraryCollapsed);
  const rightOpen = useSelector(isRightLayoutOpen);

  const [isTablet, setIsTablet] = useState(false);
  const isMobile = useIsMobile();

  // The layout key changes with the queue state, so each state keeps its own saved sizes.
  const showRight = rightOpen && !isMobile;
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: showRight ? 'persistence-v11-queue' : 'persistence-v11-full',
    storage: localStorage,
    panelIds: showRight ? ['left', 'center', 'right'] : ['left', 'center'],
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

  // The queue column is locked at Spotify's width: 18% of the window. It cannot be dragged.
  const rightPanelSize = { minSize: pct(18), maxSize: pct(18), defaultSize: pct(18) };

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
              key={showRight ? 'with-queue' : 'full'}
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

              {/* The queue column: fixed at 18%, shown only while the queue (or details, or devices) is open.
                  No divider is drawn in front of it, so it cannot be dragged. */}
              {showRight ? (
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
