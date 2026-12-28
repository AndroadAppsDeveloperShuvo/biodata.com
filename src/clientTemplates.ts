import { MAIN_INDEX_TEMPLATE } from './mainIndexTemplate';

export interface ClientRecord {
  id: string;
  chatId: string;
  appName: string;
  shortName: string;
  logoUrl: string;
  createdAt: string;
  profile: {
    name: string;
    handle: string;
    title: string;
    location: string;
    bio: string;
    avatarUrl: string;
    bannerUrl: string;
  };
  badges: { id: string; text: string }[];
  services: {
    id: string;
    title: string;
    subtitle: string;
    imageUrl: string;
    linkUrl: string;
    createdAt?: string;
  }[];
  socialLinks: {
    id: string;
    platform: 'facebook' | 'telegram' | 'youtube' | 'instagram' | 'tiktok' | 'snapchat' | 'twitter' | 'github' | 'custom';
    title: string;
    url: string;
    subtitle: string;
    buttonText: string;
    enabled: boolean;
  }[];
  contact: {
    enabled: boolean;
    whatsappNumber: string;
    whatsappMessage: string;
    email: string;
    telegramUsername: string;
    customNote: string;
  };
  layoutStyle?: 'ultra_bento_3d' | 'shuvox_lightning_cyber' | 'classic_stacked' | 'services_first' | 'editorial_minimalist' | string;
  themeStyle?: string;
  // Package / expiry (see src/packages.ts). Optional: legacy clients have none
  // of these and must keep working forever; packageExpiresAt null = lifetime.
  packageId?: string;
  packageName?: string;
  packageStartedAt?: string;
  packageExpiresAt?: string | null;
  // Expiry reminder markers (see src/reminders.ts), keyed by
  // `${expiryDateDhaka}:${stage}` so each stage fires once per expiry.
  remindersSent?: Record<string, boolean>;
  // Referral system (see src/referrals.ts): stable code for the
  // client's https://t.me/<bot>?start=ref_<code> link.
  referralCode?: string;
}

function escapeHtml(text: string): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateClientManifest(client: ClientRecord): string {
  const manifest = {
    id: "./",
    name: client.appName || "Bio Data",
    short_name: client.shortName || "BIO DATA",
    description: `Official Social Bio & Developer Portfolio of ${client.profile.name || client.appName}`,
    start_url: "./",
    scope: "./",
    display: "standalone",
    orientation: "portrait",
    background_color: "#050505",
    theme_color: "#050505",
    icons: [
      {
        src: client.logoUrl || "pwa-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any"
      },
      {
        src: client.logoUrl || "pwa-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any"
      },
      {
        src: client.logoUrl || "pwa-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable"
      }
    ]
  };

  return JSON.stringify(manifest, null, 2);
}

export function generateClientServiceWorker(client: ClientRecord): string {
  const safeId = client.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `// PWA Service Worker for ${client.appName}
const CACHE_NAME = 'biodata-pwa-${safeId}-v2';
const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Network-First for Firebase or API requests
  if (url.origin.includes('firebase') || url.pathname.includes('/api/')) {
    event.respondWith(
      fetch(event.request).catch(() => caches.match(event.request))
    );
    return;
  }

  // Network-First with Cache Fallback for static assets
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const responseClone = response.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(event.request, responseClone);
          });
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
`;
}

export function generateClientIndexHtml(client: ClientRecord, firebaseDbUrl: string): string {
  const cleanFbBase = firebaseDbUrl.replace(/\/+$/, '');
  const clientEndpoint = `${cleanFbBase}/clients/${client.id}.json`;
  // Embedded defaults must use the layout/theme vocabulary of the main site
  // page itself. Legacy records may carry classic_stacked/organic_nature,
  // which that page already interprets as its dark social-first UI, so they
  // are passed through unchanged; only missing values get main-site defaults.
  const initialDataJson = JSON.stringify({
    appName: client.appName,
    shortName: client.shortName,
    logoUrl: client.logoUrl,
    profile: client.profile,
    badges: client.badges,
    services: client.services,
    socialLinks: client.socialLinks,
    contact: client.contact,
    layoutStyle: client.layoutStyle || 'social_first',
    themeStyle: client.themeStyle || 'shuvox_lightning_cyber',
    packageId: client.packageId || null,
    packageName: client.packageName || null,
    packageStartedAt: client.packageStartedAt || null,
    packageExpiresAt: client.packageExpiresAt ?? null,
    updatedAt: client.createdAt
  }).replace(/</g, '\\u003c');

  const logoUrl = client.logoUrl || client.profile?.avatarUrl || '';
  const avatarUrl = client.profile?.avatarUrl || logoUrl;
  const replacements: Record<string, string> = {
    '%%APP_NAME%%': escapeHtml(client.appName || client.profile?.name || 'BIO DATA'),
    '%%SHORT_NAME%%': escapeHtml(client.shortName || 'BIO DATA'),
    '%%LOGO_URL%%': escapeHtml(logoUrl),
    '%%AVATAR_URL%%': escapeHtml(avatarUrl),
    '%%PROFILE_NAME%%': escapeHtml(client.profile?.name || client.appName || ''),
    '%%PROFILE_HANDLE%%': escapeHtml(client.profile?.handle || ''),
    '%%PROFILE_TITLE%%': escapeHtml(client.profile?.title || ''),
    '%%PROFILE_LOCATION%%': escapeHtml(client.profile?.location || ''),
    '%%PROFILE_BIO%%': escapeHtml(client.profile?.bio || ''),
    '%%CLIENT_ID_JSON%%': JSON.stringify(client.id),
    '%%FIREBASE_URL_JSON%%': JSON.stringify(cleanFbBase),
    '%%CLIENT_ENDPOINT_JSON%%': JSON.stringify(clientEndpoint),
    '%%EMBEDDED_DATA_JSON%%': initialDataJson
  };
  let html = MAIN_INDEX_TEMPLATE;
  for (const [token, value] of Object.entries(replacements)) {
    html = html.split(token).join(value);
  }
  return html;
}
