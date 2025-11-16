const mongoose = require('mongoose');

const BookingSchema = new mongoose.Schema({
  patientPhone: {
    type: String,
    required: true,
  },
  patientName: {
    type: String,
    default: '',
  },
  physioPhone: {
    type: String,
    required: true,
  },
  physioName: {
    type: String,
    default: '',
  },
  doctorPhone: {
    type: String,
    default: null,
  },
  doctorName: {
    type: String,
    default: '',
  },
  date: {
    type: String,
    required: true,
  },
  time: {
    type: String,
    required: true,
  },
  duration: {
    type: Number,
    required: true,
  },
  charges: {
    type: Number,
    required: true,
  },
  serviceType: {
    type: String,
    required: true,
  },
  // Package pricing fields
  packageType: {
    type: String,
    enum: ['perConsultation', 'sevenDays', 'fourteenDays', 'twentyFiveDays'],
    default: 'perConsultation',
  },
  packageDetails: {
    designation: {
      type: String,
      enum: ['Senior', 'Junior'],
    },
    specialization: String,
    basePrice: Number,
    taxRate: {
      type: Number,
      default: 0.05, // 5% tax
    },
    tax: Number,
    totalCharges: Number,
  },
  paymentMethod: {
    type: String,
    enum: ['cash', 'online'],
    default: 'cash',
  },
  paymentStatus: {
    type: String,
    enum: ['pending', 'done', 'failed'],
    default: 'pending',
  },
  paymentId: {
    type: String,
    default: null,
  },
  status: {
    type: String,
    enum: ['pending', 'confirmed', 'completed', 'cancelled', 'rescheduled', 'reschedule_pending_patient', 'reschedule_pending_physio'],
    default: 'pending',
  },
  // Reschedule request tracking
  rescheduleRequest: {
    initiatedBy: {
      type: String,
      enum: ['patient', 'physiotherapist'],
    },
    newDate: String,
    newTime: String,
    previousDate: String,
    previousTime: String,
    status: {
      type: String,
      enum: ['pending', 'accepted', 'declined'],
      default: 'pending',
    },
    reason: String,
    requestedAt: Date,
    respondedAt: Date,
  },
  // Bill/Invoice related fields
  billId: {
    type: String,
    default: null,
  },
  billNumber: {
    type: String,
    default: null,
    index: true,
  },
  billUrl: {
    type: String,
    default: null,
  },
  billGeneratedAt: {
    type: Date,
    default: null,
  },
  billData: {
    invoiceNumber: String,
    invoiceDate: String,
    paymentMethod: String,
    description: String,
    taxAmount: Number,
    subtotal: Number,
    totalAmount: Number,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('Booking', BookingSchema);