import { requireAIResult, triageListing } from './ai/gateway';
import { validateImageUrl } from './security-utils';
import type { ProductFacts } from './product-fields';

type EligibilityResult = {
  status: 'APPROVED' | 'REJECTED';
  confidence: number; // 0-100
  reasons: string[];
  reasons_fa?: string[];
};

export async function assessProductWithAI(input: {
  title: string;
  description: string;
  imageUrl?: string;
  categorySlug?: string;
  categoryName?: string;
  tags?: string[];
  facts?: ProductFacts;
  price?: number;
  userId: string;
  signal?: AbortSignal;
}): Promise<EligibilityResult> {
  const { signal, imageUrl, ...listing } = input;
  return requireAIResult(
    await triageListing(
      {
        ...listing,
        imageUrl:
          imageUrl && validateImageUrl(imageUrl).valid ? imageUrl : undefined,
      },
      signal
    ),
    signal
  );
}

// Enhanced fallback assessment when AI is not available
function fallbackAssessment(input: {
  title: string;
  description: string;
  categorySlug?: string;
}): EligibilityResult {
  const text = `${input.title} ${input.description}`.toLowerCase();
  const reasons: string[] = [];
  let score = 50; // Start neutral

  // Positive indicators (handmade/artisanal)
  const positiveKeywords = [
    // English
    'handmade',
    'handcrafted',
    'artisan',
    'custom',
    'bespoke',
    'hand-painted',
    'hand-sewn',
    'hand-knitted',
    'hand-woven',
    'pottery',
    'ceramic',
    'woodwork',
    'embroidered',
    'crocheted',
    // Persian/Farsi
    'دست‌ساز',
    'دست ساز',
    'دستباف',
    'هنری',
    'صنایع دستی',
    'خاتم',
    'معرق',
    'فیروزه',
    'سفال',
    'گلیم',
    'قالی',
    'منبت',
    'مینا',
    'قلمزنی',
    'ترمه',
    'سوزن‌دوزی',
  ];

  // Negative indicators (mass-produced)
  const negativeKeywords = [
    'wholesale',
    'bulk',
    'factory',
    'mass-produced',
    'dropship',
    'imported',
    'resell',
    'distributor',
    'supplier',
    'کارخانه',
    'عمده',
    'وارداتی',
    'تولید انبوه',
  ];

  // Check positive keywords
  const foundPositive = positiveKeywords.filter(k => text.includes(k));
  if (foundPositive.length > 0) {
    score += foundPositive.length * 15;
    reasons.push(
      `Contains handmade indicators: ${foundPositive.slice(0, 3).join(', ')}`
    );
  }

  // Check negative keywords
  const foundNegative = negativeKeywords.filter(k => text.includes(k));
  if (foundNegative.length > 0) {
    score -= foundNegative.length * 25;
    reasons.push(
      `Contains mass-produced indicators: ${foundNegative.slice(0, 3).join(', ')}`
    );
  }

  // Boost for craft-friendly categories
  const craftCategories = [
    'textiles',
    'jewelry',
    'ceramics',
    'woodwork',
    'art',
  ];
  if (input.categorySlug && craftCategories.includes(input.categorySlug)) {
    score += 10;
    reasons.push('Craft-friendly category');
  }

  // Description length check (very short descriptions are suspicious)
  if (input.description.length < 20) {
    score -= 15;
    reasons.push('Very short description');
  } else if (input.description.length > 100) {
    score += 10;
    reasons.push('Detailed description provided');
  }

  // Make definitive decision - no REVIEW status
  const status: EligibilityResult['status'] =
    score >= 50 ? 'APPROVED' : 'REJECTED';
  const confidence = Math.max(0, Math.min(100, Math.abs(score - 50) + 30));

  if (reasons.length === 0) {
    reasons.push(
      status === 'APPROVED'
        ? 'Product appears suitable for marketplace'
        : 'Product does not meet marketplace criteria'
    );
  }

  return { status, confidence, reasons };
}

// Export the legacy function name for backward compatibility
export async function assessProductForHandcrafted(input: {
  title: string;
  description: string;
  categorySlug?: string;
}): Promise<EligibilityResult> {
  // Use the fallback assessment for legacy calls without images
  return fallbackAssessment(input);
}
