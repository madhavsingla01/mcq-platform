import mongoose from 'mongoose';

export const sellerEventSchema = new mongoose.Schema({ eventId: { type: String, required: true }, timestamp: { type: Date, required: true },
  actorId: { type: String, required: true },
  data: { type: new mongoose.Schema({ subjectType: { type: String, enum: ['application', 'account'], required: true },
    recipientId: { type: String, required: true }, applicationId: { type: String, required: true }, accountId: { type: String },
    action: { type: String, required: true }, revision: { type: Number, min: 0, required: true },
  }, { _id: false, strict: 'throw' }), required: true },
}, { _id: false, strict: 'throw' });
