const MEDIA_FORMATS = [
  'mov', 'mp4', 'matroska', 'webm', 'mpegts', 'mpeg', 'mpegvideo', 'm4v', 'h264', 'hevc', 'ivf', 'obu', 'avi', 'flv', 'asf', 'mxf', 'dv',
  'mp3', 'aac', 'ac3', 'eac3', 'dts', 'flac', 'ogg', 'wav', 'w64', 'aiff', 'caf', 'ape', 'wv', 'tta', 'amr',
  'srt', 'webvtt', 'ass', 'gif', 'apng', 'image2',
  'jpeg_pipe', 'png_pipe', 'webp_pipe', 'bmp_pipe', 'gif_pipe', 'tiff_pipe', 'jpegxl_pipe',
].join(',');

export const ONLY_MEDIA_FORMATS = ['-format_whitelist', MEDIA_FORMATS] as const;

export function ffmpegInput(file: string): string[] {
  return [...ONLY_MEDIA_FORMATS, '-i', file];
}

export function listsOtherFiles(text: string): boolean {
  return /<MPD|<CompositionPlaylist|#EXTM3U|ffconcat version|c=IN IP/.test(text);
}
