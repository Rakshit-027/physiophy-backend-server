const express = require('express');
const router = express.Router();
const { protect: auth } = require('../middleware/authMiddleware');
const Physiotherapist = require('../models/Physiotherapist');
const physioController = require('../controllers/physioController');
const Booking = require('../models/Booking');
const HomeVisitBooking = require('../models/HomeVisitBooking');
const OnlineBooking = require('../models/OnlineBooking');
const Patient = require('../models/Patient');
const Review = require('../models/Review');
const { calculateDistance } = require('../services/distanceService');
const physiotherapyPackages = require('../constants/physiotherapyPackages');

// Import S3 upload configuration (replaces local multer storage)
const { uploadProfilePicture } = require('../config/s3Upload');

// Optional auth middleware for profile viewing
const optionalAuth = (req, res, next) => {
  let token;
  
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    try {
      token = req.headers.authorization.split(' ')[1];
      const jwt = require('jsonwebtoken');
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      req.user = decoded;
    } catch (err) {
      // Continue without auth
    }
  }
  
  next();
};

// Save physiotherapist progress for completed appointment
router.post('/progress', auth, physioController.saveProgress);

// ============ NOTE: Local file storage has been replaced with AWS S3 ============
// The old multer.diskStorage configuration has been removed.
// All uploads now go directly to S3 bucket configured in config/s3Upload.js
// File URLs returned are now S3 URLs instead of local paths.
// ================================================================================

// ONE-TIME MIGRATION: Add physioPhone to existing HomeVisitBookings
router.post('/migrate-physio-phone', auth, async (req, res) => {
  try {
    console.log('🔄 Starting migration: Adding physioPhone to existing HomeVisitBookings');
    
    const bookingsWithoutPhone = await HomeVisitBooking.find({ physioPhone: { $exists: false } });
    console.log(`📊 Found ${bookingsWithoutPhone.length} bookings without physioPhone`);
    
    let updated = 0;
    for (const booking of bookingsWithoutPhone) {
      if (booking.physioId) {
        const physio = await Physiotherapist.findById(booking.physioId);
        if (physio && physio.phoneNumber) {
          booking.physioPhone = physio.phoneNumber;
          await booking.save();
          updated++;
          console.log(`✅ Updated booking ${booking._id} with physioPhone: ${physio.phoneNumber}`);
        }
      }
    }
    
    console.log(`✅ Migration complete! Updated ${updated} bookings`);
    res.json({ success: true, updated, total: bookingsWithoutPhone.length });
  } catch (error) {
    console.error('❌ Migration error:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// No need to configure multer here - using pre-configured uploadProfilePicture from s3Upload.js

// Get Nearby Physiotherapists
router.get('/physiotherapists', async (req, res) => {
  const { lat, lng, language, specialization } = req.query;

  try {
    // Query for verified physiotherapists - check both new and old verification fields
    let query = { 
      $or: [
        { applicationStatus: 'verified' },  // New signup flow
        { status: 'verified' }              // Legacy field
      ]
    };

    if (language) {
      query.languagesSpoken = { $in: [new RegExp(language, 'i')] };
    }
    if (specialization) {
      query.specializations = { $in: [new RegExp(specialization, 'i')] };
    }

    console.log('[physiotherapists] Fetching verified physiotherapists');
    console.log('[physiotherapists] Query:', JSON.stringify(query));
    console.log('[physiotherapists] Location params:', { lat, lng });

    const physios = await Physiotherapist.find(query);
    
    console.log(`[physiotherapists] Found ${physios.length} total verified physiotherapists in database`);
    
    // Log sample physio to check location structure
    if (physios.length > 0) {
      console.log('[physiotherapists] Sample physio location:', JSON.stringify(physios[0].location, null, 2));
      console.log('[physiotherapists] Sample physio data:', {
        fullName: physios[0].fullName,
        hasLocation: !!physios[0].location,
        locationLat: physios[0].location?.lat,
        locationLng: physios[0].location?.lng,
        applicationStatus: physios[0].applicationStatus,
        status: physios[0].status
      });
    }

    let physiosWithDistance = physios
      .filter(data => {
        const hasLocation = data.location && data.location.lat && data.location.lng;
        console.log(`[physiotherapists] Checking ${data.fullName}: hasLocation=${hasLocation}`);
        return hasLocation;
      })
      .map(data => data.toObject());

    console.log(`[physiotherapists] After location filter: ${physiosWithDistance.length} physiotherapists with valid location`);

    if (lat && lng) {
      physiosWithDistance = physiosWithDistance.map(data => ({
        ...data,
        distance: calculateDistance(parseFloat(lat), parseFloat(lng), data.location.lat, data.location.lng),
      }));
      physiosWithDistance.sort((a, b) => a.distance - b.distance);
      console.log(`[physiotherapists] After distance calculation and sorting: ${physiosWithDistance.length} physiotherapists`);
    }

    console.log(`[physiotherapists] Returning ${physiosWithDistance.length} physiotherapists${lat && lng ? ' with distance sorting' : ''}`);
    
    // Log profile picture info for debugging
    if (physiosWithDistance.length > 0) {
      const physiosWithPics = physiosWithDistance.filter(p => p.profilePicture);
      console.log(`[physiotherapists] Profile pictures: ${physiosWithPics.length}/${physiosWithDistance.length} have profile pictures`);
      if (physiosWithPics.length > 0) {
        console.log(`[physiotherapists] Sample profile picture path:`, physiosWithPics[0].profilePicture);
      }
    }
    
    res.json(physiosWithDistance);
  } catch (error) {
    console.error(`Error fetching physiotherapists:`, error.message);
    console.error(`Error stack:`, error.stack);
    res.status(500).json({ success: false, error: `Failed to fetch physiotherapists: ${error.message}` });
  }
});

// Get Physiotherapist Profile
// Get Single Physiotherapist by Phone Number (now with optional auth for chat access)
router.get('/physiotherapist/:phoneNumber', optionalAuth, async (req, res) => {
  const { phoneNumber } = req.params;
  try {
    const profile = await Physiotherapist.findOne({ phoneNumber });
    if (profile) {
      // Fetch average rating for this physiotherapist
      const reviews = await Review.find({ physioId: profile._id });
      const averageRating = reviews.length > 0 
        ? (reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length).toFixed(1)
        : null;
      
      const response = {
        success: true,
        ...profile.toObject(),
        averageRating: averageRating ? parseFloat(averageRating) : null,
        reviewCount: reviews.length
      };
      res.json(response);
    } else {
      res.status(404).json({ success: false, error: 'Physiotherapist not found' });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get Physiotherapist Bookings (including Home Visit and Online Bookings)
router.get('/physiotherapist/:phoneNumber/bookings', async (req, res) => {
  const { phoneNumber } = req.params;
  try {
    console.log(`📞 Fetching bookings for physiotherapist: ${phoneNumber}`);
    
    // Fetch regular bookings
    const regularBookings = await Booking.find({ physioPhone: phoneNumber });
    console.log(`📋 Found ${regularBookings.length} regular bookings`);
    if (regularBookings.length > 0) {
      console.log('   Regular bookings:', regularBookings.map(b => ({ id: b._id.toString().slice(-6), date: b.date, status: b.status })));
    }
    
    // Fetch physiotherapist ID for home visit bookings
    const physio = await Physiotherapist.findOne({ phoneNumber });
    const physioId = physio ? physio._id : null;
    
    if (!physio) {
      console.log(`⚠️ Physiotherapist not found for phone: ${phoneNumber}`);
    }
    
    // Fetch home visit bookings by physioId AND physioPhone
    const homeVisitBookings = physioId 
      ? await HomeVisitBooking.find({ 
          $or: [
            { physioId: physioId },
            { physioPhone: phoneNumber }
          ]
        })
      : [];
    
    console.log(`🏠 Found ${homeVisitBookings.length} home visit bookings`);
    if (homeVisitBookings.length > 0) {
      console.log('   Home visit bookings:', homeVisitBookings.map(b => ({ 
        id: b._id.toString().slice(-6), 
        date: b.bookingDate, 
        status: b.status,
        physioPhone: b.physioPhone
      })));
    }
    
    // Fetch online bookings by physioId AND physioPhone
    const onlineBookings = physioId 
      ? await OnlineBooking.find({
          $or: [
            { physioId: physioId },
            { physioPhone: phoneNumber }
          ]
        })
      : [];
    
    console.log(`📱 Found ${onlineBookings.length} online bookings`);
    if (onlineBookings.length > 0) {
      console.log('   Online bookings:', onlineBookings.map(b => ({
        id: b._id.toString().slice(-6),
        date: b.bookingDate,
        status: b.status,
        physioPhone: b.physioPhone
      })));
    }
    
    // Fetch patient details for regular bookings
    const regularBookingsWithDetails = await Promise.all(
      regularBookings.map(async (booking) => {
        const patient = await Patient.findOne({ phoneNumber: booking.patientPhone });
        const physio = await Physiotherapist.findOne({ phoneNumber: booking.physioPhone });
        return {
          ...booking.toObject(),
          patientName: patient ? patient.fullName : 'Unknown Patient',
          patientGender: patient ? patient.gender : 'Not specified',
          patientProfilePicture: patient ? patient.profilePicture : null,
          physioName: physio ? physio.fullName : 'Unknown Physiotherapist',
          bookingType: 'regular', // Add type identifier
        };
      })
    );
    
    // Fetch patient details for home visit bookings
    const homeVisitBookingsWithDetails = await Promise.all(
      homeVisitBookings.map(async (booking) => {
        const patient = await Patient.findOne({ phoneNumber: booking.patientPhone });
        return {
          ...booking.toObject(),
          patientName: patient ? patient.fullName : booking.patientName,
          patientGender: patient ? patient.gender : 'Not specified',
          patientProfilePicture: patient ? patient.profilePicture : null,
          physioName: booking.physioName,
          bookingType: 'home_visit', // Add type identifier
          // Map home visit fields to regular booking format for compatibility
          date: booking.bookingDate,
          time: booking.timeSlot,
          charges: booking.totalAmount,
          serviceType: 'Home Visit',
        };
      })
    );
    
    // Fetch patient details for online bookings
    const onlineBookingsWithDetails = await Promise.all(
      onlineBookings.map(async (booking) => {
        const patient = await Patient.findOne({ phoneNumber: booking.patientPhone });
        return {
          ...booking.toObject(),
          patientName: patient ? patient.fullName : booking.patientName,
          patientGender: patient ? patient.gender : 'Not specified',
          patientProfilePicture: patient ? patient.profilePicture : null,
          physioName: booking.physioName,
          bookingType: 'online_consultation', // Add type identifier
          // Map online booking fields to regular booking format for compatibility
          date: booking.bookingDate,
          time: booking.timeSlot,
          charges: booking.consultationFee,
          serviceType: 'Online Consultation',
        };
      })
    );
    
    // Merge all booking types
    const allBookings = [...regularBookingsWithDetails, ...homeVisitBookingsWithDetails, ...onlineBookingsWithDetails];
    
    // Sort by date (newest first)
    allBookings.sort((a, b) => {
      const dateA = new Date(a.date || a.bookingDate);
      const dateB = new Date(b.date || b.bookingDate);
      return dateB - dateA;
    });
    
    console.log(`Found ${regularBookingsWithDetails.length} regular, ${homeVisitBookingsWithDetails.length} home visit, and ${onlineBookingsWithDetails.length} online bookings for physio ${phoneNumber}`);
    
    console.log('📤 Sending response with', allBookings.length, 'total bookings');
    if (allBookings.length > 0) {
      console.log('   First booking:', {
        id: allBookings[0]._id.toString().slice(-6),
        date: allBookings[0].date,
        status: allBookings[0].status,
        patientName: allBookings[0].patientName,
        bookingType: allBookings[0].bookingType
      });
    }
    
    res.json(allBookings);
  } catch (error) {
    console.error('Error fetching physiotherapist bookings:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});


// Update Physiotherapist Profile
router.put('/physiotherapist/:phoneNumber', auth, uploadProfilePicture.single('profilePicture'), async (req, res) => {
  try {
    const { phoneNumber } = req.params;
    console.log('PUT /physiotherapist/:phoneNumber called with:', phoneNumber);
    console.log('File received:', req.file);

    // Parse JSON fields from the body
    let updateData = {};
    
    // Handle form fields
    Object.keys(req.body).forEach(key => {
      try {
        // Try to parse JSON fields
        const value = req.body[key];
        updateData[key] = (value && (value.startsWith('{') || value.startsWith('['))) 
          ? JSON.parse(value) 
          : value;
      } catch (e) {
        // If parsing fails, use the raw value
        updateData[key] = req.body[key];
      }
    });
    
    console.log('Update data:', updateData);
    
    // Handle profile picture upload from S3
    // When using multer-s3, req.file.location contains the S3 URL
    if (req.file) {
      updateData.profilePicture = req.file.location; // S3 URL
      console.log('✅ Profile picture uploaded to S3:', {
        s3Url: updateData.profilePicture,
        filename: req.file.key, // S3 key/path
        originalname: req.file.originalname,
        size: req.file.size,
        bucket: req.file.bucket
      });
    } else {
      console.log('ℹ️ No profile picture file uploaded in this update');
    }

    const updated = await Physiotherapist.findOneAndUpdate(
      { phoneNumber },
      updateData,
      { new: true }
    );
    
    if (updated) {
      res.json(updated);
    } else {
      res.status(404).json({ success: false, error: 'Physiotherapist not found' });
    }
  } catch (err) {
    console.error('Update profile error:', err);
    
    // Handle multer errors (works for both local and S3 uploads)
    const multer = require('multer');
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ msg: 'File too large. Maximum size is 5MB.' });
      }
      return res.status(400).json({ msg: 'File upload error', error: err.message });
    }
    
    res.status(500).json({ msg: 'Server Error', error: err.message });
  }
});

// Get available physiotherapists for booking
router.get('/available', async (req, res) => {
  try {
    const { bookingType, latitude, longitude } = req.query;

    // Fetch all verified physiotherapists - check both new and old verification fields
    let query = { 
      $or: [
        { applicationStatus: 'verified' },  // New signup flow
        { status: 'verified' }              // Legacy field
      ]
    };

    // Filter by booking type if specified
    if (bookingType === 'online_consultation') {
      // For online consultations, only return therapists who accept online consultations
      query.acceptsOnlineConsultation = true;
    }

    const physiotherapists = await Physiotherapist.find(query)
      .select('_id fullName phoneNumber experience clinicAddress clinicLocation location homeVisitFee offlineConsultationFee onlineConsultationFee ratings profilePicture specializations designation acceptsOnlineConsultation')
      .limit(10);

    if (physiotherapists.length === 0) {
      return res.status(200).json({
        success: true,
        message: 'No physiotherapists available',
        data: [],
      });
    }

    res.status(200).json({
      success: true,
      message: 'Available physiotherapists fetched successfully',
      data: physiotherapists,
    });
  } catch (error) {
    console.error('Error fetching available physiotherapists:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching available physiotherapists',
      error: error.message,
    });
  }
});

// Get single physiotherapist details
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    console.log('Fetching physiotherapist details for ID:', id);

    const physiotherapist = await Physiotherapist.findById(id).select(
      '_id fullName experience clinicAddress clinicLocation location homeVisitFee offlineConsultationFee onlineConsultationFee ratings specializations designation qualifications phoneNumber email profilePicture'
    );

    if (!physiotherapist) {
      console.log('❌ Physiotherapist not found with ID:', id);
      return res.status(404).json({
        success: false,
        message: 'Physiotherapist not found',
      });
    }

    // Log what we're returning
    const physioObj = physiotherapist.toObject();
    console.log('✅ Returning physiotherapist:', {
      _id: physioObj._id,
      fullName: physioObj.fullName,
      phoneNumber: physioObj.phoneNumber,
      designation: physioObj.designation,
      specializations: physioObj.specializations,
    });

    res.status(200).json({
      success: true,
      message: 'Physiotherapist details fetched successfully',
      data: physiotherapist,
    });
  } catch (error) {
    console.error('Error fetching physiotherapist details:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching physiotherapist details',
      error: error.message,
    });
  }
});

// Get pricing based on designation and specialization
router.get('/pricing/:designation/:specialization', (req, res) => {
  try {
    const { designation, specialization } = req.params;

    console.log('[Pricing API] Request received:', { designation, specialization });

    // Validate inputs
    if (!designation || !specialization) {
      console.error('[Pricing API] Missing designation or specialization');
      return res.status(400).json({
        success: false,
        message: 'Designation and specialization are required.'
      });
    }

    // Validate designation
    if (!physiotherapyPackages[designation]) {
      console.error('[Pricing API] Invalid designation:', designation);
      return res.status(400).json({
        success: false,
        message: `Invalid designation. Must be one of: ${Object.keys(physiotherapyPackages).join(', ')}`
      });
    }

    // Validate specialization
    if (!physiotherapyPackages[designation][specialization]) {
      console.error('[Pricing API] Invalid specialization:', specialization);
      return res.status(400).json({
        success: false,
        message: `Invalid specialization for ${designation}. Available specializations: ${Object.keys(physiotherapyPackages[designation]).join(', ')}`
      });
    }

    const pricing = physiotherapyPackages[designation][specialization];

    console.log('[Pricing API] Pricing found:', pricing);

    res.json({
      success: true,
      designation,
      specialization,
      perConsultation: pricing.perConsultation,
      packages: pricing.packages
    });
  } catch (error) {
    console.error('[Pricing API] Error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching pricing information',
      error: error.message
    });
  }
});

// DEBUG: Get all home visit bookings
router.get('/debug/all-home-visit-bookings', async (req, res) => {
  try {
    const allBookings = await HomeVisitBooking.find().sort({ createdAt: -1 }).limit(20);
    console.log('🔍 DEBUG: All home visit bookings (last 20):');
    allBookings.forEach(b => {
      console.log(`  - ID: ${b._id.toString().slice(-6)}, Physio: ${b.physioPhone}, Patient: ${b.patientPhone}, Date: ${b.bookingDate}, Status: ${b.status}`);
    });
    res.json({
      total: allBookings.length,
      bookings: allBookings.map(b => ({
        id: b._id.toString().slice(-6),
        physioPhone: b.physioPhone,
        patientPhone: b.patientPhone,
        bookingDate: b.bookingDate,
        status: b.status,
        createdAt: b.createdAt
      }))
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DEBUG: Check physiotherapist data for a specific ID
router.get('/debug/check-physio/:physioId', async (req, res) => {
  try {
    const { physioId } = req.params;
    
    console.log('🔍 DEBUG: Checking physiotherapist data for ID:', physioId);
    
    // Get ALL fields from the physiotherapist
    const physio = await Physiotherapist.findById(physioId);
    
    if (!physio) {
      return res.status(404).json({
        success: false,
        error: 'Physiotherapist not found'
      });
    }
    
    // Return detailed info about what we found
    res.json({
      success: true,
      data: {
        _id: physio._id,
        fullName: physio.fullName,
        phoneNumber: physio.phoneNumber,
        designation: physio.designation,
        specializations: physio.specializations,
        homeVisitFee: physio.homeVisitFee,
        experience: physio.experience,
        hasPhoneNumber: !!physio.phoneNumber,
        hasDesignation: !!physio.designation,
        hasSpecializations: !!physio.specializations,
        allFields: Object.keys(physio.toObject())
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ADMIN: Update physiotherapist designation and specialization
// This endpoint is for setting up pricing-related fields for existing physiotherapists
router.post('/admin/set-designation-specialization/:physioId', async (req, res) => {
  try {
    const { physioId } = req.params;
    const { designation, specializations } = req.body;

    // Validate inputs
    if (!designation || !specializations) {
      return res.status(400).json({
        success: false,
        error: 'Both designation and specializations are required'
      });
    }

    // Validate designation against available values
    const validDesignations = ['Senior', 'Junior'];
    if (!validDesignations.includes(designation)) {
      return res.status(400).json({
        success: false,
        error: `Invalid designation. Must be one of: ${validDesignations.join(', ')}`
      });
    }

    // Validate specialization against available values in packages
    const { physiotherapyPackages: pkgs } = require('../models/PhysiotherapyPackages');
    const validSpecializations = Object.keys(pkgs[designation] || {});
    
    if (!validSpecializations.includes(specializations)) {
      return res.status(400).json({
        success: false,
        error: `Invalid specialization for ${designation}. Available specializations: ${validSpecializations.join(', ')}`
      });
    }

    // Update physiotherapist
    const updatedPhysio = await Physiotherapist.findByIdAndUpdate(
      physioId,
      { 
        designation, 
        specializations 
      },
      { new: true }
    );

    if (!updatedPhysio) {
      return res.status(404).json({
        success: false,
        error: 'Physiotherapist not found'
      });
    }

    console.log(`✅ Updated physiotherapist ${updatedPhysio.fullName} (${updatedPhysio.phoneNumber}): ${designation} - ${specializations}`);

    res.json({
      success: true,
      message: 'Physiotherapist updated successfully',
      data: {
        _id: updatedPhysio._id,
        fullName: updatedPhysio.fullName,
        phoneNumber: updatedPhysio.phoneNumber,
        designation: updatedPhysio.designation,
        specializations: updatedPhysio.specializations
      }
    });
  } catch (error) {
    console.error('Error updating physiotherapist:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// ADMIN: Bulk update physiotherapists with designation and specialization
// Usage: POST /physio/admin/bulk-set-designation-specialization
// Body: [{ physioId: "...", designation: "Senior", specializations: "Orthopedic" }]
router.post('/admin/bulk-set-designation-specialization', async (req, res) => {
  try {
    const updates = req.body; // Array of { physioId, designation, specializations }

    if (!Array.isArray(updates)) {
      return res.status(400).json({
        success: false,
        error: 'Request body must be an array of updates'
      });
    }

    const { physiotherapyPackages: pkgs } = require('../models/PhysiotherapyPackages');
    const validDesignations = Object.keys(pkgs);
    const results = [];

    for (const update of updates) {
      const { physioId, designation, specializations } = update;

      // Validate designation
      if (!validDesignations.includes(designation)) {
        results.push({
          physioId,
          success: false,
          error: `Invalid designation: ${designation}`
        });
        continue;
      }

      // Validate specialization
      const validSpecializations = Object.keys(pkgs[designation] || {});
      if (!validSpecializations.includes(specializations)) {
        results.push({
          physioId,
          success: false,
          error: `Invalid specialization: ${specializations} for ${designation}`
        });
        continue;
      }

      // Update physiotherapist
      const updatedPhysio = await Physiotherapist.findByIdAndUpdate(
        physioId,
        { designation, specializations },
        { new: true }
      );

      if (updatedPhysio) {
        results.push({
          physioId,
          success: true,
          fullName: updatedPhysio.fullName,
          phoneNumber: updatedPhysio.phoneNumber,
          designation: updatedPhysio.designation,
          specializations: updatedPhysio.specializations
        });
        console.log(`✅ Updated ${updatedPhysio.fullName}: ${designation} - ${specializations}`);
      } else {
        results.push({
          physioId,
          success: false,
          error: 'Physiotherapist not found'
        });
      }
    }

    const successful = results.filter(r => r.success).length;
    const failed = results.filter(r => !r.success).length;

    console.log(`📊 Bulk update complete: ${successful} successful, ${failed} failed`);

    res.json({
      success: true,
      summary: { successful, failed, total: updates.length },
      results
    });
  } catch (error) {
    console.error('Error in bulk update:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// HELPER: Get all available specializations for a designation
router.get('/admin/specializations/:designation', (req, res) => {
  try {
    const { designation } = req.params;
    const { physiotherapyPackages: pkgs } = require('../models/PhysiotherapyPackages');

    if (!pkgs[designation]) {
      return res.status(400).json({
        success: false,
        error: `Invalid designation. Available: ${Object.keys(pkgs).join(', ')}`
      });
    }

    const specializations = Object.keys(pkgs[designation]);

    res.json({
      success: true,
      designation,
      specializations
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// DEBUG: Get all patients with their referring doctor info
router.get('/debug/patients-referral-status', async (req, res) => {
  try {
    const Doctor = require('../models/Doctor');
    
    const patients = await Patient.find({}).select('phoneNumber fullName referredBy referredDoctorPhone referredDoctorName');
    
    const patientsWithDoctorInfo = await Promise.all(
      patients.map(async (patient) => {
        let doctorInfo = null;
        if (patient.referredBy) {
          const doctor = await Doctor.findById(patient.referredBy).select('fullName phoneNumber');
          doctorInfo = doctor ? { name: doctor.fullName, phone: doctor.phoneNumber } : null;
        }
        
        return {
          patientPhone: patient.phoneNumber,
          patientName: patient.fullName,
          referredByDoctorId: patient.referredBy || 'NONE',
          referredDoctorName: patient.referredDoctorName || 'NOT SET',
          referredDoctorPhone: patient.referredDoctorPhone || 'NOT SET',
          actualDoctorInfo: doctorInfo,
          hasReferringDoctor: !!patient.referredBy
        };
      })
    );
    
    res.json({
      totalPatients: patientsWithDoctorInfo.length,
      patientsWithReferringDoctor: patientsWithDoctorInfo.filter(p => p.hasReferringDoctor).length,
      patients: patientsWithDoctorInfo
    });
  } catch (error) {
    console.error('Error fetching patient referral status:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// DEBUG: Setup test patient with referring doctor for feature testing
router.post('/debug/setup-test-patient-with-doctor', async (req, res) => {
  try {
    const Doctor = require('../models/Doctor');
    
    // Find or reference a doctor with phone 369
    let doctor = await Doctor.findOne({ phoneNumber: '369' });
    
    if (!doctor) {
      return res.status(404).json({
        success: false,
        message: 'Doctor with phone 369 not found. Create doctor first.',
        instruction: 'Create a doctor account with phone number 369'
      });
    }
    
    // Update patient 111 to link to doctor 369
    const updatedPatient = await Patient.findOneAndUpdate(
      { phoneNumber: '111' },
      {
        $set: {
          referredBy: doctor._id,
          referredDoctorName: doctor.fullName,
          referredDoctorPhone: doctor.phoneNumber
        }
      },
      { new: true }
    );
    
    if (!updatedPatient) {
      return res.status(404).json({
        success: false,
        message: 'Patient with phone 111 not found'
      });
    }
    
    res.json({
      success: true,
      message: 'Test patient successfully linked to doctor!',
      patient: {
        phone: updatedPatient.phoneNumber,
        name: updatedPatient.fullName,
        referredByDoctor: {
          id: doctor._id,
          name: doctor.fullName,
          phone: doctor.phoneNumber
        }
      },
      nextSteps: [
        '1. Patient (111) books appointment with physio (258)',
        '2. Physio completes appointment',
        '3. Doctor-specific fields should now appear in progress form',
        '4. Progress gets saved to doctor dashboard'
      ]
    });
  } catch (error) {
    console.error('Error setting up test patient:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;

