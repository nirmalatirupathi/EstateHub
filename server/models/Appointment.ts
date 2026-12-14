import mongoose, { Schema } from 'mongoose'

const appointmentSchema = new Schema({
  property: { type: Schema.Types.ObjectId, ref: 'Property', required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', select: false },
  visitorName: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  visitorEmail: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
  visitorPhone: { type: String, required: true, trim: true, maxlength: 20 },
  scheduledAt: { type: Date, required: true },
  status: { type: String, enum: ['pending', 'confirmed', 'cancelled'], default: 'pending', required: true },
  activeKey: { type: String, unique: true, sparse: true, select: false },
}, { timestamps: true })

appointmentSchema.index({ user: 1, scheduledAt: -1 })
appointmentSchema.index({ property: 1, status: 1, scheduledAt: 1 })

export const Appointment = mongoose.models.Appointment ?? mongoose.model('Appointment', appointmentSchema)
