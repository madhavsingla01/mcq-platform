/** Isolated UI verification only. No database, genuine login, provider or production network proxy. */
import express from '../../services/marketplace-service/node_modules/express/index.js';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { SellerStoreUpdateRequest } from '../../contracts/dist/v1/seller-store.js';

export function sellerCenterPreview() {
  if (process.env.NODE_ENV !== 'test') throw new Error('Seller UI preview is test-only');
  const app = express(), sellerId = '111111111111111111111111', storeId = '222222222222222222222222';
  let store = { storeId, slug: 'qa-study-store', version: 1, updatedAt: new Date().toISOString(), fields: { name: 'QA Study Store',
    description: 'Practice resources for curious learners. An isolated sample store for checking layout and keyboard access.', logoAssetId: null, bannerAssetId: null,
    categories: ['Mathematics', 'Science'], featuredListingIds: ['333333333333333333333333'], supportEmail: 'support@example.invalid', supportUrl: null,
    policies: { about: 'Educational resources prepared for independent practice.', refunds: 'Contact support for eligible refund requests.', support: 'Include your order reference when asking for help. Never send payment credentials.' }, isPublished: true } };
  const products = [{ listingId: '333333333333333333333333', title: 'Algebra essentials: practice and revision', price: 199, currency: 'INR', isFree: false,
    summary: 'A structured practice pack with worked examples.', category: 'Mathematics', contentType: 'quiz', licenseType: 'single_user', authorName: 'QA Study Store' },
    { listingId: '444444444444444444444444', title: 'Science questions for independent study', price: 0, currency: 'INR', isFree: true,
      summary: 'Quick practice questions for your next study session.', category: 'Science', contentType: 'quiz', licenseType: 'single_user', authorName: 'QA Study Store' }];
  app.use(express.json()); app.use((_req, res, next) => { res.set('Cache-Control', 'no-store').set('X-QuizFocus-Test-Fixture', 'true'); next(); });
  const user = { _id: sellerId, username: 'qa_seller', displayName: 'UI Verification Fixture', role: 'user', email: 'qa@example.invalid', preferences: { theme: 'black' } };
  app.get('/api/v1/auth/bootstrap', (_req, res) => res.json({ success: true, data: { authenticated: true, user } }));
  app.get('/api/v1/auth/me', (_req, res) => res.json({ success: true, data: { user } }));
  app.patch('/api/v1/auth/me', (_req, res) => res.json({ success: true, data: { user } }));
  app.get(['/api/v1/social/notifications/unread-count', '/api/v1/messages/unread-count'], (_req, res) => res.json({ success: true, data: { unreadCount: 0 } }));
  app.get('/api/v1/marketplace/seller/center', (req, res) => res.json({ success: true, data: {
    accountState: 'ACTIVE', canSell: true, store: { name: store.fields.name, slug: store.slug, isPublished: store.fields.isPublished },
    range: { from: req.query.from, to: req.query.to }, listings: { draft: 3, pending_review: 2, published: 8, rejected: 1, archived: 2 },
    orders: { total: 31, completed: 28, refunded: 3, disputed: 0, chargeback: 0 }, conversion: { visits: 1200, previews: 480, freeClaims: 45, paidPurchases: 3, converted: 48 },
    finance: { mode: 'test', currencies: [{ currency: 'INR', grossSalesMinor: 23100, fullRefundsMinor: 2000 }, { currency: 'USD', grossSalesMinor: 8700, fullRefundsMinor: 0 }],
      netEarningsMinor: null, pendingPayoutsMinor: null, status: 'ledger_pending' }, ratings: { average: null, count: null, status: 'verified_reviews_pending' },
    requiredActions: ['LISTINGS_NEED_CHANGES', 'PAYOUT_CONNECTION_REQUIRED'],
  } }));
  const own = () => ({ success: true, data: { store, reservation: { slug: store.slug, name: 'QA Study Store' }, accountState: 'ACTIVE', canManage: true } });
  app.get('/api/v1/marketplace/seller/store', (_req, res) => res.json(own()));
  app.put('/api/v1/marketplace/seller/store', (req, res) => {
    const parsed = SellerStoreUpdateRequest.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ success: false, message: 'Invalid fixture store request' });
    if (parsed.data.expectedVersion !== store.version) return res.status(409).json({ success: false, message: 'Fixture version conflict' });
    store = { ...store, version: store.version + 1, fields: parsed.data.fields, updatedAt: new Date().toISOString() }; return res.json(own());
  });
  app.get('/api/v1/marketplace/seller/store/featured-options', (_req, res) => res.json({ success: true, data: { items: products.map(row => ({ listingId: row.listingId, title: row.title })), hasNext: false } }));
  app.get('/api/v1/marketplace/stores/qa-study-store', (_req, res) => {
    const { logoAssetId, bannerAssetId, isPublished, ...fields } = store.fields;
    res.json({ success: true, data: { store: { ...fields, storeId, sellerId, slug: store.slug, logoUrl: null, bannerUrl: null, approvedSeller: true } } });
  });
  app.get('/api/v1/marketplace/stores/qa-study-store/featured', (_req, res) => res.json({ success: true, data: { items: products.filter(row => store.fields.featuredListingIds.includes(row.listingId)) } }));
  app.get('/api/v1/marketplace/catalog', (req, res) => {
    const term = String(req.query.q || '').toLowerCase(), items = products.filter(row => row.title.toLowerCase().includes(term));
    res.json({ success: true, data: { items, pagination: { page: 1, limit: 12, total: items.length, totalPages: items.length ? 1 : 0, hasNext: false } } });
  });
  app.use('/api', (_req, res) => res.status(404).json({ success: false, message: 'Not part of this isolated UI fixture' }));
  const dist = fileURLToPath(new URL('../../apps/desktop-web/dist/', import.meta.url));
  if (!existsSync(resolve(dist, 'index.html'))) throw new Error('Build the frontend before running the UI preview');
  app.use(express.static(dist)); app.get('*', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
  return app;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = sellerCenterPreview().listen(0, '127.0.0.1', () => console.log(`Seller UI fixture: http://127.0.0.1:${server.address().port}`));
}
