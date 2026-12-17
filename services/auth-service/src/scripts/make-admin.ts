import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import type { UserFields } from '../models/User.model.js';
import dotenv from 'dotenv';
dotenv.config();

const MONGO_URI = process.env.MONGO_URI;
const target = process.argv[2];
if (!MONGO_URI) throw new Error('MONGO_URI is required');
if (!target) throw new Error('Pass the target user email or username as the first argument');

interface AdminMembership {
  userId: Types.ObjectId;
  userEmail: string;
  userName?: string | null | undefined;
  roleSlugs: string[];
  assignedAt: Date;
  notes: string;
}

async function makeAdmin(uri: string, account: string) {
  const { connection } = await mongoose.connect(uri);
  const database = connection.db;
  if (!database) throw new Error('Admin promotion requires a database connection');
  console.log('Connected to the configured MongoDB database.');

  const users = database.collection<Pick<UserFields, 'email' | 'username' | 'role' | 'name'>>('users');
  const normalized = account.toLowerCase();
  const user = await users.findOne({
    $or: [{ email: normalized }, { username: normalized }],
  });

  if (!user) {
    throw new Error(`User '${account}' not found.`);
  }

  await users.updateOne({ _id: user._id }, { $set: { role: 'admin' } });
  console.log(`✅ User ${user.email} (@${user.username}) is now an ADMIN (role: 'admin')!`);

  // Also seed AdminMembership in mcq-platform
  const memberships = database.collection<AdminMembership>('adminmemberships');
  await memberships.updateOne(
    { userId: user._id },
    {
      $set: {
        userId: user._id,
        userEmail: user.email,
        userName: user.name || user.username,
        roleSlugs: ['super_admin'],
        assignedAt: new Date(),
        notes: 'Promoted via make-admin script',
      },
    },
    { upsert: true }
  );

  console.log(`🛡️ Assigned 'super_admin' membership.`);
}

try {
  await makeAdmin(MONGO_URI, target);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Admin promotion failed');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
