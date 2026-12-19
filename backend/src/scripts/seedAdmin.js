import { env } from '../config/env.js';
import { connectDB, disconnectDB } from '../config/db.js';
import { User } from '../models/User.js';
import { logger } from '../utils/logger.js';

async function seedAdmin() {
  const adminName = (process.env.ADMIN_NAME || 'AutoPing Admin').trim();
  const adminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();

  if (!adminEmail || !adminEmail.includes('@')) {
    throw new Error('Set a valid ADMIN_EMAIL in backend/.env before running seed:admin');
  }

  await connectDB(env.mongodbUri);

  const existing = await User.findOne({ email: adminEmail });

  if (existing) {
    existing.name = adminName;
    existing.role = 'admin';
    existing.plan = 'unlimited';
    await existing.save();
    logger.info('Existing account promoted to admin with unlimited plan', {
      userId: existing._id.toString(),
      email: existing.email,
    });
  } else {
    const admin = await User.create({
      name: adminName,
      email: adminEmail,
      role: 'admin',
      plan: 'unlimited',
    });
    logger.info('Admin account created with unlimited plan', {
      userId: admin._id.toString(),
      email: admin.email,
    });
  }

  await disconnectDB();
}

seedAdmin().catch(async (err) => {
  logger.error('Failed to seed admin account', { error: err.message });
  await disconnectDB().catch(() => {});
  process.exit(1);
});
