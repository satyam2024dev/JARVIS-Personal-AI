import mongoose from 'mongoose';

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

export function getDBStatus() {
  const { readyState, host, name } = mongoose.connection;
  return {
    connected: readyState === 1,
    readyState,
    status: READY_STATES[readyState] || 'unknown',
    host: host || null,
    name: name || null,
  };
}

export async function connectDB() {
  const mongoUri = process.env.MONGODB_URI;

  if (!mongoUri || !mongoUri.trim()) {
    throw new Error('MONGODB_URI environment variable is required');
  }

  mongoose.connection.on('error', (err) => {
    console.error('MongoDB runtime error:', { name: err?.name, code: err?.code });
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('MongoDB disconnected');
  });

  const conn = await mongoose.connect(mongoUri, {
    serverSelectionTimeoutMS: 5000,
  });

  console.log(`MongoDB connected: ${conn.connection.host} (database: ${conn.connection.name})`);
  return conn;
}
