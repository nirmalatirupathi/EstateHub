import mongoose from 'mongoose'
import { config } from './config.js'

export async function connectDatabase(): Promise<void> {
  await mongoose.connect(config.mongoUri(), { serverSelectionTimeoutMS: 8000 })
  console.info('Connected to MongoDB')
}
