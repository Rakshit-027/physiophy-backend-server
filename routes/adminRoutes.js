const express = require('express');
const router = express.Router();
// Admin: Get All Doctors
const Doctor = require('../models/Doctor');
router.get('/admin/doctors', async (req, res) => {
  try {
    const doctors = await Doctor.find({});
    console.log(`Fetched ${doctors.length} doctors for admin`);
    res.json(doctors);
  } catch (error) {
    console.error(`Error fetching doctors for admin:`, error.message);
    res.status(500).json({ success: false, error: `Failed to fetch doctors: ${error.message}` });
  }
});

// Admin: Get Approved Doctors Only
router.get('/admin/doctors/approved', async (req, res) => {
  try {
    const doctors = await Doctor.find({ status: 'active' });
    console.log(`Fetched ${doctors.length} approved doctors for admin`);
    res.json(doctors);
  } catch (error) {
    console.error(`Error fetching approved doctors for admin:`, error.message);
    res.status(500).json({ success: false, error: `Failed to fetch approved doctors: ${error.message}` });
  }
});

// Admin: Get Pending Doctors Only
router.get('/admin/doctors/pending', async (req, res) => {
  try {
    const doctors = await Doctor.find({ status: 'pending' });
    console.log(`Fetched ${doctors.length} pending doctors for admin`);
    res.json(doctors);
  } catch (error) {
    console.error(`Error fetching pending doctors for admin:`, error.message);
    res.status(500).json({ success: false, error: `Failed to fetch pending doctors: ${error.message}` });
  }
});

// Admin: Verify/Reject Doctor
router.post('/admin/verify-doctor', async (req, res) => {
  const { phoneNumber, status } = req.body;
  if (!phoneNumber || !status) {
    console.log(`Missing fields in verify-doctor: ${JSON.stringify(req.body)}`);
    return res.status(400).json({ success: false, error: 'Phone number and status are required' });
  }
  if (!['active', 'inactive', 'pending'].includes(status)) {
    console.log(`Invalid status: ${status}`);
    return res.status(400).json({ success: false, error: 'Status must be "active", "inactive", or "pending"' });
  }
  try {
    await Doctor.updateOne(
      { phoneNumber },
      { $set: { status } }
    );
    console.log(`Doctor ${phoneNumber} status updated to ${status}`);
    res.json({ success: true });
  } catch (error) {
    console.error(`Error updating doctor ${phoneNumber} status:`, error.message);
    res.status(500).json({ success: false, error: `Failed to update doctor status: ${error.message}` });
  }
});

// Admin: Update doctor information
router.put('/admin/doctors/:phoneNumber', async (req, res) => {
  const { phoneNumber } = req.params;
  const { fullName, specialization, clinicName, email } = req.body;
  
  if (!phoneNumber) {
    return res.status(400).json({ success: false, error: 'Phone number is required' });
  }
  
  try {
    const updateData = {};
    if (fullName) updateData.fullName = fullName;
    if (specialization) updateData.specialization = specialization;
    if (clinicName) updateData.clinicName = clinicName;
    if (email) updateData.email = email;
    
    const updatedDoctor = await Doctor.findOneAndUpdate(
      { phoneNumber },
      { $set: updateData },
      { new: true } // Return the updated document
    );
    
    if (!updatedDoctor) {
      return res.status(404).json({ success: false, error: `Doctor with phone number ${phoneNumber} not found` });
    }
    
    console.log(`Doctor ${phoneNumber} information updated`);
    res.json({ success: true, doctor: updatedDoctor });
  } catch (error) {
    console.error(`Error updating doctor ${phoneNumber} information:`, error.message);
    res.status(500).json({ success: false, error: `Failed to update doctor information: ${error.message}` });
  }
});
// ...existing code...
const Admin = require('../models/Admin');
const Physiotherapist = require('../models/Physiotherapist');
const Patient = require('../models/Patient');
const Booking = require('../models/Booking');
const HomeVisitBooking = require('../models/HomeVisitBooking');
const OnlineBooking = require('../models/OnlineBooking');
const Bill = require('../models/Bill');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

// Generate JWT
const generateToken = (id, role, email) => {
  return jwt.sign({ id, role, email }, process.env.JWT_SECRET, {
    expiresIn: '30d',
  });
};

// Admin: Get All Physiotherapists
router.get('/admin/physiotherapists', async (req, res) => {
  try {
    const physios = await Physiotherapist.find({});
    console.log(`Fetched ${physios.length} physiotherapists for admin`);
    res.json(physios);
  } catch (error) {
    console.error(`Error fetching physiotherapists for admin:`, error.message);
    res.status(500).json({ success: false, error: `Failed to fetch physiotherapists: ${error.message}` });
  }
});

// Admin: Get Approved Physiotherapists Only
router.get('/admin/physiotherapists/approved', async (req, res) => {
  try {
    // Query for verified physiotherapists - check both new and old verification fields
    const physios = await Physiotherapist.find({ 
      $or: [
        { applicationStatus: 'verified' },  // New signup flow
        { status: 'verified' }              // Legacy field
      ]
    });
    console.log(`Fetched ${physios.length} approved physiotherapists for admin`);
    res.json(physios);
  } catch (error) {
    console.error(`Error fetching approved physiotherapists for admin:`, error.message);
    res.status(500).json({ success: false, error: `Failed to fetch approved physiotherapists: ${error.message}` });
  }
});

// Admin: Get All Patients
router.get('/admin/patients', async (req, res) => {
  try {
    const patients = await Patient.find({});
    console.log(`Fetched ${patients.length} patients for admin`);
    res.json(patients);
  } catch (error) {
    console.error(`Error fetching patients for admin:`, error.message);
    res.status(500).json({ success: false, error: `Failed to fetch patients: ${error.message}` });
  }
});

// Admin: Get All Bookings
router.get('/admin/bookings', async (req, res) => {
  try {
    const bookings = await Booking.find({});
    console.log(`Fetched ${bookings.length} bookings for admin`);
    res.json(bookings.map(booking => ({ id: booking._id.toString(), ...booking.toObject() })));
  } catch (error) {
    console.error(`Error fetching bookings for admin:`, error.message);
    res.status(500).json({ success: false, error: `Failed to fetch bookings: ${error.message}` });
  }
});

// Admin: Get All Home Visit Bookings
router.get('/admin/home-visit-bookings', async (req, res) => {
  try {
    const HomeVisitBooking = require('../models/HomeVisitBooking');
    const bookings = await HomeVisitBooking.find({}).sort({ createdAt: -1 });
    console.log(`Fetched ${bookings.length} home-visit bookings for admin`);
    res.json(bookings.map(booking => ({ id: booking._id.toString(), ...booking.toObject() })));
  } catch (error) {
    console.error(`Error fetching home-visit bookings for admin:`, error.message);
    res.status(500).json({ success: false, error: `Failed to fetch home-visit bookings: ${error.message}` });
  }
});

// Admin: Get All Online Bookings
router.get('/admin/online-bookings', async (req, res) => {
  try {
    const OnlineBooking = require('../models/OnlineBooking');
    const bookings = await OnlineBooking.find({}).sort({ createdAt: -1 });
    console.log(`Fetched ${bookings.length} online bookings for admin`);
    res.json(bookings.map(booking => ({ id: booking._id.toString(), ...booking.toObject() })));
  } catch (error) {
    console.error(`Error fetching online bookings for admin:`, error.message);
    res.status(500).json({ success: false, error: `Failed to fetch online bookings: ${error.message}` });
  }
});

// Admin: Approve/Reject Physiotherapist
router.post('/admin/verify-physio', async (req, res) => {
  const { phoneNumber, status } = req.body;
  if (!phoneNumber || !status) {
    console.log(`Missing fields in verify-physio: ${JSON.stringify(req.body)}`);
    return res.status(400).json({ success: false, error: 'Phone number and status are required' });
  }
  if (!['verified', 'rejected'].includes(status)) {
    console.log(`Invalid status: ${status}`);
    return res.status(400).json({ success: false, error: 'Status must be "verified" or "rejected"' });
  }
  try {
    await Physiotherapist.updateOne(
      { phoneNumber },
      { $set: { status } }
    );
    console.log(`Physiotherapist ${phoneNumber} status updated to ${status}`);
    res.json({ success: true });
  } catch (error) {
    console.error(`Error updating physiotherapist ${phoneNumber} status:`, error.message);
    res.status(500).json({ success: false, error: `Failed to update physiotherapist status: ${error.message}` });
  }
});

// Admin: Update physiotherapist information
router.put('/admin/physiotherapists/:phoneNumber', async (req, res) => {
  const { phoneNumber } = req.params;
  const { fullName, specializations, qualifications, hourlyRate } = req.body;
  
  if (!phoneNumber) {
    return res.status(400).json({ success: false, error: 'Phone number is required' });
  }
  
  try {
    const updateData = {};
    if (fullName) updateData.fullName = fullName;
    if (specializations) updateData.specializations = specializations;
    if (qualifications) updateData.qualifications = qualifications;
    if (hourlyRate) updateData.hourlyRate = Number(hourlyRate);
    
    const updatedPhysio = await Physiotherapist.findOneAndUpdate(
      { phoneNumber },
      { $set: updateData },
      { new: true }
    );
    
    if (!updatedPhysio) {
      return res.status(404).json({ success: false, error: `Physiotherapist with phone number ${phoneNumber} not found` });
    }
    
    console.log(`Physiotherapist ${phoneNumber} information updated`);
    res.json({ success: true, physiotherapist: updatedPhysio });
  } catch (error) {
    console.error(`Error updating physiotherapist ${phoneNumber} information:`, error.message);
    res.status(500).json({ success: false, error: `Failed to update physiotherapist information: ${error.message}` });
  }
});

// Admin Registration
router.post('/admin/register', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ success: false, error: 'Email and password are required' });
  }
  try {
    const hashedPassword = await bcrypt.hash(password, 10); // Hash with salt rounds = 10
    const newAdmin = new Admin({ email, password: hashedPassword, role: 'admin' });
    await newAdmin.save();
    res.json({ success: true, message: 'Admin registered successfully' });
  } catch (error) {
    console.error('Error registering admin:', error.message);
    res.status(500).json({ success: false, error: `Failed to register admin: ${error.message}` });
  }
});

// Admin Login
router.post('/admin/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ success: false, error: 'Email and password are required' });
  }
  try {
    const adminUser = await Admin.findOne({ email, role: 'admin' });
    if (!adminUser) {
      return res.status(401).json({ success: false, error: 'Invalid credentials' });
    }
    const isPasswordValid = await bcrypt.compare(password, adminUser.password);
    if (isPasswordValid) {
      const token = generateToken(adminUser._id, adminUser.role, adminUser.email);
      console.log('Backend generated token:', token);
      console.log('Backend type of token:', typeof token);
      const responsePayload = { success: true, token, user: { id: adminUser._id, email: adminUser.email, role: adminUser.role } };
      console.log('Backend sending response:', responsePayload);
      res.json(responsePayload);
    } else {
      res.status(401).json({ success: false, error: 'Invalid credentials' });
    }
  } catch (error) {
    console.error('Error during admin login:', error.message);
    res.status(500).json({ success: false, error: `Failed to login: ${error.message}` });
  }
});

// ===================== DOCUMENT VERIFICATION MANAGEMENT =====================

// Admin: Get all physiotherapists with documents for verification
router.get('/admin/physiotherapists/documents/pending', async (req, res) => {
  try {
    // Find all physiotherapists with at least one pending document
    const physios = await Physiotherapist.find({
      $or: [
        { 'documents.governmentId.status': 'pending' },
        { 'documents.educationCertificate.status': 'pending' },
        { 'documents.registrationCertificate.status': 'pending' },
        { 'documents.experienceCertificate.status': 'pending' },
        { 'documents.addressProof.status': 'pending' },
        { 'profilePictureVerification.status': 'pending' },
      ]
    }).sort({ createdAt: -1 });

    console.log(`Fetched ${physios.length} physiotherapists with pending documents`);
    res.json(physios);
  } catch (error) {
    console.error('Error fetching physiotherapists with pending documents:', error.message);
    res.status(500).json({ success: false, error: `Failed to fetch documents: ${error.message}` });
  }
});

// Admin: Get specific physiotherapist with all their documents
router.get('/admin/physiotherapist/:phoneNumber/documents', async (req, res) => {
  try {
    const { phoneNumber } = req.params;
    const physio = await Physiotherapist.findOne({ phoneNumber });

    if (!physio) {
      return res.status(404).json({ success: false, error: 'Physiotherapist not found' });
    }

    // Return complete physiotherapist information including consent form
    const documentInfo = {
      phoneNumber: physio.phoneNumber,
      fullName: physio.fullName,
      email: physio.email,
      gender: physio.gender,
      dateOfBirth: physio.dateOfBirth,
      qualification: physio.qualification,
      yearsOfExperience: physio.yearsOfExperience,
      specializations: physio.specializations,
      address: physio.address,
      city: physio.city,
      state: physio.state,
      pinCode: physio.pinCode,
      councilName: physio.councilName,
      registrationNumber: physio.registrationNumber,
      registrationYear: physio.registrationYear,
      profilePicture: physio.profilePicture,
      acceptsOnlineConsultation: physio.acceptsOnlineConsultation,
      bankDetails: physio.bankDetails,
      documents: physio.documents,
      profilePictureVerification: physio.profilePictureVerification,
      consentForm: physio.consentForm,
      termsAccepted: physio.termsAccepted,
      applicationStatus: physio.applicationStatus,
      signupStep: physio.signupStep,
      phoneVerified: physio.phoneVerified,
    };

    res.json(documentInfo);
  } catch (error) {
    console.error('Error fetching physiotherapist documents:', error.message);
    res.status(500).json({ success: false, error: `Failed to fetch documents: ${error.message}` });
  }
});

// Admin: Verify/Approve a specific document
router.post('/admin/verify-document', async (req, res) => {
  const { phoneNumber, documentType, status, rejectionReason, adminId } = req.body;

  if (!phoneNumber || !documentType || !status) {
    return res.status(400).json({
      success: false,
      error: 'Phone number, document type, and status are required'
    });
  }

  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({
      success: false,
      error: 'Status must be "approved" or "rejected"'
    });
  }

  const validDocTypes = [
    'governmentId',
    'educationCertificate',
    'registrationCertificate',
    'experienceCertificate',
    'addressProof',
    'profilePicture'
  ];

  if (!validDocTypes.includes(documentType)) {
    return res.status(400).json({
      success: false,
      error: `Invalid document type. Must be one of: ${validDocTypes.join(', ')}`
    });
  }

  try {
    const updateData = {};

    if (documentType === 'profilePicture') {
      updateData['profilePictureVerification.status'] = status;
      updateData['profilePictureVerification.verifiedAt'] = new Date();
      if (adminId) updateData['profilePictureVerification.verifiedBy'] = adminId;
      if (status === 'rejected' && rejectionReason) {
        updateData['profilePictureVerification.rejectionReason'] = rejectionReason;
      }
    } else {
      updateData[`documents.${documentType}.status`] = status;
      updateData[`documents.${documentType}.verifiedAt`] = new Date();
      if (adminId) updateData[`documents.${documentType}.verifiedBy`] = adminId;
      if (status === 'rejected' && rejectionReason) {
        updateData[`documents.${documentType}.rejectionReason`] = rejectionReason;
      }
    }

    const updatedPhysio = await Physiotherapist.findOneAndUpdate(
      { phoneNumber },
      { $set: updateData },
      { new: true }
    );

    if (!updatedPhysio) {
      return res.status(404).json({ success: false, error: 'Physiotherapist not found' });
    }

    console.log(`Document verification updated for ${phoneNumber}: ${documentType} - ${status}`);
    res.json({
      success: true,
      message: `${documentType} ${status} successfully`,
      physiotherapist: updatedPhysio
    });
  } catch (error) {
    console.error(`Error updating document verification:`, error.message);
    res.status(500).json({ success: false, error: `Failed to update document: ${error.message}` });
  }
});

// Admin: Approve all documents for a physiotherapist (final approval)
router.post('/admin/approve-physiotherapist', async (req, res) => {
  const { phoneNumber, adminId } = req.body;

  if (!phoneNumber) {
    return res.status(400).json({
      success: false,
      error: 'Phone number is required'
    });
  }

  try {
    const physio = await Physiotherapist.findOne({ phoneNumber });

    if (!physio) {
      return res.status(404).json({ success: false, error: 'Physiotherapist not found' });
    }

    // Update all documents to approved and set status to verified
    const updateData = {
      'documents.governmentId.status': 'approved',
      'documents.educationCertificate.status': 'approved',
      'documents.registrationCertificate.status': 'approved',
      'documents.experienceCertificate.status': 'approved',
      'documents.addressProof.status': 'approved',
      'profilePictureVerification.status': 'approved',
      'status': 'verified',
      'applicationStatus': 'verified',
      'verifiedAt': new Date(),
    };

    // Set verification timestamps and admin ID
    for (let docType of ['governmentId', 'educationCertificate', 'registrationCertificate', 'experienceCertificate', 'addressProof']) {
      updateData[`documents.${docType}.verifiedAt`] = new Date();
      if (adminId) updateData[`documents.${docType}.verifiedBy`] = adminId;
    }

    updateData['profilePictureVerification.verifiedAt'] = new Date();
    if (adminId) updateData['profilePictureVerification.verifiedBy'] = adminId;

    const updatedPhysio = await Physiotherapist.findOneAndUpdate(
      { phoneNumber },
      { $set: updateData },
      { new: true }
    );

    console.log(`Physiotherapist ${phoneNumber} fully approved`);
    res.json({
      success: true,
      message: 'Physiotherapist approved successfully',
      physiotherapist: updatedPhysio
    });
  } catch (error) {
    console.error(`Error approving physiotherapist:`, error.message);
    res.status(500).json({ success: false, error: `Failed to approve physiotherapist: ${error.message}` });
  }
});

// Admin: Reject physiotherapist with reason
router.post('/admin/reject-physiotherapist', async (req, res) => {
  const { phoneNumber, rejectionReason, adminId } = req.body;

  if (!phoneNumber || !rejectionReason) {
    return res.status(400).json({
      success: false,
      error: 'Phone number and rejection reason are required'
    });
  }

  try {
    const physio = await Physiotherapist.findOne({ phoneNumber });

    if (!physio) {
      return res.status(404).json({ success: false, error: 'Physiotherapist not found' });
    }

    const updateData = {
      'status': 'rejected',
      'applicationStatus': 'rejected',
      'rejectionReason': rejectionReason,
      'rejectedAt': new Date(),
    };

    if (adminId) updateData['rejectedBy'] = adminId;

    const updatedPhysio = await Physiotherapist.findOneAndUpdate(
      { phoneNumber },
      { $set: updateData },
      { new: true }
    );

    console.log(`Physiotherapist ${phoneNumber} rejected. Reason: ${rejectionReason}`);
    res.json({
      success: true,
      message: 'Physiotherapist rejected',
      physiotherapist: updatedPhysio
    });
  } catch (error) {
    console.error(`Error rejecting physiotherapist:`, error.message);
    res.status(500).json({ success: false, error: `Failed to reject physiotherapist: ${error.message}` });
  }
});

// ===================== OFFLINE BOOKINGS MANAGEMENT =====================

const OfflineAppointment = require('../models/OfflineAppointment');
const OfflineBooking = require('../models/OfflineBooking');
const OfflineCenter = require('../models/OfflineCenter');
const TimeSlot = require('../models/TimeSlot');

// Get all offline appointments for admin (combines both OfflineAppointment and OfflineBooking)
router.get('/admin/offline-bookings', async (req, res) => {
  try {
    // Fetch from both offline booking models
    const [appointments, offlineBookings] = await Promise.all([
      OfflineAppointment.find()
        .populate('centerId')
        .populate('slotId')
        .sort({ createdAt: -1 }),
      OfflineBooking.find()
        .sort({ createdAt: -1 })
    ]);
    
    // Combine and normalize the data
    const allBookings = [
      ...appointments.map(apt => ({ id: apt._id.toString(), ...apt.toObject() })),
      ...offlineBookings.map(booking => ({ id: booking._id.toString(), ...booking.toObject() }))
    ];
    
    console.log(`Fetched ${allBookings.length} offline bookings for admin (${appointments.length} appointments + ${offlineBookings.length} bookings)`);
    res.json(allBookings);
  } catch (error) {
    console.error('Error fetching offline bookings:', error.message);
    res.status(500).json({ error: 'Failed to fetch offline bookings' });
  }
});

// Get all offline centers for admin
router.get('/admin/offline-centers', async (req, res) => {
  try {
    const centers = await OfflineCenter.find().sort({ createdAt: -1 });
    console.log(`Fetched ${centers.length} offline centers for admin`);
    res.json(centers);
  } catch (error) {
    console.error('Error fetching offline centers:', error.message);
    res.status(500).json({ error: 'Failed to fetch offline centers' });
  }
});

// Add new offline center
router.post('/admin/offline-centers', async (req, res) => {
  try {
    const { name, address, phone } = req.body;
    
    if (!name || !address || !phone) {
      return res.status(400).json({ error: 'Name, address, and phone are required' });
    }

    const newCenter = new OfflineCenter({
      name,
      address,
      phone,
      isActive: true,
    });

    await newCenter.save();
    console.log(`New offline center added: ${name}`);
    res.status(201).json(newCenter);
  } catch (error) {
    console.error('Error adding offline center:', error.message);
    res.status(500).json({ error: 'Failed to add offline center' });
  }
});

// Update offline booking status
router.patch('/admin/offline-bookings/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { status, adminNotes, rejectionReason } = req.body;

    if (!['pending', 'confirmed', 'rejected', 'completed', 'cancelled'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const updateData = {
      status,
      updatedAt: new Date(),
    };

    if (adminNotes) updateData.adminNotes = adminNotes;
    if (status === 'confirmed') updateData.confirmedAt = new Date();
    if (status === 'completed') updateData.completedAt = new Date();
    if (status === 'rejected' && rejectionReason) updateData.rejectionReason = rejectionReason;

    const updatedBooking = await OfflineAppointment.findByIdAndUpdate(
      id,
      updateData,
      { new: true }
    ).populate('centerId').populate('slotId');

    console.log(`Offline booking ${id} status updated to ${status}`);
    res.json(updatedBooking);
  } catch (error) {
    console.error('Error updating offline booking:', error.message);
    res.status(500).json({ error: 'Failed to update offline booking' });
  }
});

// Get offline bookings by status
router.get('/admin/offline-bookings/status/:status', async (req, res) => {
  try {
    const { status } = req.params;
    
    const bookings = await OfflineAppointment.find({ status })
      .populate('centerId')
      .populate('slotId')
      .sort({ createdAt: -1 });

    console.log(`Fetched ${bookings.length} offline bookings with status: ${status}`);
    res.json(bookings);
  } catch (error) {
    console.error('Error fetching offline bookings by status:', error.message);
    res.status(500).json({ error: 'Failed to fetch offline bookings' });
  }
});

// Get offline bookings statistics
router.get('/admin/offline-bookings/stats', async (req, res) => {
  try {
    const total = await OfflineAppointment.countDocuments();
    const pending = await OfflineAppointment.countDocuments({ status: 'pending' });
    const confirmed = await OfflineAppointment.countDocuments({ status: 'confirmed' });
    const rejected = await OfflineAppointment.countDocuments({ status: 'rejected' });
    const completed = await OfflineAppointment.countDocuments({ status: 'completed' });

    res.json({
      total,
      pending,
      confirmed,
      rejected,
      completed,
    });
  } catch (error) {
    console.error('Error fetching offline bookings statistics:', error.message);
    res.status(500).json({ error: 'Failed to fetch statistics' });
  }
});

// DEBUG: List all admin users (development only)
router.get('/admin/debug/users', async (req, res) => {
  try {
    const admins = await Admin.find({}, 'email role createdAt -password');
    res.json({
      count: admins.length,
      users: admins,
      message: 'Development endpoint - remove in production'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * ============================================
 * PACKAGE MANAGEMENT ROUTES
 * ============================================
 */

const PhysiotherapistPackage = require('../models/PhysiotherapistPackage');
const { getPackagePrice } = require('../models/PhysiotherapyPackages');

// Get packages for a specific physiotherapist
router.get('/admin/physio-packages/:physioPhone', async (req, res) => {
  try {
    const { physioPhone } = req.params;

    // Try to find custom packages first
    let customPackage = await PhysiotherapistPackage.findOne({ physioPhone });

    if (customPackage) {
      return res.json({
        success: true,
        packages: customPackage.packages,
        sessionCounts: customPackage.sessionCounts,
        isCustom: true
      });
    }

    // If no custom packages, get default packages from physiotherapist
    const physio = await Physiotherapist.findOne({ phoneNumber: physioPhone });
    if (!physio) {
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found'
      });
    }

    // Get default pricing based on specialization and designation
    const designation = physio.designation || 'Senior';
    const specialization = physio.specialization || 'Orthopedic';
    
    const defaultPrices = getPackagePrice(designation, specialization);
    
    if (!defaultPrices) {
      return res.status(404).json({
        success: false,
        message: 'Default pricing not found for this specialization'
      });
    }

    res.json({
      success: true,
      packages: defaultPrices.packages ? {
        perConsultation: defaultPrices.perConsultation,
        sevenDays: defaultPrices.packages.sevenDays,
        fourteenDays: defaultPrices.packages.fourteenDays,
        twentyFiveDays: defaultPrices.packages.twentyFiveDays
      } : defaultPrices,
      sessionCounts: {
        sevenDays: 7,
        fourteenDays: 14,
        twentyFiveDays: 25
      },
      isCustom: false
    });
  } catch (error) {
    console.error('Error fetching physio packages:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch packages: ' + error.message
    });
  }
});

// Update packages for a specific physiotherapist
router.put('/admin/update-physio-packages', async (req, res) => {
  try {
    const { physioPhone, packages, sessionCounts } = req.body;

    if (!physioPhone || !packages) {
      return res.status(400).json({
        success: false,
        message: 'Phone number and packages are required'
      });
    }

    // Validate that all required package prices are present
    const requiredFields = ['perConsultation', 'sevenDays', 'fourteenDays', 'twentyFiveDays'];
    for (const field of requiredFields) {
      if (packages[field] === undefined || packages[field] === null) {
        return res.status(400).json({
          success: false,
          message: `Package price for ${field} is required`
        });
      }
    }

    // Get physiotherapist details
    const physio = await Physiotherapist.findOne({ phoneNumber: physioPhone });
    if (!physio) {
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found'
      });
    }

    // Create or update custom package
    let customPackage = await PhysiotherapistPackage.findOne({ physioPhone });

    if (!customPackage) {
      customPackage = new PhysiotherapistPackage({
        physioPhone,
        physioName: physio.fullName,
        specialization: physio.specialization,
        designation: physio.designation,
        packages,
        sessionCounts: sessionCounts || {
          sevenDays: 7,
          fourteenDays: 14,
          twentyFiveDays: 25
        }
      });
    } else {
      customPackage.packages = packages;
      if (sessionCounts) {
        customPackage.sessionCounts = sessionCounts;
      }
      customPackage.updatedAt = new Date();
    }

    await customPackage.save();

    console.log(`✅ Packages updated for physiotherapist: ${physioPhone}`);
    
    res.json({
      success: true,
      message: 'Packages updated successfully',
      packages: customPackage.packages,
      sessionCounts: customPackage.sessionCounts
    });
  } catch (error) {
    console.error('Error updating physio packages:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update packages: ' + error.message
    });
  }
});

// Reset physiotherapist packages to defaults
router.delete('/admin/reset-physio-packages/:physioPhone', async (req, res) => {
  try {
    const { physioPhone } = req.params;

    await PhysiotherapistPackage.deleteOne({ physioPhone });

    console.log(`🔄 Packages reset to defaults for: ${physioPhone}`);

    res.json({
      success: true,
      message: 'Packages reset to defaults successfully'
    });
  } catch (error) {
    console.error('Error resetting physio packages:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reset packages: ' + error.message
    });
  }
});

// Get all custom packages (with pagination)
router.get('/admin/custom-packages', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const customPackages = await PhysiotherapistPackage.find({})
      .skip(skip)
      .limit(limit)
      .sort({ updatedAt: -1 });

    const total = await PhysiotherapistPackage.countDocuments({});

    res.json({
      success: true,
      customPackages,
      pagination: {
        total,
        page,
        limit,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Error fetching custom packages:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch custom packages: ' + error.message
    });
  }
});

/**
 * ============================================
 * BASE PACKAGE PRICING MANAGEMENT ROUTES
 * ============================================
 * Endpoints to manage the base package pricing in database
 */

const { PackagePrice } = require('../models/PhysiotherapyPackages');
const { autoSeedPackagePrices } = require('../services/pricingService');

// Get all base packages from database
router.get('/admin/packages', async (req, res) => {
  try {
    // Auto-seed if database is empty
    await autoSeedPackagePrices();
    
    let packages = await PackagePrice.find({}).sort({ designation: 1, specialization: 1 });
    
    // If still empty after seeding attempt, return hardcoded packages
    if (packages.length === 0) {
      console.log('📦 Database is empty after seeding attempt, returning hardcoded packages');
      const { physiotherapyPackages } = require('../models/PhysiotherapyPackages');
      
      const hardcodedPackages = [];
      for (const [designation, specs] of Object.entries(physiotherapyPackages)) {
        for (const [specialization, pricing] of Object.entries(specs)) {
          hardcodedPackages.push({
            _id: `${designation}-${specialization}`,
            designation,
            specialization,
            perConsultation: pricing.perConsultation,
            packages: {
              sevenDays: pricing.packages.sevenDays,
              fourteenDays: pricing.packages.fourteenDays,
              twentyFiveDays: pricing.packages.twentyFiveDays
            },
            isFromCode: true,
            createdAt: new Date(),
            updatedAt: new Date()
          });
        }
      }
      return res.json(hardcodedPackages);
    }

    res.json(packages);
  } catch (error) {
    console.error('Error fetching packages:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch packages: ' + error.message
    });
  }
});

// Get specific package by ID
router.get('/admin/packages/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const pkg = await PackagePrice.findById(id);

    if (!pkg) {
      return res.status(404).json({
        success: false,
        message: 'Package not found'
      });
    }

    res.json(pkg);
  } catch (error) {
    console.error('Error fetching package:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch package: ' + error.message
    });
  }
});

// Create new base package
router.post('/admin/packages', async (req, res) => {
  try {
    const { designation, specialization, perConsultation, packages } = req.body;

    // Validate required fields
    if (!designation || !specialization || !perConsultation || !packages) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields'
      });
    }

    // Check if package already exists
    const existing = await PackagePrice.findOne({ designation, specialization });
    if (existing) {
      return res.status(400).json({
        success: false,
        message: 'Package already exists for this designation and specialization'
      });
    }

    const newPackage = new PackagePrice({
      designation,
      specialization,
      perConsultation,
      packages
    });

    await newPackage.save();

    console.log(`✅ New package created: ${designation} - ${specialization}`);

    res.json({
      success: true,
      message: 'Package created successfully',
      data: newPackage
    });
  } catch (error) {
    console.error('Error creating package:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create package: ' + error.message
    });
  }
});

// Update base package pricing
router.put('/admin/packages/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { perConsultation, packages } = req.body;

    // Validate required fields
    if (!perConsultation || !packages) {
      return res.status(400).json({
        success: false,
        message: 'Missing required fields'
      });
    }

    const updatedPackage = await PackagePrice.findByIdAndUpdate(
      id,
      {
        perConsultation,
        packages,
        updatedAt: new Date()
      },
      { new: true }
    );

    if (!updatedPackage) {
      return res.status(404).json({
        success: false,
        message: 'Package not found'
      });
    }

    console.log(`✅ Package updated: ${updatedPackage.designation} - ${updatedPackage.specialization}`);

    res.json({
      success: true,
      message: 'Package updated successfully',
      data: updatedPackage
    });
  } catch (error) {
    console.error('Error updating package:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update package: ' + error.message
    });
  }
});

// Delete base package
router.delete('/admin/packages/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const deletedPackage = await PackagePrice.findByIdAndDelete(id);

    if (!deletedPackage) {
      return res.status(404).json({
        success: false,
        message: 'Package not found'
      });
    }

    console.log(`🗑️ Package deleted: ${deletedPackage.designation} - ${deletedPackage.specialization}`);

    res.json({
      success: true,
      message: 'Package deleted successfully'
    });
  } catch (error) {
    console.error('Error deleting package:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete package: ' + error.message
    });
  }
});

// Bulk update packages pricing (multiple packages at once)
router.put('/admin/packages-bulk', async (req, res) => {
  try {
    const { updates } = req.body; // Array of { id, perConsultation, packages }

    if (!Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Updates array is required and must not be empty'
      });
    }

    const results = [];
    for (const update of updates) {
      const { id, perConsultation, packages } = update;
      
      const updatedPkg = await PackagePrice.findByIdAndUpdate(
        id,
        {
          perConsultation,
          packages,
          updatedAt: new Date()
        },
        { new: true }
      );

      if (updatedPkg) {
        results.push(updatedPkg);
      }
    }

    console.log(`✅ Bulk update completed: ${results.length} packages updated`);

    res.json({
      success: true,
      message: `${results.length} packages updated successfully`,
      data: results
    });
  } catch (error) {
    console.error('Error in bulk update:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to bulk update packages: ' + error.message
    });
  }
});

// Admin: Get detailed user information with stats
router.get('/admin/user-details/:userType/:phoneNumber', async (req, res) => {
  try {
    const { userType, phoneNumber } = req.params;

    let userDetails = null;
    let appointmentsCount = 0;
    let totalEarnings = 0;
    let appointments = [];

    if (userType === 'physiotherapist') {
      // Get physiotherapist details
      userDetails = await Physiotherapist.findOne({ phoneNumber });
      if (!userDetails) {
        return res.status(404).json({ success: false, error: 'Physiotherapist not found' });
      }

      // Get appointments count and details
      const regularBookings = await Booking.find({ physioPhone: phoneNumber });
      const homeVisitBookings = await HomeVisitBooking.find({ physioPhone: phoneNumber });
      const onlineBookings = await OnlineBooking.find({ physioPhone: phoneNumber });
      appointments = [...regularBookings, ...homeVisitBookings, ...onlineBookings];
      appointmentsCount = appointments.length;

      // Calculate total earnings from bills
      const allBills = await Bill.find({
        physioPhone: phoneNumber
      });
      console.log(`Found ${allBills.length} total bills for physiotherapist ${phoneNumber} with any status`);
      console.log('All bill statuses:', allBills.map(bill => bill.status));
      
      const bills = await Bill.find({
        physioPhone: phoneNumber,
        status: { $in: ['completed', 'issued'] }  // Check for both completed and issued bills
      });
      console.log(`Found ${bills.length} completed/issued bills for physiotherapist ${phoneNumber}`);
      console.log('Bill details:', bills.map(bill => ({
        id: bill._id,
        totalAmount: bill.totalAmount,
        status: bill.status,
        physioPhone: bill.physioPhone,
        patientPhone: bill.patientPhone
      })));
      totalEarnings = bills.reduce((total, bill) => total + (bill.totalAmount || 0), 0);
      console.log(`Total earnings calculated: ₹${totalEarnings}`);

    } else if (userType === 'patient') {
      // Get patient details
      userDetails = await Patient.findOne({ phoneNumber });
      if (!userDetails) {
        return res.status(404).json({ success: false, error: 'Patient not found' });
      }

      // Get appointments count and details
      const regularBookings = await Booking.find({ patientPhone: phoneNumber });
      const homeVisitBookings = await HomeVisitBooking.find({ patientPhone: phoneNumber });
      const onlineBookings = await OnlineBooking.find({ patientPhone: phoneNumber });
      appointments = [...regularBookings, ...homeVisitBookings, ...onlineBookings];
      appointmentsCount = appointments.length;

      // Calculate total spent
      const allBills = await Bill.find({
        patientPhone: phoneNumber
      });
      console.log(`Found ${allBills.length} total bills for patient ${phoneNumber} with any status`);
      console.log('All bill statuses:', allBills.map(bill => bill.status));
      
      const bills = await Bill.find({
        patientPhone: phoneNumber,
        status: { $in: ['completed', 'issued'] }  // Check for both completed and issued bills
      });
      console.log(`Found ${bills.length} completed/issued bills for patient ${phoneNumber}`);
      console.log('Bill details:', bills.map(bill => ({
        id: bill._id,
        totalAmount: bill.totalAmount,
        status: bill.status,
        physioPhone: bill.physioPhone,
        patientPhone: bill.patientPhone
      })));
      totalEarnings = bills.reduce((total, bill) => total + (bill.totalAmount || 0), 0); // For patients, this is spending
      console.log(`Total spending calculated: ₹${totalEarnings}`);

    } else if (userType === 'doctor') {
      // Get doctor details
      userDetails = await Doctor.findOne({ phoneNumber });
      if (!userDetails) {
        return res.status(404).json({ success: false, error: 'Doctor not found' });
      }

      // Doctors might not have appointments in this system, but let's check
      appointmentsCount = 0;
      totalEarnings = 0;
    }

    // Standardize appointment dates for consistent display
    const standardizedAppointments = appointments.map(appointment => {
      let standardizedDate = appointment.date || appointment.bookingDate;
      
      // If it's a Date object, convert to ISO string
      if (standardizedDate instanceof Date) {
        standardizedDate = standardizedDate.toISOString();
      }
      
      // If it's a string, try to parse it and reformat
      if (typeof standardizedDate === 'string') {
        try {
          const parsedDate = new Date(standardizedDate);
          if (!isNaN(parsedDate.getTime())) {
            standardizedDate = parsedDate.toISOString();
          }
        } catch (error) {
          console.log(`Failed to parse date: ${standardizedDate}`);
          standardizedDate = null;
        }
      }
      
      const standardized = {
        ...appointment.toObject(),
        date: standardizedDate,
        type: appointment.bookingType || appointment.serviceType || 'Regular'
      };
      console.log(`Appointment date standardization: original date=${appointment.date}, bookingDate=${appointment.bookingDate}, standardized=${standardized.date}`);
      return standardized;
    });

    // Return comprehensive user details
    res.json({
      success: true,
      userDetails,
      stats: {
        appointmentsCount,
        totalEarnings: userType === 'patient' ? totalEarnings : totalEarnings, // For patients it's spending
        earningsLabel: userType === 'patient' ? 'Total Spent' : 'Total Earnings'
      },
      recentAppointments: standardizedAppointments.slice(-10).reverse() // Last 10 appointments
    });

  } catch (error) {
    console.error('Error fetching user details:', error.message);
    res.status(500).json({ success: false, error: `Failed to fetch user details: ${error.message}` });
  }
});

module.exports = router;

