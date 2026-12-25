export function isPhotoRefused(err: unknown): boolean {
  return /PHOTO_[A-Z_]+|IMAGE_PROCESS_FAILED/.test(String(err));
}
