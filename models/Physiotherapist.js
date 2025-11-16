const mongoose = require('mongoose');

const PhysiotherapistSchema = new mongoose.Schema({
  phoneNumber: {
    type: String,
    required: true,
    unique: true,
    index: true,  // Add index for better query performance
  },
  // Signup Flow Tracking
  signupStep: {
    type: Number,
    enum: [1, 2, 3, 4, 5, 6],
    default: 1,
  },
  applicationStatus: {
    type: String,
    enum: ['in_progress', 'pending_verification', 'verified', 'rejected'],
    default: 'in_progress',
  },
  phoneVerified: {
    type: Boolean,
    default: false,
  },

  // Step 1: Phone Verification
  otp: {
    type: String,
    required: false,
  },
  otpExpiry: {
    type: Date,
    required: false,
  },

  // Step 2: Basic Details
  fullName: {
    type: String,
    required: false,
  },
  gender: {
    type: String,
    enum: ['male', 'female', 'other'],
    required: false,
  },
  dateOfBirth: {
    type: Date,
    required: false,
  },
  email: {
    type: String,
    required: false,
  },
  qualification: {
    type: String,
    enum: ['BPT', 'MPT', 'other'],
    required: false,
  },
  yearsOfExperience: {
    type: Number,
    required: false,
  },
  specializations: {
    type: String,
    required: false,
  },
  address: {
    type: String,
    required: false,
  },
  city: {
    type: String,
    required: false,
  },
  state: {
    type: String,
    required: false,
  },
  pinCode: {
    type: String,
    required: false,
  },
  councilName: {
    type: String,
    required: false,
  },
  registrationNumber: {
    type: String,
    required: false,
  },
  registrationYear: {
    type: Number,
    required: false,
  },
  profilePicture: {
    type: String,
    required: false,
  },
  acceptsOnlineConsultation: {
    type: Boolean,
    default: false,
  },

  // Step 3: Bank Details
  bankDetails: {
    accountHolder: { type: String, required: false },
    bankName: { type: String, required: false },
    accountNumber: { type: String, required: false },
    ifscCode: { type: String, required: false },
    pan: { type: String, required: false },
    upiId: { type: String, required: false },
    cancelledChequeUrl: { type: String, required: false },
  },

  // Step 4: Documents
  documents: {
    governmentId: {
      idType: { type: String, required: false }, // 'aadhaar', 'pan', 'passport'
      url: { type: String, required: false },
      status: { 
        type: String, 
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending'
      },
      rejectionReason: { type: String, required: false },
      verifiedAt: { type: Date, required: false },
      verifiedBy: { type: String, required: false },
    },
    educationCertificate: {
      url: { type: String, required: false },
      status: { 
        type: String, 
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending'
      },
      rejectionReason: { type: String, required: false },
      verifiedAt: { type: Date, required: false },
      verifiedBy: { type: String, required: false },
    },
    registrationCertificate: {
      url: { type: String, required: false },
      status: { 
        type: String, 
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending'
      },
      rejectionReason: { type: String, required: false },
      verifiedAt: { type: Date, required: false },
      verifiedBy: { type: String, required: false },
    },
    experienceCertificate: {
      url: { type: String, required: false },
      status: { 
        type: String, 
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending'
      },
      rejectionReason: { type: String, required: false },
      verifiedAt: { type: Date, required: false },
      verifiedBy: { type: String, required: false },
    },
    addressProof: {
      url: { type: String, required: false },
      status: { 
        type: String, 
        enum: ['pending', 'approved', 'rejected'],
        default: 'pending'
      },
      rejectionReason: { type: String, required: false },
      verifiedAt: { type: Date, required: false },
      verifiedBy: { type: String, required: false },
    },
  },
  // Profile Picture Verification
  profilePictureVerification: {
    status: { 
      type: String, 
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending'
    },
    rejectionReason: { type: String, required: false },
    verifiedAt: { type: Date, required: false },
    verifiedBy: { type: String, required: false },
  },
  termsAccepted: {
    type: Boolean,
    default: false,
  },

  // Step 5: Consent Form
  consentForm: {
    generatedUrl: { type: String, required: false },
    signedFormUrl: { type: String, required: false },
    submittedAt: { type: Date, required: false },
  },

  // Step 6: Specialization & Experience
  specialization: {
    type: String,
    enum: [
      'Orthopedic',
      'Sports',
      'Neurological',
      'CardiovascularPulmonary',
      'Pediatric',
      'Geriatric',
      'WomensHealth',
      'Oncology',
      'WoundManagement',
      'ClinicalElectrophysiology',
      'Aquatic',
      'Vestibular',
      'Obstetrics'
    ],
    required: false,
  },
  experience: {
    type: Number,
    required: false,
    min: 0,
  },
  designation: {
    type: String,
    enum: ['Senior', 'Junior'],
    required: false,
  },

  // Original fields (keeping for backward compatibility)
  qualifications: {
    type: String,
    required: false,
  },
  hourlyRate: {
    type: Number,
    required: false,
  },
  availableHours: {
    type: String,
    required: false,
  },
  location: {
    lat: { type: Number, required: false },
    lng: { type: Number, required: false },
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
  role: {
    type: String,
    default: 'physiotherapist',
  },
  status: {
    type: String,
    enum: ['pending_verification', 'verified', 'rejected'],
    default: 'pending_verification',
  },
  bio: {
    type: String,
    required: false,
  },
  certifications: {
    type: [String],
    required: false,
  },
  languagesSpoken: {
    type: [String],
    required: false,
  },
  serviceTypes: {
    type: [String],
    required: false,
  },
  serviceRadiusKm: {
    type: Number,
    required: false,
  },
  maxPatientsPerDay: {
    type: Number,
    required: false,
  },
  travelPreferences: {
    daysAvailable: { type: [String], required: false },
    timeSlots: { type: [String], required: false },
  },
  governmentIdVerification: {
    idType: { type: String, required: false },
    idNumber: { type: String, required: false },
    documentUrl: { type: String, required: false },
    verified: { type: Boolean, default: false },
  },
  ratings: {
    average: { type: Number, default: 0 },
    count: { type: Number, default: 0 },
  },
  availabilityCalendar: [{
    date: { type: Date, required: true },
    available: { type: Boolean, default: true },
    timeSlots: { type: [String], required: false },
    startTime: { type: String, required: false },
    endTime: { type: String, required: false },
    isAvailable: { type: Boolean, default: true },
    maxPatients: { type: Number, default: 1 },
  }],
  payoutDetails: {
    upiId: { type: String, required: false },
    bankAccountNumber: { type: String, required: false },
    ifscCode: { type: String, required: false },
  },
  cancellationPolicy: {
    type: String,
    required: false,
  },
  pushToken: {
    type: String,
    required: false,
  },
  notificationPreferences: {
    push: { type: Boolean, default: true },
    sms: { type: Boolean, default: true },
    whatsapp: { type: Boolean, default: true },
  },
  lastActive: {
    type: Date,
    default: Date.now,
  },
});

module.exports = mongoose.model('Physiotherapist', PhysiotherapistSchema);