import { useEffect, useState, useSyncExternalStore } from 'react';

// Components
import { Slider } from '../../../Slider';
import { SynxKeyModal } from '../../../Modals/SynxKeyModal';
import { Pause, Play, SkipBack, SkipNext } from '../../../Icons';

// Utils
import { msToTime } from '../../../../utils';

// Playback (Synx)
import * as player from '../../../../synx/player';
import { getKey } from '../../../../synx/client';

const usePlayer = () => useSyncExternalStore(player.subscribe, player.getState);

// The bottom bar: the current song, play controls, progress, and volume.
const NowPlayingBar = () => {
  const s = usePlayer();
  const [keyOpen, setKeyOpen] = useState(false);
  const [dragging, setDragging] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Any "Log in" button in the app opens this key dialog.
  useEffect(() => {
    const open = () => setKeyOpen(true);
    window.addEventListener('synx-open-key', open);
    return () => window.removeEventListener('synx-open-key', open);
  }, []);

  // Runs a player action and shows any error in the bar.
  const run = (action: () => Promise<void>) => {
    setError(null);
    action().catch((e: Error) => setError(e.message));
  };

  const hasKey = !!getKey();
  const progress = s.duration ? (dragging ?? s.position / s.duration) : 0;

  return (
    <>
      <SynxKeyModal open={keyOpen} onClose={() => setKeyOpen(false)} />

      <div className='w-full bg-black p-4 flex items-center justify-between h-full'>
        <div className='flex items-center' style={{ minWidth: 240 }}>
          {s.cover ? (
            <img
              alt='Album cover'
              src={s.cover}
              style={{ width: 56, height: 56, borderRadius: 4, marginRight: 12, objectFit: 'cover' }}
            />
          ) : (
            <div style={{ width: 56, height: 56, borderRadius: 4, marginRight: 12, background: '#282828' }} />
          )}
          <div className='flex flex-col' style={{ minWidth: 0 }}>
            <p className='text-white font-bold' title={s.song?.name}>
              {s.song ? s.song.name : hasKey ? 'Pick a song to play' : 'Add your Synx music key'}
            </p>
            {!hasKey ? (
              <a className='text-gray-300 text-xs' onClick={() => setKeyOpen(true)}>
                Open Settings
              </a>
            ) : null}
          </div>
        </div>

        <div className='flex flex-col items-center' style={{ flex: 1, maxWidth: 600 }}>
          <div className='flex items-center' style={{ gap: 24 }}>
            <button aria-label='Previous' onClick={() => run(player.prev)} disabled={!s.song}>
              <SkipBack />
            </button>
            <button
              aria-label={s.playing ? 'Pause' : 'Play'}
              onClick={() => run(player.toggle)}
              disabled={!s.song}
            >
              {s.playing ? <Pause /> : <Play />}
            </button>
            <button aria-label='Next' onClick={() => run(player.next)} disabled={!s.song}>
              <SkipNext />
            </button>
          </div>

          <div className='flex items-center w-full'>
            <span className='text-white text-xs mr-2'>{msToTime(s.position * 1000)}</span>
            <div style={{ width: '100%' }}>
              <Slider
                isEnabled={!!s.song}
                value={progress}
                onChangeStart={() => setDragging(progress)}
                onChange={(value) => setDragging(value)}
                onChangeEnd={(value) => {
                  setDragging(null);
                  player.seek(value * s.duration);
                }}
              />
            </div>
            <span className='text-white text-xs ml-2'>{msToTime(s.duration * 1000)}</span>
          </div>

          {error ? <span className='text-xs' style={{ color: '#f87171' }}>{error}</span> : null}
        </div>

        <div style={{ width: 120 }}>
          <Slider
            isEnabled
            value={s.volume}
            onChange={(value) => player.setVolume(value)}
            onChangeEnd={(value) => player.setVolume(value)}
          />
        </div>
      </div>
    </>
  );
};

export default NowPlayingBar;
