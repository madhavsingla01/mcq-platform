import { Router, type RequestHandler } from 'express';
import { SellerStoreUpdateRequest, SellerStoreImageResponse } from '@quizfocus/contracts/v1/seller-store.js';
import { SellerStoreSlug } from '@quizfocus/contracts/v1/seller.js';
import { protect } from '../middleware/auth.middleware.js';
import { AppError, catchAsync } from '../middleware/error.middleware.js';
import { readSellerStore, saveSellerStore, publicSellerStore, publicStoreImage, sellerFeaturedOptions, publicStoreFeatured } from '../services/seller-store.service.js';
import { sellerCenter } from '../services/seller-center.service.js';
import { publicMarketingImage } from '../services/marketing-image.service.js';

export function sellerCenterRoutes(guards: { activeAccountGuard: RequestHandler; mutationGuard: RequestHandler }) {
  const router = Router();
  router.get('/public-images/:assetId', catchAsync(async (req, res) => {
    const id = req.params.assetId;
    if (!id || !SellerStoreImageResponse.shape.data.shape.assetId.safeParse(id).success) throw new AppError('Marketplace image not found', 404);
    res.set('Cache-Control', 'no-store').json(await publicMarketingImage(id));
  }));
  router.get('/store-images/:assetId', catchAsync(async (req, res) => {
    const id = req.params.assetId;
    if (!id || !SellerStoreImageResponse.shape.data.shape.assetId.safeParse(id).success) throw new AppError('Store image not found', 404);
    res.set('Cache-Control', 'no-store').json(await publicStoreImage(id));
  }));
  router.get('/seller/center', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    res.set('Cache-Control', 'private, no-store').json(await sellerCenter(req.user.id, req.query.from, req.query.to));
  }));
  router.get('/seller/store', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    res.set('Cache-Control', 'private, no-store').json(await readSellerStore(req.user.id));
  }));
  router.get('/seller/store/featured-options', protect, guards.activeAccountGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    const page = req.query.page ?? '1';
    if (typeof page !== 'string' || !/^[1-9]\d{0,3}$/.test(page)) throw new AppError('Invalid featured products page', 400);
    res.set('Cache-Control', 'private, no-store').json(await sellerFeaturedOptions(req.user.id, Number(page)));
  }));
  router.put('/seller/store', protect, guards.mutationGuard, catchAsync(async (req, res) => {
    if (!req.user) throw new AppError('Authentication required', 401);
    const input = SellerStoreUpdateRequest.safeParse(req.body);
    if (!input.success) throw new AppError('Check the store fields and current store version', 400, input.error.issues.map(issue => ({ path: issue.path.join('.'), message: issue.message })));
    res.set('Cache-Control', 'private, no-store').json(await saveSellerStore(req.user.id, input.data.expectedVersion, input.data.fields));
  }));
  router.get('/stores/:slug', catchAsync(async (req, res) => {
    const slug = SellerStoreSlug.safeParse(req.params.slug);
    if (!slug.success) throw new AppError('Store not found', 404);
    res.set('Cache-Control', 'no-store').json(await publicSellerStore(slug.data));
  }));
  router.get('/stores/:slug/featured', catchAsync(async (req, res) => {
    const slug = SellerStoreSlug.safeParse(req.params.slug);
    if (!slug.success) throw new AppError('Store not found', 404);
    res.set('Cache-Control', 'no-store').json(await publicStoreFeatured(slug.data));
  }));
  return router;
}
