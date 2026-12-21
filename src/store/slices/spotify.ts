// Spotify is no longer used. This stub keeps the same exports, so the screens that still import them compile.
// Playback now comes from src/synx/player.ts. The screens are switched over one at a time.
import { createAsyncThunk, createSelector, createSlice, PayloadAction } from '@reduxjs/toolkit';

type Device = { id?: string; name?: string; type?: string; is_active?: boolean };

const initialState: {
  liked: boolean;
  deviceId: string | null;
  activeDevice: string | null;
  activeDeviceType: string;
  state: any;
  player: any;
  devices: Device[];
} = {
  state: null,
  deviceId: null,
  activeDevice: null,
  liked: false,
  player: null,
  devices: [],
  activeDeviceType: 'Computer',
};

export const setState = createAsyncThunk<any, { state: any }>(
  'spotify/setState',
  async ({ state }) => state ?? null
);

export const fetchLikedSong = createAsyncThunk<boolean, string>(
  'spotify/fetchLikedSong',
  async () => false
);

export const fetchDevices = createAsyncThunk<Device[]>('spotify/fetchDevices', async () => []);

const spotifySlice = createSlice({
  name: 'spotify',
  initialState,
  reducers: {
    setLiked(state, action: PayloadAction<{ liked: boolean }>) {
      state.liked = action.payload.liked;
    },
    setDeviceId(state, action: PayloadAction<{ deviceId: string | null }>) {
      state.deviceId = action.payload.deviceId;
    },
    setPlayer(state, action: PayloadAction<{ player: any }>) {
      state.player = action.payload.player;
    },
    setActiveDevice(state, action: PayloadAction<{ activeDevice: string | null; type?: string }>) {
      state.activeDevice = action.payload.activeDevice;
      state.activeDeviceType = action.payload.type || 'Computer';
    },
  },
  extraReducers: (builder) => {
    builder.addCase(setState.fulfilled, (state, action) => {
      state.state = action.payload;
    });
    builder.addCase(fetchLikedSong.fulfilled, (state, action) => {
      state.liked = action.payload;
    });
    builder.addCase(fetchDevices.fulfilled, (state, action) => {
      state.devices = action.payload;
    });
  },
});

export const getCurrentDevice = createSelector(
  [(state: any) => state.spotify.devices as Device[]],
  (devices) => devices.find((device) => device.is_active)
);

export const isActiveOnOtherDevice = createSelector(
  [(state: any) => state.spotify.deviceId, (state: any) => state.spotify.activeDevice],
  (deviceId, activeDeviceId) => !!deviceId && !!activeDeviceId && deviceId !== activeDeviceId
);

export const getOtherDevices = createSelector(
  [(state: any) => state.spotify.devices as Device[]],
  (devices) => devices.filter((device) => !device.is_active)
);

export const spotifyActions = { ...spotifySlice.actions, setState, fetchDevices };

export default spotifySlice.reducer;
