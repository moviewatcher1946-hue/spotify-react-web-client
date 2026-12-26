// Sound settings: stereo mode, Auto Tune, your personal sound profile, a five-band equaliser, and presets.
// Opened from the device button in the bottom bar (it dispatches 'synx-open-sound').
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Modal } from 'antd';
import * as player from '../../synx/player';
import { DEFAULT_SPATIAL, EQ_FREQUENCIES, EQ_LABELS, type EqPreset, type Immersive } from '../../synx/player';

const useSound = () => useSyncExternalStore(player.subscribe, player.getState);

const MODES: { id: Immersive; label: string; hint: string }[] = [
  { id: 'off', label: 'Off', hint: 'The sound as it is' },
  { id: 'wide', label: 'Wide', hint: 'Calmer: the sound sits a little wider and moves gently with the music' },
  { id: 'immersive', label: 'Immersive', hint: 'Full: the sound moves with the music and fills the room' },
];

const button: React.CSSProperties = {
  padding: '6px 14px',
  borderRadius: 4,
  border: '1px solid #666',
  background: '#222',
  color: 'inherit',
  cursor: 'pointer',
};
const section: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 22 };
const row: React.CSSProperties = { display: 'grid', gridTemplateColumns: '110px 1fr 56px', gap: 10, alignItems: 'center' };

export const SoundModal = () => {
  const s = useSound();
  const [open, setOpen] = useState(false);
  const [presets, setPresets] = useState<EqPreset[]>(player.getPresets());
  const [name, setName] = useState('');

  useEffect(() => {
    const show = () => {
      setPresets(player.getPresets());
      setOpen(true);
    };
    window.addEventListener('synx-open-sound', show);
    return () => window.removeEventListener('synx-open-sound', show);
  }, []);

  const savePreset = () => {
    if (!name.trim()) return;
    player.savePreset(name, s.equaliser);
    setPresets(player.getPresets());
    setName('');
  };

  const profile = s.spatial;

  return (
    <Modal open={open} onCancel={() => setOpen(false)} footer={null} title='Sound' width={580}>
      <div style={section}>
        <strong>Stereo</strong>
        <div style={{ display: 'flex', gap: 8 }}>
          {MODES.map((m) => (
            <button
              key={m.id}
              style={{
                ...button,
                background: s.immersive === m.id ? '#fff' : '#222',
                color: s.immersive === m.id ? '#000' : 'inherit',
              }}
              onClick={() => player.setImmersive(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <span style={{ opacity: 0.7 }}>{MODES.find((m) => m.id === s.immersive)?.hint}</span>
      </div>

      <div style={section}>
        <strong>Auto Tune</strong>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            style={{
              ...button,
              background: s.autoTune ? '#fff' : '#222',
              color: s.autoTune ? '#000' : 'inherit',
            }}
            onClick={() => player.setAutoTune(!s.autoTune)}
          >
            {s.autoTune ? 'On' : 'Off'}
          </button>
          <span style={{ opacity: 0.7 }}>
            {s.autoTune
              ? 'The tone adapts to each song as it plays. Your equaliser below is added to it.'
              : 'Off: only your equaliser below is used.'}
          </span>
        </div>
      </div>

      <div style={section}>
        <strong>Your sound</strong>
        <span style={{ opacity: 0.7 }}>
          Tune it to how you hear. It is saved on this device, and it changes the Immersive mode.
        </span>
        <label style={row}>
          <span>Width</span>
          <input
            type='range'
            min={0}
            max={90}
            step={1}
            value={profile.spread}
            onChange={(e) => player.setSpatial({ spread: Number(e.target.value) })}
          />
          <span style={{ textAlign: 'right' }}>{Math.round(profile.spread)}°</span>
        </label>
        <label style={row}>
          <span>Movement</span>
          <input
            type='range'
            min={0}
            max={100}
            step={1}
            value={Math.round(profile.depth * 100)}
            onChange={(e) => player.setSpatial({ depth: Number(e.target.value) / 100 })}
          />
          <span style={{ textAlign: 'right' }}>{Math.round(profile.depth * 100)}%</span>
        </label>
        <label style={row}>
          <span>Room</span>
          <input
            type='range'
            min={0}
            max={100}
            step={1}
            value={Math.round(profile.room * 100)}
            onChange={(e) => player.setSpatial({ room: Number(e.target.value) / 100 })}
          />
          <span style={{ textAlign: 'right' }}>{Math.round(profile.room * 100)}%</span>
        </label>
        <label style={row}>
          <span>Brightness</span>
          <input
            type='range'
            min={0}
            max={100}
            step={1}
            value={Math.round(profile.bright * 100)}
            onChange={(e) => player.setSpatial({ bright: Number(e.target.value) / 100 })}
          />
          <span style={{ textAlign: 'right' }}>{Math.round(profile.bright * 100)}%</span>
        </label>
        <div>
          <button style={button} onClick={() => player.setSpatial({ ...DEFAULT_SPATIAL })}>
            Reset to standard
          </button>
        </div>
      </div>

      <div style={section}>
        <strong>Equaliser</strong>
        {EQ_FREQUENCIES.map((_, i) => (
          <label key={i} style={row}>
            <span>{EQ_LABELS[i]}</span>
            <input
              type='range'
              min={-12}
              max={12}
              step={1}
              value={s.equaliser[i] ?? 0}
              onChange={(e) => {
                const next = [...s.equaliser];
                next[i] = Number(e.target.value);
                player.setEqualiser(next);
              }}
            />
            <span style={{ textAlign: 'right' }}>
              {(s.equaliser[i] ?? 0) > 0 ? '+' : ''}
              {s.equaliser[i] ?? 0} dB
            </span>
          </label>
        ))}
        <div>
          <button style={button} onClick={() => player.setEqualiser(EQ_FREQUENCIES.map(() => 0))}>
            Flat
          </button>
        </div>
      </div>

      <div style={section}>
        <strong>Presets</strong>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            placeholder='Name this setting'
            value={name}
            onChange={(e) => setName(e.target.value)}
            style={{ flex: 1, padding: '6px 8px', borderRadius: 4, border: '1px solid #444', background: '#181818', color: 'inherit' }}
          />
          <button style={button} onClick={savePreset} disabled={!name.trim()}>
            Save preset
          </button>
        </div>
        {presets.length === 0 ? (
          <span style={{ opacity: 0.7 }}>No presets yet. Adjust the equaliser, name it, and save.</span>
        ) : (
          presets.map((p) => (
            <div key={p.name} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button style={{ ...button, flex: 1, textAlign: 'left' }} onClick={() => player.setEqualiser(p.gains)}>
                {p.name}
              </button>
              <button
                style={button}
                onClick={() => {
                  player.deletePreset(p.name);
                  setPresets(player.getPresets());
                }}
              >
                Delete
              </button>
            </div>
          ))
        )}
      </div>
    </Modal>
  );
};

export default SoundModal;
