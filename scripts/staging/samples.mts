// Content of the preview. Every shop and product is a sample and says so.
export const shops = [
  {
    handle: 'sample-isfahan',
    shopName: 'کارگاه نمونهٔ اصفهان',
    region: 'اصفهان',
    bio: 'این یک کارگاه نمونه است تا ببینید صفحهٔ یک سازنده در کیارا کرفت چه شکلی دارد.\n\nسازنده اینجا خودش، کارگاهش و شیوهٔ کارش را معرفی می‌کند.',
    bannerUrl: '/samples/dishes.webp',
    avatarUrl: '/samples/bowl.webp',
  },
  {
    handle: 'sample-yazd',
    shopName: 'کارگاه نمونهٔ یزد',
    region: 'یزد',
    bio: 'کارگاه نمونه برای پارچه و ترمه. با باز شدن سایت، کارگاه‌های واقعی جای آن را می‌گیرند.',
    bannerUrl: '/samples/termeh.webp',
    avatarUrl: '/samples/cushion.webp',
  },
  {
    handle: 'sample-lalejin',
    shopName: 'کارگاه نمونهٔ لالجین',
    region: 'لالجین، همدان',
    bio: 'کارگاه نمونه برای سفال. با باز شدن سایت، کارگاه‌های واقعی جای آن را می‌گیرند.',
    bannerUrl: null,
    avatarUrl: '/samples/green.webp',
  },
] as const;

// Oldest first: the last ones appear first on the home page.
export const products = [
  {
    key: 'green',
    shop: 'sample-lalejin',
    category: 'ceramics',
    priceToman: 680000,
    stock: 6,
    fa: {
      title: 'کاسهٔ سفالی با لعاب سبز',
      description:
        'کاسهٔ گود سفالی با لعاب سبز تیره و لکه‌های فیروزه‌ای در لبه.\n\nاین یک محصول نمونه است و فروخته نمی‌شود.',
    },
    en: {
      title: 'Green glazed pottery bowl',
      description:
        'A deep pottery bowl in dark green glaze with turquoise marks around the rim.\n\nThis is a sample product and is not for sale.',
    },
    facts: {
      MATERIAL: 'سفال و لعاب',
      REGION: 'لالجین، همدان',
      CARE: 'با دست و اسفنج نرم بشویید.',
    },
  },
  {
    key: 'board',
    shop: 'sample-isfahan',
    category: 'woodwork',
    priceToman: 9800000,
    stock: 2,
    fa: {
      title: 'تخته‌نرد خاتم‌کاری',
      description:
        'تخته‌نرد تاشو با نقش‌های هندسی خاتم در زمین بازی و حاشیه.\n\nاین یک محصول نمونه است و فروخته نمی‌شود.',
    },
    en: {
      title: 'Khatam backgammon board',
      description:
        'A folding backgammon board with geometric khatam inlay on the playing field and border.\n\nThis is a sample product and is not for sale.',
    },
    facts: { MATERIAL: 'چوب', TECHNIQUE: 'خاتم‌کاری' },
  },
  {
    key: 'dishes',
    shop: 'sample-isfahan',
    category: 'ceramics',
    priceToman: 3400000,
    stock: 0,
    fa: {
      title: 'دو ظرف میناکاری',
      description:
        'یک بشقاب سبزآبی با لبهٔ دالبری و یک ظرف بنفش و آبی، هر دو با نقش گل و پیچک.\n\nاین یک محصول نمونه است و فروخته نمی‌شود.',
    },
    en: {
      title: 'Two enamelled dishes',
      description:
        'A turquoise plate with a scalloped rim and a purple and blue dish, both painted with flowers and vines.\n\nThis is a sample product and is not for sale.',
    },
    facts: { TECHNIQUE: 'میناکاری' },
  },
  {
    key: 'termeh',
    shop: 'sample-yazd',
    category: 'textiles',
    priceToman: 2100000,
    stock: 5,
    fa: {
      title: 'دیوارکوب ترمه',
      description:
        'پارچهٔ ترمهٔ صورتی با ترنج میانی، نقش بته‌جقه و حاشیهٔ پهن.\n\nاین یک محصول نمونه است و فروخته نمی‌شود.',
    },
    en: {
      title: 'Termeh wall hanging',
      description:
        'Pink termeh cloth with a central medallion, paisley motifs and a wide border.\n\nThis is a sample product and is not for sale.',
    },
    facts: { MATERIAL: 'پارچهٔ ترمه', CARE: 'فقط خشک‌شویی' },
  },
  {
    key: 'kilim',
    shop: 'sample-yazd',
    category: 'textiles',
    priceToman: 12500000,
    stock: 1,
    fa: {
      title: 'گلیم با نقش تکرارشونده',
      description:
        'گلیم بلند با زمینهٔ تیره، نقش‌های گل‌مانند در ردیف‌های منظم و حاشیهٔ قرمز.\n\nاین یک محصول نمونه است و فروخته نمی‌شود.',
    },
    en: {
      title: 'Kilim with a repeating pattern',
      description:
        'A long kilim with a dark ground, flower-like motifs in even rows and a red edge.\n\nThis is a sample product and is not for sale.',
    },
    facts: { TECHNIQUE: 'گلیم‌بافی' },
  },
  {
    key: 'cushion',
    shop: 'sample-yazd',
    category: 'textiles',
    priceToman: 890000,
    stock: 9,
    fa: {
      title: 'کوسن ترمه',
      description:
        'کوسن چهارگوش با ترنج فیروزه‌ای و نقش بته‌جقه در گوشه‌ها.\n\nاین یک محصول نمونه است و فروخته نمی‌شود.',
    },
    en: {
      title: 'Termeh cushion',
      description:
        'A square cushion with a turquoise medallion and paisley motifs in the corners.\n\nThis is a sample product and is not for sale.',
    },
    facts: { MATERIAL: 'پارچهٔ ترمه', CARE: 'فقط خشک‌شویی' },
  },
  {
    key: 'box',
    shop: 'sample-isfahan',
    category: 'woodwork',
    priceToman: 1650000,
    stock: 3,
    fa: {
      title: 'جعبهٔ خاتم‌کاری',
      description:
        'جعبهٔ چوبی با خاتم‌کاری در بدنه و نقاشی گل روی زمینهٔ آبی در سطح در.\n\nاین یک محصول نمونه است و فروخته نمی‌شود.',
    },
    en: {
      title: 'Khatam box',
      description:
        'A wooden box with khatam inlay on the sides and painted flowers on a blue lid.\n\nThis is a sample product and is not for sale.',
    },
    facts: { MATERIAL: 'چوب', TECHNIQUE: 'خاتم‌کاری و نقاشی' },
  },
  {
    key: 'bowl',
    shop: 'sample-isfahan',
    category: 'ceramics',
    priceToman: 2450000,
    stock: 7,
    fa: {
      title: 'شکلات‌خوری میناکاری',
      description:
        'ظرف دردار با بدنهٔ گرد و درِ گنبدی، با قاب‌های لاجوردی و فیروزه‌ای.\n\nاین یک محصول نمونه است و فروخته نمی‌شود.',
    },
    en: {
      title: 'Enamelled lidded bowl',
      description:
        'A round lidded bowl with a domed lid, painted in panels of deep blue and turquoise.\n\nThis is a sample product and is not for sale.',
    },
    facts: { TECHNIQUE: 'میناکاری', REGION: 'اصفهان' },
  },
] as const;
