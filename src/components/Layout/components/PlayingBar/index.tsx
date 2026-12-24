import { useEffect, useState } from 'react';

import SongDetails from './SongDetails';
import PlayControls from './PlayControls';
import ExtraControlButtons from './ExtraButtons';
import NowPlayingBarMobile from './mobilePlayer';
import { MobileMenu } from './mobileMenu';
import { SynxKeyModal } from '../../../Modals/SynxKeyModal';
import { SettingsModal } from '../../../Modals/SettingsModal';
import { SoundModal } from '../../../Modals/SoundModal';
import { LibraryModal } from '../../../Modals/LibraryModal';
import { SongsModal } from '../../../Modals/SongsModal';

// Connects the Synx player to the store these controls read.
import '../../../../synx/bridge';

// The bottom bar: song, play controls and extra controls, from the original layout.
const NowPlayingBar = () => {
  const [keyOpen, setKeyOpen] = useState(false);

  // Any "Log in" button in the app opens the Synx key dialog.
  useEffect(() => {
    const open = () => setKeyOpen(true);
    window.addEventListener('synx-open-key', open);
    return () => window.removeEventListener('synx-open-key', open);
  }, []);

  return (
    <>
      <SynxKeyModal open={keyOpen} onClose={() => setKeyOpen(false)} />
      <SettingsModal />
      <SoundModal />
      <LibraryModal />
      <SongsModal />

      <div className='w-full bg-black p-4 flex items-center justify-between h-full mobile-hidden'>
        <SongDetails />
        <PlayControls />
        <ExtraControlButtons />
      </div>

      <div className='mobile-bar'>
        <NowPlayingBarMobile />
        <MobileMenu />
      </div>
    </>
  );
};

export default NowPlayingBar;
