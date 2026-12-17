import mongoose from 'mongoose';

// Saved with the authoritative order transition, then handed to the existing outbox.
export const pendingCommerceSchema = new mongoose.Schema({
  eventId: { type: String, required: true }, timestamp: { type: Date, required: true },
  data: { type: new mongoose.Schema({
    recipientId: { type: String, required: true }, role: { type: String, enum: ['buyer', 'seller'], required: true },
    orderId: { type: String, required: true }, listingId: { type: String, required: true },
    title: { type: String, required: true, maxlength: 200 },
    decision: { type: String, enum: ['payment_verified', 'refund_verified', 'disputed', 'dispute_won', 'chargeback'], required: true },
    amountMinor: { type: Number, required: true, min: 1 }, currency: { type: String, enum: ['USD', 'EUR', 'GBP', 'INR'], required: true },
    mode: { type: String, enum: ['test'], required: true },
  }, { _id: false }), required: true },
}, { _id: false });
