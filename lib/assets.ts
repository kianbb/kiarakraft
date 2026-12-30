import { isStagingDeployment } from './deployment-policy';

export const CATEGORY_IMAGES = {
  ceramics: '/categories/ceramics.webp',
  textiles: '/categories/textiles.webp',
  jewelry: '/categories/jewelry.webp',
  woodwork: '/categories/woodwork.webp',
  painting: '/categories/painting.webp',
} as const;

// The archived Cloudinary scripts still use these as download URLs.
const legacyCategoryImages: Record<string, string> = {
  ceramics:
    'https://res.cloudinary.com/dyakwocvr/image/upload/v1755722906/kiarakraft/categories/ceramics.png',
  textiles:
    'https://res.cloudinary.com/dyakwocvr/image/upload/v1755722982/kiarakraft/categories/textiles.png',
  jewelry:
    'https://res.cloudinary.com/dyakwocvr/image/upload/v1755722814/kiarakraft/categories/jewelry.png',
  woodwork:
    'https://res.cloudinary.com/dyakwocvr/image/upload/v1755723097/kiarakraft/categories/woodwork.png',
  painting:
    'https://res.cloudinary.com/dyakwocvr/image/upload/v1755723044/kiarakraft/categories/painting.png',
};

export const CATEGORY_IMAGE_FALLBACKS: Record<string, string> =
  isStagingDeployment()
    ? Object.fromEntries(
        Object.keys(legacyCategoryImages).map(key => [
          key,
          '/kk-logo-original.png',
        ])
      )
    : legacyCategoryImages;
