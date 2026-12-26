/** The address the page plays a YouTube Music song from. Served by electron/ytmusic.ts; the id is in the path (host names are lower-cased). */
export const ytStreamUrl = (videoId: string): string => `sonora-yt://s/${videoId}`;
