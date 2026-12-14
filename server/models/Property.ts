import mongoose, { Schema } from 'mongoose'

interface PropertyRecord {
  title: string
  description: string
  propertyType: 'apartment' | 'independent-house' | 'villa' | 'plot' | 'commercial'
  listingType: 'sale' | 'rent'
  price: number
  location: { city: string; locality: string; state: string; pincode?: string }
  bedrooms: number
  bathrooms: number
  areaSqFt: number
  amenities: string[]
  images: { fileId: string; url: string }[]
  owner: mongoose.Types.ObjectId
}

const propertySchema = new Schema<PropertyRecord>({
  title: { type: String, required: true, trim: true, minlength: 5, maxlength: 120 },
  description: { type: String, required: true, trim: true, minlength: 20, maxlength: 5000 },
  propertyType: { type: String, enum: ['apartment', 'independent-house', 'villa', 'plot', 'commercial'], required: true },
  listingType: { type: String, enum: ['sale', 'rent'], required: true },
  price: { type: Number, required: true, min: 1, max: 1_000_000_000_000 },
  location: {
    city: { type: String, required: true, trim: true, maxlength: 80 },
    locality: { type: String, required: true, trim: true, maxlength: 100 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    pincode: { type: String, trim: true, maxlength: 10 },
  },
  bedrooms: { type: Number, required: true, min: 0, max: 20 },
  bathrooms: { type: Number, required: true, min: 0, max: 20 },
  areaSqFt: { type: Number, required: true, min: 1, max: 10_000_000 },
  amenities: { type: [String], default: [], validate: (values: string[]) => values.length <= 20 },
  images: {
    type: [{
      fileId: { type: String, required: true },
      url: { type: String, required: true },
    }],
    default: [],
    validate: (images: { url: string; fileId: string }[]) => images.length <= 8,
  },
  owner: { type: Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true })

propertySchema.index({ 'location.city': 1, listingType: 1, propertyType: 1, price: 1 })
propertySchema.index({ 'location.locality': 1, bedrooms: 1, areaSqFt: 1 })

export const Property = (mongoose.models.Property as mongoose.Model<PropertyRecord> | undefined)
  ?? mongoose.model<PropertyRecord>('Property', propertySchema)
