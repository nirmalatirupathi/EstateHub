import mongoose, { Schema, type InferSchemaType } from 'mongoose'

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  phone: { type: String, trim: true, maxlength: 20 },
  passwordHash: { type: String, required: true, select: false },
  resetTokenHash: { type: String, select: false },
  resetTokenExpiresAt: { type: Date, select: false },
}, { timestamps: true })

export type UserDocument = InferSchemaType<typeof userSchema> & { _id: mongoose.Types.ObjectId }
export const User = mongoose.models.User ?? mongoose.model('User', userSchema)
