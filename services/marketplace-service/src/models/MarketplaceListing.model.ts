import mongoose from 'mongoose';
import { pendingModerationSchema, moderationFeedbackSchema } from './moderation-delivery.js';
import {
  assertNoDuplicatedContent, isObjectId, normalizeLegacyQuizQuery, validateContentId,
  type ContentReference, type LegacyQuizQuery,
} from './content-reference.js';

export const FORBIDDEN_DUPLICATION_FIELDS = [
  'questions',
  'questionList',
  'choices',
  'options',
  'answers',
  'correctAnswers',
  'questionMedia',
  'fileBuffer',
  'rawBinary',
  'documentData',
  'sheetData',
];

export const ALLOWED_CONTENT_TYPES = [
  'quiz',
  'course',
  'bundle',
  'challenge',
  'educational_resource',
] as const;

type ListingContentType = typeof ALLOWED_CONTENT_TYPES[number];
const contentRefSubSchema = new mongoose.Schema<ContentReference<ListingContentType>>(
  {
    contentType: {
      type: String,
      enum: {
        values: [...ALLOWED_CONTENT_TYPES],
        message: 'Invalid content reference type: {VALUE}',
      },
      required: [
        function (this: ContentReference) {
          return !this.type;
        },
        'Content reference type is required',
      ],
    },
    type: {
      type: String,
      enum: {
        values: [...ALLOWED_CONTENT_TYPES],
        message: 'Invalid content reference type: {VALUE}',
      },
    },
    contentId: {
      type: mongoose.Schema.Types.Mixed,
      required: [true, 'Content reference ID is required'],
      validate: {
        validator: validateContentId,
        message: 'Content reference ID must be a valid ObjectId or UUID string',
      },
    },
  },
  { _id: false }
);

type Listing = mongoose.InferSchemaType<typeof marketplaceListingSchema>;

function synchronizeContentRefAndQuizId(doc: Listing) {
  if (doc.contentRef) {
    if (doc.contentRef.type && !doc.contentRef.contentType) {
      doc.contentRef.contentType = doc.contentRef.type;
    } else if (doc.contentRef.contentType && !doc.contentRef.type) {
      doc.contentRef.type = doc.contentRef.contentType;
    }
  }

  // Sync quizId -> contentRef if quizId is provided without contentRef
  if (doc.quizId && (!doc.contentRef || !doc.contentRef.contentId)) {
    doc.contentRef = {
      contentType: doc.contentType || 'quiz',
      type: doc.contentType || 'quiz',
      contentId: doc.quizId,
    };
  }
  // Sync contentRef -> quizId if contentRef is of type 'quiz'
  if (doc.contentRef && doc.contentRef.contentId) {
    const cType = doc.contentRef.contentType || doc.contentRef.type;
    if (cType === 'quiz' && !doc.quizId && isObjectId(doc.contentRef.contentId)) {
      const id = doc.contentRef.contentId;
      doc.quizId = typeof id === 'string' ? new mongoose.Types.ObjectId(id) : id;
    }
    // Synchronize top-level contentType with contentRef.contentType
    if (cType && doc.contentType !== 'bundle' && doc.contentType !== cType) {
      doc.contentType = cType;
    }
  }
}

const marketplaceListingSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: [true, 'Slug is required'],
      trim: true,
      lowercase: true,
      unique: true,
      match: [/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be alphanumeric words separated by single hyphens'],
      minlength: [3, 'Slug must be at least 3 characters'],
      maxlength: [120, 'Slug cannot exceed 120 characters'],
    },
    listingCode: {
      type: String,
      uppercase: true,
      trim: true,
      sparse: true,
      unique: true,
    },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      minlength: [3, 'Title must be at least 3 characters'],
      maxlength: [200, 'Title cannot exceed 200 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [2000, 'Description cannot exceed 2000 characters'],
      default: '',
    },
    summary: {
      type: String,
      trim: true,
      maxlength: [500, 'Summary cannot exceed 500 characters'],
      default: '',
    },
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Seller ID is required'],
    },
    quizId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Quiz',
      required: [
        function (this: { contentRef?: ContentReference | null }) {
          return !this.contentRef || !this.contentRef.contentId;
        },
        'Quiz reference is required',
      ],
    },
    contentRef: {
      type: contentRefSubSchema,
      required: [
        function (this: { quizId?: unknown }) {
          return !this.quizId;
        },
        'Content reference is required',
      ],
    },
    contentType: {
      type: String,
      enum: {
        values: ['quiz', 'course', 'bundle', 'challenge', 'educational_resource'],
        message: 'Invalid content type: {VALUE}',
      },
      default: 'quiz',
    },
    category: {
      type: String,
      trim: true,
      default: 'General',
    },
    tags: {
      type: [
        {
          type: String,
          trim: true,
          lowercase: true,
          maxlength: [50, 'Tag cannot exceed 50 characters'],
        },
      ],
      default: [],
    },
    price: {
      type: Number,
      required: [true, 'Price is required'],
      min: [0, 'Price cannot be negative'],
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      default: 'USD',
      match: [/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO code'],
    },
    isFree: {
      type: Boolean,
      default: function (this: { price?: number }): boolean {
        return this.price === 0;
      },
    },
    discountPrice: {
      type: Number,
      min: [0, 'Discount price cannot be negative'],
      default: null,
    },
    licenseType: {
      type: String,
      enum: {
        values: ['single_user', 'team', 'institutional', 'subscription'],
        message: 'Invalid license type: {VALUE}',
      },
      default: 'single_user',
    },
    allowDownload: { type: Boolean, default: false },
    allowReuse: { type: Boolean, default: false },
    previewPages: { type: [{ assetId: String, pageNumber: Number, textSnippet: String }], default: [] },
    pendingModerationEvents: { type: [pendingModerationSchema], default: [] },
    moderationFeedback: { type: moderationFeedbackSchema, default: null },
    verificationResponse: { type: String, maxlength: 2000, default: '' },
    // Kept separate from the creator lifecycle: archive preserves access, takedown blocks it.
    restriction: { type: new mongoose.Schema({
      state: { type: String, enum: ['none', 'suspended', 'taken_down'], required: true },
      reason: { type: String, required: true, maxlength: 500 },
      category: { type: String, enum: ['policy', 'copyright', 'security'], required: true },
      changedAt: { type: Date, required: true },
    }, { _id: false }), default: null },
    status: {
      type: String,
      enum: {
        values: ['draft', 'pending_review', 'published', 'rejected', 'archived'],
        message: 'Invalid status: {VALUE}',
      },
      default: 'draft',
    },
    previewQuestionsCount: {
      type: Number,
      min: [0, 'Preview questions count cannot be negative'],
      default: 0,
    },
    contents: {
      type: [contentRefSubSchema],
      default: [],
      validate: { validator: (items: unknown[]) => items.length <= 20, message: 'A listing can reference at most 20 resources' },
    },
    subject: { type: String, trim: true, maxlength: 100, default: '' },
    difficulty: { type: String, enum: ['Beginner', 'Intermediate', 'Advanced', 'All Levels'], default: 'All Levels' },
    assetKind: { type: String, enum: ['pdf', 'xlsx', 'csv', 'json', 'mixed', 'quiz', ''], default: '' },
    coverAssetId: { type: String, default: null },
    thumbnailUrl: {
      type: String,
      trim: true,
      default: null,
    },
    rating: {
      type: Number,
      min: [0, 'Rating cannot be negative'],
      max: [5, 'Rating cannot exceed 5'],
      default: 0,
    },
    reviewCount: {
      type: Number,
      min: [0, 'Review count cannot be negative'],
      default: 0,
    },
    salesCount: {
      type: Number,
      min: [0, 'Sales count cannot be negative'],
      default: 0,
    },
    currentRevision: {
      type: Number,
      min: [1, 'Current revision must be at least 1'],
      default: 1,
    },
    version: {
      type: Number,
      default: 0,
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
    deletedAt: { type: Date, default: null },
    termsLockedAt: { type: Date, default: null },
    sourcePreparationFence: { type: Number, select: false },
    // Internal creation provenance, never copied from request fields or public/owner serializers.
    duplication: { type: new mongoose.Schema({ schemaVersion: { type: Number, enum: [1], required: true },
      sourceListingId: { type: mongoose.Schema.Types.ObjectId, required: true },
      sourceVersion: { type: Number, min: 0, required: true }, keyHash: { type: String, required: true },
      fingerprint: { type: String, required: true },
    }, { _id: false, strict: 'throw' }), default: null, select: false, immutable: true },
    duplicateAuditPending: { type: Boolean, default: false, select: false },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
    versionKey: '__v',
    strict: 'throw',
  }
);

/**
 * Applies strict pricing invariants and Zero Duplication rules.
 * @param {MarketplaceListing} doc
 */
function applyPricingAndDuplicationInvariants(doc: mongoose.HydratedDocument<Listing>) {
  assertNoDuplicatedContent(doc, FORBIDDEN_DUPLICATION_FIELDS, 'listings');

  // 2. Negative price forbidden
  if (doc.price !== undefined && doc.price < 0) {
    throw new Error('Price cannot be negative');
  }

  // 3. Free pricing rules:
  // Paid listings require price > 0 (strictly check before any normalization)
  if (doc.isFree === false && (doc.price === undefined || doc.price <= 0)) {
    throw new Error('Paid listings must have a price greater than 0');
  }

  // If isFree is true, price must be 0
  if (doc.isFree === true && doc.price > 0) {
    throw new Error('Payable amounts on free listings are strictly forbidden. Price must be 0 when isFree is true.');
  }

  // If price is 0 and isFree is not explicitly set to false, ensure isFree is true
  if (doc.price === 0) {
    doc.isFree = true;
  }

  // Discount price rules
  if (doc.discountPrice !== null && doc.discountPrice !== undefined) {
    if (doc.isFree) {
      throw new Error('Discount price cannot be applied to free listings');
    }
    if (doc.discountPrice >= doc.price) {
      throw new Error('Discount price must be less than the regular price');
    }
    if (doc.discountPrice < 0) {
      throw new Error('Discount price cannot be negative');
    }
  }
}

marketplaceListingSchema.pre('validate', function () {
  synchronizeContentRefAndQuizId(this);
  applyPricingAndDuplicationInvariants(this);
});

marketplaceListingSchema.methods.validateSync = function (this: mongoose.HydratedDocument<Listing>, pathsToValidate?: string | string[], options?: Record<string, unknown>) {
  synchronizeContentRefAndQuizId(this);
  let invariantMessage: string | undefined;
  try {
    applyPricingAndDuplicationInvariants(this);
  } catch (err) {
    invariantMessage = err instanceof Error ? err.message : String(err);
  }
  const validationError = mongoose.Model.prototype.validateSync.call(this, pathsToValidate, options);
  if (invariantMessage !== undefined) {
    const finalErr = validationError || new mongoose.Error.ValidationError();
    finalErr.message = `MarketplaceListing validation failed: ${invariantMessage}`;
    finalErr.errors.price = new mongoose.Error.ValidatorError({
      message: invariantMessage,
      path: 'price',
      value: this.price,
    });
    return finalErr;
  }
  return validationError;
};

/**
 * Query normalization middleware to ensure legacy queries on `quizId`
 * also match `contentRef.contentId` with `contentType: 'quiz'`.
 */
export function normalizeQuizIdQuery(this: LegacyQuizQuery) {
  normalizeLegacyQuizQuery(this, { 'contentRef.contentType': 'quiz' });
}

marketplaceListingSchema.pre(
  ['find', 'findOne', 'countDocuments', 'findOneAndUpdate'],
  normalizeQuizIdQuery
);

// Single and compound indexes
marketplaceListingSchema.index({ sellerId: 1, status: 1 });
marketplaceListingSchema.index({ 'pendingModerationEvents.eventId': 1 }, { sparse: true });
marketplaceListingSchema.index({ sellerId: 1, createdAt: -1 });
marketplaceListingSchema.index({ status: 1, category: 1, createdAt: -1 });
marketplaceListingSchema.index({ status: 1, contentType: 1, createdAt: -1 });
marketplaceListingSchema.index({ status: 1, price: 1 });
marketplaceListingSchema.index({ status: 1, subject: 1, difficulty: 1, createdAt: -1 });
marketplaceListingSchema.index({ status: 1, salesCount: -1, publishedAt: -1 });
marketplaceListingSchema.index({ status: 1, publishedAt: -1, _id: -1 });
marketplaceListingSchema.index({ status: 1, price: 1, _id: 1 });
marketplaceListingSchema.index({ tags: 1, status: 1 });
marketplaceListingSchema.index({ quizId: 1 });
marketplaceListingSchema.index({ 'contentRef.contentId': 1, 'contentRef.contentType': 1 });
marketplaceListingSchema.index(
  { title: 'text', description: 'text', summary: 'text', tags: 'text' },
  { weights: { title: 10, tags: 5, summary: 3, description: 1 } }
);

export const MarketplaceListing: mongoose.Model<Listing> =
  mongoose.models.MarketplaceListing
    ? mongoose.model<Listing>('MarketplaceListing')
    : mongoose.model<Listing>('MarketplaceListing', marketplaceListingSchema);

export default MarketplaceListing;
