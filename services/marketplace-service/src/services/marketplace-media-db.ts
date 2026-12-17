import mongoose from 'mongoose';

export function marketplaceMediaDb() {
  return mongoose.connection.getClient().db(process.env.MEDIA_DB_NAME || 'mcq_media');
}
