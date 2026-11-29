import crypto from 'crypto';

/*
|--------------------------------------------------------------------------
| PROFILE PHOTO STORAGE (Cloudinary)
|--------------------------------------------------------------------------
|
| The app uploads profile photos with an unsigned preset, under the id
| "profile-photos/<userId>/<time>". Deleting a file needs the secret
| key, so it happens here, and only when CLOUDINARY_CLOUD_NAME,
| CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET are set. Without them a
| removed photo is only unlinked from the account.
|
*/

export const PHOTO_FOLDER = 'profile-photos';

/*
 * The public id of a photo this user may delete, or null.
 *
 * The URL comes from the client, so it must be in our cloud AND in the
 * user's own folder. Otherwise someone could set their photo to another
 * person's file and then "remove" it.
 */
export const ownedPhotoId = (url, userId, cloudName) => {
  if (!url || !userId || !cloudName) return null;

  let parsed;

  try {
    parsed = new URL(url);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') return null;

  const [cloud, type, delivery, ...rest] = parsed.pathname.split('/').filter(Boolean);

  if (cloud !== cloudName || type !== 'image' || delivery !== 'upload') return null;

  // drop transformations and the version, e.g. "w_200/v1712345678/"
  const version = rest.findIndex((part) => /^v\d+$/.test(part));
  const publicId = decodeURIComponent(rest.slice(version + 1).join('/')).replace(/\.[a-z0-9]+$/i, '');

  const parts = publicId.split('/');
  const folder = parts.indexOf(PHOTO_FOLDER);

  return folder >= 0 && parts[folder + 1] === String(userId) && parts.length === folder + 3
    ? publicId
    : null;
};

/*
 * Best effort: a failure here never stops the profile change.
 * Returns true when the file was deleted.
 */
export const deleteProfilePhoto = async (url, userId) => {
  const {
    CLOUDINARY_CLOUD_NAME: cloudName,
    CLOUDINARY_API_KEY: apiKey,
    CLOUDINARY_API_SECRET: apiSecret,
  } = process.env;

  const publicId = ownedPhotoId(url, userId, cloudName);

  if (!publicId || !apiKey || !apiSecret) return false;

  try {
    const timestamp = Math.floor(Date.now() / 1000);

    // invalidate also clears the copy cached on the CDN
    const signature = crypto
      .createHash('sha1')
      .update(`invalidate=true&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`)
      .digest('hex');

    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`, {
      method: 'POST',
      body: new URLSearchParams({
        public_id: publicId,
        invalidate: 'true',
        timestamp: String(timestamp),
        api_key: apiKey,
        signature,
      }),
      signal: AbortSignal.timeout(8000),
    });

    const data = await response.json();

    if (data.result !== 'ok') console.warn('Profile photo not deleted:', data.result || data.error);

    return data.result === 'ok';
  } catch (error) {
    console.warn('Profile photo delete failed:', error.message);
    return false;
  }
};
