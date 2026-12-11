// Erstellt von Claude Code (11.12.2026): Bilder aus dem öffentlichen
// Supabase-Storage über den Cloudflare-Cache img.klangradar.com laden
// (infra/cloudflare-image-cache). Spart Supabase-Egress im Free Plan.
const _storagePrefix = '.supabase.co/storage/v1/object/public/';
const _cdnBuckets = {
  'ingested-images',
  'entity-photos',
  'list-covers',
  'profile-avatars',
};

String cdnImageUrl(String url) {
  final i = url.indexOf(_storagePrefix);
  if (i < 0 || !url.startsWith('https://')) return url;
  final path = url.substring(i + _storagePrefix.length);
  if (!_cdnBuckets.contains(path.split('/').first)) return url;
  return 'https://img.klangradar.com/$path';
}
