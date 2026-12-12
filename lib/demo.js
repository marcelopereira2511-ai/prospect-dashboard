// Demo mode (DEMO_MODE=1): made-up data and short pauses, so the call sheet can be tried at no cost.

const DAY_MS = 86_400_000;
const DEFAULT_DELAY_MS = 1200;
const DEMO_REVIEWS = 50;
// Same format as the real Apify output.
const DEMO_HOURS = [
  { day: 'segunda-feira', hours: '09:30 to 12:00, 14:00 to 18:30' },
  { day: 'terça-feira', hours: '09:30 to 12:00, 14:00 to 18:30' },
  { day: 'quarta-feira', hours: '09:30 to 12:00, 14:00 to 18:30' },
  { day: 'quinta-feira', hours: '09:30 to 12:00, 14:00 to 18:30' },
  { day: 'sexta-feira', hours: '09:30 to 19:00' },
  { day: 'sábado', hours: '09:00 to 12:30, 14:00 to 16:00' },
  { day: 'domingo', hours: 'Encerrado' },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const AREA_NAMES = [
  'Barbearia do Largo', 'Corte & Estilo', 'Barber Club', 'Navalha de Ouro', 'O Barbeiro', 'Barbearia Avenida',
  'Studio 7 Barber', 'Barbearia Clássica', 'Old School Barber', 'Barbearia da Praça',
];

/** A made-up area search: varied barbershops (with and without website, booking, reviews…). */
function demoArea(city, count) {
  return Array.from({ length: count }, (_, i) => ({
    placeId: `ChIJdemoArea${String(i).padStart(3, '0')}`,
    title: AREA_NAMES[i] ?? `Barbearia ${i + 1}`,
    searchString: 'barbearia',
    address: `Rua ${i + 1}, ${city}`,
    city,
    phone: `+351 912 000 ${100 + i}`,
    website: [undefined, `https://facebook.com/demo${i}`, `https://barbearia${i}.pt`][i % 3],
    url: `https://maps.google.com/?cid=${i}`,
    categoryName: 'Barbearia',
    totalScore: 4 + ((i * 7) % 10) / 10,
    reviewsCount: 10 + ((i * 37) % 300),
    imagesCount: (i * 11) % 60,
    claimThisBusiness: i % 4 === 0,
    bookingLinks: i % 5 === 4 ? ['https://booksy.com/demo'] : [],
    permanentlyClosed: i === count - 1,
    openingHours: DEMO_HOURS,
  }));
}

function demoReviews(now) {
  return Array.from({ length: DEMO_REVIEWS }, (_, index) => ({
    stars: index % 9 === 0 ? 2 : 5,
    publishedAtDate: new Date(now - (index * 11 + 2) * DAY_MS).toISOString(),
    responseFromOwnerText: index % 12 === 0 ? 'Obrigado!' : null,
  }));
}

/** Same shape as `createDeps`, but nothing leaves this machine. */
export function createDemoDeps({ delayMs = DEFAULT_DELAY_MS, now = () => Date.now() } = {}) {
  const pause = () => sleep(delayMs);
  return {
    async runMaps(input) {
      await pause();
      const [name, competitorSearch] = input.searchStringsArray;
      const city = input.locationQuery.split(',')[0];
      if (!competitorSearch) return demoArea(city, input.maxCrawledPlacesPerSearch);
      return [
        {
          placeId: 'ChIJdemo0000000000000000001', title: name, searchString: name, address: `Rua das Flores 12, ${city}`,
          city, phone: '+351 912 345 678', website: 'https://exemplo-barbearia.pt', url: 'https://maps.google.com/?cid=1',
          categoryName: 'Barbearia', totalScore: 4.6, reviewsCount: 64, imagesCount: 8, claimThisBusiness: true,
          openingHours: DEMO_HOURS,
          reviewsDistribution: { fiveStar: 50, fourStar: 8, threeStar: 3, twoStar: 2, oneStar: 1 },
        },
        { placeId: 'ChIJdemo0000000000000000002', title: 'Barbearia do Largo', searchString: 'barbearia', totalScore: 4.8, reviewsCount: 210, website: 'https://largo.pt' },
        { placeId: 'ChIJdemo0000000000000000003', title: 'Corte & Estilo', searchString: 'barbearia', totalScore: 4.5, reviewsCount: 130 },
        { placeId: 'ChIJdemo0000000000000000004', title: 'Barber Club', searchString: 'barbearia', totalScore: 4.9, reviewsCount: 320, website: 'https://barberclub.pt' },
      ];
    },
    async runReviews() {
      await pause();
      return demoReviews(now());
    },
    async scrapeWebsite() {
      await pause();
      return {
        markdown: 'Bem-vindo à nossa barbearia. Corte 12€, barba 8€. Ligue-nos.',
        links: ['https://www.instagram.com/exemplo.barbearia/'],
        statusCode: 200,
      };
    },
    async runInstagram(handle) {
      await pause();
      return {
        username: handle, fullName: 'Barbearia Exemplo', followersCount: 640, followsCount: 410, postsCount: 87,
        biography: 'Barbearia · Cortes e barba', externalUrl: null, isBusinessAccount: true,
        about: { date_joined_as_timestamp: Math.floor(Date.parse('2020-06-01') / 1000) },
        latestPosts: [{ timestamp: new Date(now() - 95 * DAY_MS).toISOString(), likesCount: 31 }],
      };
    },
  };
}
