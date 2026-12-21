// Spotify login is disabled. Spotimix now plays music from Synx, which has its own sign-in.
// This file keeps the same exports so the older screens still compile. Nothing here redirects anywhere.
const logInWithSpotify = async () => {};

const getToken = async (): Promise<any> => [undefined, false];

export const getRefreshToken = async (): Promise<string | null> => null;

export default { logInWithSpotify, getToken, getRefreshToken };
